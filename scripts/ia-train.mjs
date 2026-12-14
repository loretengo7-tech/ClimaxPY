// CLIMA PY · "Pronóstico IA": corrección estadística aprendida (MOS) del pronóstico de Open-Meteo.
//
// Corre en GitHub Actions (gratis, sin servidor propio). Pasos:
// 1. Mediciones reales históricas: NOAA NCEI Global Hourly (ISD), estaciones oficiales de Paraguay
//    (aeropuertos y sinópticas de la DMH), desde 2022.  https://www.ncei.noaa.gov/data/global-hourly/access/
// 2. Lo que el modelo había pronosticado para esas mismas horas:
//    - Open-Meteo Historical Forecast API (día 0) https://open-meteo.com/en/docs/historical-forecast-api
//    - Open-Meteo Previous Runs API (pronósticos hechos 1 y 2 días antes) https://open-meteo.com/en/docs/previous-runs-api
// 3. Por estación y por anticipación, regresión ridge: temp_real ≈ f(pronóstico, hora del día, época del año).
// 4. Lluvia: calibración de frecuencias (cuántas veces llovió de verdad cuando el modelo decía X mm en 6 h).
// 5. Prueba honesta: el último 20 % de cada serie NO se usa para entrenar; ahí se mide el error antes/después.
//    Un modelo que no mejora en la prueba queda marcado use:false y la app no lo usa.
// Nada se inventa: si una fuente falla, esa estación queda afuera.
//
// Uso: node scripts/ia-train.mjs <carpeta-salida>      (IA_MOCK=1 → datos sintéticos para probar la lógica)
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { dayFeats, plog } from "../js/stormfeats.js";

const OUT = process.argv[2] || "ia-out";
const MOCK = !!process.env.IA_MOCK;
const START = "2022-01-01", PREV_START = "2024-01-01";
const UA = { "User-Agent": "CLIMA-PY-ia/1.0 (GitHub Actions)" };
const DAY = 86400e3, LOC = 3 * 3600e3; // LOC: Paraguay = UTC−3
const iso = t => new Date(t).toISOString().slice(0, 10);
const END = iso(Date.now() - 3 * DAY);
const num = v => typeof v === "number" && isFinite(v);
const r2 = v => Math.round(v * 100) / 100;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url, type = "json", tries = 4) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(120000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("HTTP " + r.status + " " + url.slice(0, 90));
      return type === "json" ? await r.json() : type === "text" ? await r.text() : Buffer.from(await r.arrayBuffer());
    } catch (e) { last = e; await sleep(4000 * (i + 1)); }
  }
  throw last;
}

// ---------- 1. Estaciones de Paraguay en NOAA ----------
function csvRow(l) { return l.split('","').map(s => s.replace(/^"|"$/g, "")); }
async function stations() {
  if (MOCK) return [{ id: "862180-99999", name: "ASUNCION (MOCK)", lat: -25.24, lon: -57.52 }, { id: "860680-99999", name: "MCAL ESTIGARRIBIA (MOCK)", lat: -22.05, lon: -60.62 }];
  const t = await get("https://www.ncei.noaa.gov/pub/data/noaa/isd-history.csv", "text");
  const out = [];
  for (const l of t.split("\n").slice(1)) {
    const c = csvRow(l); if (c.length < 11 || c[3] !== "PA") continue;
    const lat = +c[6], lon = +c[7];
    if (!(lat > -28.5 && lat < -19 && lon > -63 && lon < -54) || +c[10] < 20250101 || +c[9] > 20230101) continue;
    out.push({ id: c[0] + "-" + c[1], name: c[2], lat, lon });
  }
  return out;
}

// ---------- 2. Observaciones NOAA (global-hourly; ISD-Lite solo para datos sintéticos) ----------
// Columnas: año mes día hora temp(×10) rocío presión dirViento velViento cielo lluvia1h lluvia6h  (-9999 = falta)
async function obs(st) {
  const m = new Map(); // epoch-hora UTC → {t, p6}
  const y0 = +START.slice(0, 4), y1 = new Date().getUTCFullYear();
  for (let y = y0; y <= y1; y++) {
    if (MOCK) { parseLite(mockIsd(st, y), m); continue; }
    // NOAA NCEI "global-hourly" (ISD completo en CSV): TMP = "+0253,1" (°C×10, calidad); AA1 = "06,0012,9,1" (horas, mm×10)
    // Espejo oficial de NOAA en AWS Open Data (noaa-global-hourly-pds); si falla, el servidor de NCEI.
    const fid = st.id.replace("-", "");
    let csv = null;
    for (const u of [`https://noaa-global-hourly-pds.s3.amazonaws.com/${y}/${fid}.csv`, `https://www.ncei.noaa.gov/data/global-hourly/access/${y}/${fid}.csv`]) {
      try { csv = await get(u, "text", 2); } catch (e) { csv = null; }
      if (csv && /^"?STATION/.test(csv)) break;
      if (y === 2024) console.log(`  ${st.name} ${y}: ${u.split("/")[2]} → ${csv === null ? "sin archivo" : csv.slice(0, 80).replace(/\s+/g, " ")}`);
      csv = null;
    }
    if (!csv) continue;
    const lines = csv.split("\n"), head = splitCsv(lines[0]), iD = head.indexOf("DATE"), iT = head.indexOf("TMP");
    const iA = ["AA1", "AA2", "AA3"].map(k => head.indexOf(k)).filter(i => i >= 0);
    // Tormenta observada: tiempo presente manual (MW, tabla WMO 4677: 13, 17, 29, 91–99), automático (AW, tabla 4680: 90–99)
    // o el texto METAR original (REM) con TS / VCTS. Así se sabe qué días hubo tormenta en cada estación.
    const iMW = ["MW1", "MW2", "MW3"].map(k => head.indexOf(k)).filter(i => i >= 0), iAW = ["AW1", "AW2", "AW3"].map(k => head.indexOf(k)).filter(i => i >= 0), iR = head.indexOf("REM");
    for (let k = 1; k < lines.length; k++) {
      const c = splitCsv(lines[k]); if (c.length < head.length - 2) continue;
      const t0 = Date.parse(c[iD] + "Z"); if (!t0) continue;
      const t = Math.round(t0 / 3600e3) * 3600e3; // METAR de :00 o :30 → hora más cercana
      const [tv, tq] = (c[iT] || "").split(","), T = tv && tv !== "+9999" && /^[01459AMCIPRU]$/.test(tq) ? +tv / 10 : null;
      let p6 = null;
      for (const i of iA) { const [hh, dd, , q] = (c[i] || "").split(","); if (+hh === 6 && dd !== "9999" && q !== "3" && q !== "7") p6 = +dd / 10; }
      let th = 0;
      for (const i of iMW) { const w = +(c[i] || "").split(",")[0]; if (w === 13 || w === 17 || w === 29 || (w >= 91 && w <= 99)) th = 1; }
      for (const i of iAW) { const w = +(c[i] || "").split(",")[0]; if (w >= 90 && w <= 99) th = 1; }
      if (iR >= 0 && /MET\d*\s.*\s(?:[+-]|VC)?(?:TS|[A-Z]{0,4}TS[A-Z]*)\b/.test(c[iR] || "") && /\b(?:[+-]|VC)?TS[A-Z]*\b/.test((c[iR] || "").split(/RMK/)[0])) th = 1;
      const prev = m.get(t) || {};
      m.set(t, { T: num(T) && T > -15 && T < 50 ? T : prev.T ?? null, p6: p6 ?? prev.p6 ?? null, th: th || prev.th || 0, rep: 1 });
    }
  }
  return m;
}
function splitCsv(l) { const o = []; let cur = "", q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === "," && !q) { o.push(cur); cur = ""; } else cur += ch; } o.push(cur); return o; }
function parseLite(txt, m) {
  for (const l of txt.split("\n")) {
    const f = l.trim().split(/\s+/).map(Number); if (f.length < 12) continue;
    const t = Date.UTC(f[0], f[1] - 1, f[2], f[3]);
    m.set(t, { T: f[4] === -9999 ? null : f[4] / 10, p6: f[11] === -9999 ? null : f[11] === -1 ? 0 : f[11] / 10, th: f[12] === 1 ? 1 : 0, rep: 1 });
  }
}

// ---------- 3. Pronósticos archivados ----------
async function forecasts(st) {
  const f = { 0: new Map(), 1: new Map(), 2: new Map() }, p = { 0: new Map(), 1: new Map(), 2: new Map() };
  if (MOCK) return mockFc(st);
  const base = `latitude=${st.lat}&longitude=${st.lon}&timezone=GMT`;
  const put = (j, tv, pv, L) => {
    const h = j && j.hourly; if (!h) { console.log("  Open-Meteo sin datos:", JSON.stringify(j).slice(0, 150)); return; }
    h.time.forEach((s, i) => { const t = Date.parse(s + ":00Z"); if (num(h[tv][i])) f[L].set(t, h[tv][i]); if (num(h[pv][i])) p[L].set(t, h[pv][i]); });
  };
  // por tramos de ~1 año para no pedir respuestas gigantes
  for (let a = Date.parse(START); a < Date.parse(END); a += 365 * DAY) {
    const b = Math.min(a + 364 * DAY, Date.parse(END));
    put(await get(`https://historical-forecast-api.open-meteo.com/v1/forecast?${base}&start_date=${iso(a)}&end_date=${iso(b)}&hourly=temperature_2m,precipitation`), "temperature_2m", "precipitation", 0);
    await sleep(1500);
  }
  for (let a = Date.parse(PREV_START); a < Date.parse(END); a += 365 * DAY) {
    const b = Math.min(a + 364 * DAY, Date.parse(END));
    const j = await get(`https://previous-runs-api.open-meteo.com/v1/forecast?${base}&start_date=${iso(a)}&end_date=${iso(b)}&hourly=temperature_2m_previous_day1,temperature_2m_previous_day2,precipitation_previous_day1,precipitation_previous_day2`);
    put(j, "temperature_2m_previous_day1", "precipitation_previous_day1", 1);
    put(j, "temperature_2m_previous_day2", "precipitation_previous_day2", 2);
    await sleep(1500);
  }
  return { f, p, storm: await stormVars(base) };
}
// Variables de tormenta pronosticadas 1 y 2 días antes (Previous Runs API). Si alguna no existe en el archivo, se prueba sin ella.
async function stormVars(base) {
  const out = { 1: new Map(), 2: new Map() };
  const tries = [["cape", "lifted_index", "precipitation", "wind_gusts_10m", "relative_humidity_2m"], ["cape", "precipitation", "wind_gusts_10m", "relative_humidity_2m"], ["cape", "precipitation"]];
  for (const vars of tries) {
    try {
      for (let a = Date.parse(PREV_START); a < Date.parse(END); a += 365 * DAY) {
        const b = Math.min(a + 364 * DAY, Date.parse(END));
        const q = vars.flatMap(v => [v + "_previous_day1", v + "_previous_day2"]).join(",");
        const j = await get(`https://previous-runs-api.open-meteo.com/v1/forecast?${base}&start_date=${iso(a)}&end_date=${iso(b)}&hourly=${q}`, "json", 2);
        const h = j && j.hourly; if (!h) throw new Error("sin hourly");
        for (const L of [1, 2]) h.time.forEach((s, i) => { const o = {}; for (const v of vars) o[v] = h[v + "_previous_day" + L][i]; out[L].set(Date.parse(s + ":00Z"), o); });
        await sleep(1500);
      }
      STORM_VARS = vars; return out;
    } catch (e) { console.log(`  variables de tormenta [${vars.join(",")}] no disponibles (${e.message.slice(0, 80)})`); out[1].clear(); out[2].clear(); }
  }
  return out;
}
let STORM_VARS = null;

// ---------- 4. Modelo ----------
// Variables: [1, pronóstico, sen/cos hora, sen/cos 2·hora, sen/cos día del año, pronóstico·sen hora, pronóstico·cos hora]
function feats(fc, t) {
  const h = new Date(t).getUTCHours() / 24 * 2 * Math.PI;
  const d = ((t - Date.UTC(new Date(t).getUTCFullYear(), 0, 1)) / DAY) / 365.25 * 2 * Math.PI;
  return [1, fc, Math.sin(h), Math.cos(h), Math.sin(2 * h), Math.cos(2 * h), Math.sin(d), Math.cos(d), fc * Math.sin(h) / 30, fc * Math.cos(h) / 30];
}
function ridge(X, y, lam = 1) {
  const k = X[0].length, A = Array.from({ length: k }, () => Array(k).fill(0)), b = Array(k).fill(0);
  for (let n = 0; n < X.length; n++) { const x = X[n]; for (let i = 0; i < k; i++) { b[i] += x[i] * y[n]; for (let j = 0; j < k; j++) A[i][j] += x[i] * x[j]; } }
  for (let i = 1; i < k; i++) A[i][i] += lam; // no se penaliza el término constante
  // eliminación gaussiana
  for (let i = 0; i < k; i++) {
    let piv = i; for (let r = i + 1; r < k; r++) if (Math.abs(A[r][i]) > Math.abs(A[piv][i])) piv = r;
    [A[i], A[piv]] = [A[piv], A[i]]; [b[i], b[piv]] = [b[piv], b[i]];
    if (Math.abs(A[i][i]) < 1e-12) continue;
    for (let r = 0; r < k; r++) if (r !== i) { const c = A[r][i] / A[i][i]; for (let j = i; j < k; j++) A[r][j] -= c * A[i][j]; b[r] -= c * b[i]; }
  }
  return b.map((v, i) => Math.abs(A[i][i]) < 1e-12 ? 0 : v / A[i][i]);
}
const dot = (w, x) => w.reduce((s, v, i) => s + v * x[i], 0);
const mae = a => a.length ? a.reduce((s, v) => s + Math.abs(v), 0) / a.length : null;

function pairs(o, fmap) {
  const P = [];
  for (const [t, fc] of fmap) { const ob = o.get(t); if (ob && num(ob.T)) P.push({ t, f: fc, y: ob.T }); }
  return P.sort((a, b) => a.t - b.t);
}
// Prueba: el último 20 % (en el tiempo) de cada serie no se usa para entrenar.
function fitEval(P) {
  if (P.length < 600) return null;
  const cut = P[Math.floor(P.length * 0.8)].t;
  const tr = P.filter(p => p.t < cut), te = P.filter(p => p.t >= cut);
  if (tr.length < 400 || te.length < 100) return null;
  const w = ridge(tr.map(p => feats(p.f, p.t)), tr.map(p => p.y));
  const raw = mae(te.map(p => p.f - p.y)), cor = mae(te.map(p => dot(w, feats(p.f, p.t)) - p.y));
  const bias = te.reduce((s, p) => s + p.f - p.y, 0) / te.length;
  const wAll = ridge(P.map(p => feats(p.f, p.t)), P.map(p => p.y)); // modelo final con todos los datos
  return { w: wAll.map(v => +v.toFixed(5)), nTrain: tr.length, nTest: te.length, maeRaw: r2(raw), maeIA: r2(cor), biasRaw: r2(bias), use: cor < raw - 0.05, testFrom: iso(cut), testTo: iso(P[P.length - 1].t) };
}

// Lluvia: P(lluvia ≥ 0.5 mm en 6 h | el modelo dijo X mm en esas 6 h)
const BINS = [0, 0.1, 0.5, 1, 2, 5, 10, 25];
const bin = v => { let i = 0; while (i + 1 < BINS.length && v >= BINS[i + 1]) i++; return i; };
function rainRows(o, pmap) {
  const R = [];
  for (const [t, ob] of o) {
    if (!ob || !num(ob.p6) || new Date(t).getUTCHours() % 6) continue;
    let s = 0, ok = true;
    for (let k = 0; k < 6; k++) { const v = pmap.get(t - k * 3600e3); if (!num(v)) { ok = false; break; } s += v; }
    if (ok) R.push({ t, f: s, y: ob.p6 >= 0.5 ? 1 : 0 });
  }
  return R;
}
function rainFit(R) {
  R.sort((a, b) => a.t - b.t); if (R.length < 800) return null;
  const cut = R[Math.floor(R.length * 0.8)].t;
  const tr = R.filter(r => r.t < cut), te = R.filter(r => r.t >= cut);
  if (tr.length < 500 || te.length < 150 || tr.filter(r => r.y).length < 40) return null;
  const c = BINS.map(() => [0, 0]); for (const r of tr) { const b = bin(r.f); c[b][0] += r.y; c[b][1]++; }
  const clim = tr.reduce((s, r) => s + r.y, 0) / tr.length;
  const p = c.map(([y, n]) => (y + 2 * clim) / (n + 2)); // suavizado hacia la climatología
  for (let i = 1; i < p.length; i++) if (p[i] < p[i - 1]) p[i] = p[i - 1]; // monotonía: más lluvia pronosticada ⇒ no menos probable
  const brier = mae0 => te.reduce((s, r) => s + (mae0(r) - r.y) ** 2, 0) / te.length;
  const bIA = brier(r => p[bin(r.f)]), bClim = brier(() => clim), bRaw = brier(r => r.f >= 0.5 ? 1 : 0);
  const all = BINS.map(() => [0, 0]); for (const r of R) { const b = bin(r.f); all[b][0] += r.y; all[b][1]++; }
  const pAll = all.map(([y, n]) => (y + 2 * clim) / (n + 2)); for (let i = 1; i < pAll.length; i++) if (pAll[i] < pAll[i - 1]) pAll[i] = pAll[i - 1];
  return { bins: BINS, p: pAll.map(v => +v.toFixed(3)), n: all.map(x => x[1]), clim: +clim.toFixed(3), nTest: te.length, brierIA: +bIA.toFixed(4), brierClim: +bClim.toFixed(4), brierRaw: +bRaw.toFixed(4), use: bIA < bClim && bIA < bRaw };
}

// ---------- principal ----------
const sts = await stations();
console.log("Estaciones PY en NOAA:", sts.length, sts.map(s => s.name).join(", "));
const result = { updated: new Date().toISOString(), method: "MOS ridge por estación y anticipación (0, 1, 2 días); lluvia: calibración de frecuencias", trainFrom: START, testSplit: "último 20 % de cada serie", stations: [], global: {}, rain: {}, sources: ["NOAA NCEI Global Hourly (ISD)", "Open-Meteo Historical Forecast API", "Open-Meteo Previous Runs API"] };
const allP = { 0: [], 1: [], 2: [] }, allR = { 0: [], 1: [], 2: [] }, allS = { 1: [], 2: [] };
for (const st of sts) {
  try {
    const o = await obs(st);
    const nT = [...o.values()].filter(v => num(v.T)).length, nP = [...o.values()].filter(v => num(v.p6)).length;
    if (nT < 500) { console.log(`- ${st.name}: pocas mediciones (${nT}), se omite`); continue; }
    const fcs = await forecasts(st), { f, p } = fcs;
    console.log(`  pronósticos: D0 ${f[0].size} D1 ${f[1].size} D2 ${f[2].size} · pares D0 ${pairs(o, f[0]).length} · ejemplo obs ${new Date([...o.keys()][0]).toISOString()} fc ${f[0].size ? new Date([...f[0].keys()][0]).toISOString() : "-"}`);
    const entry = { id: st.id, name: st.name, lat: st.lat, lon: st.lon, nObs: nT, nRainObs: nP, leads: {} };
    for (const L of [0, 1, 2]) {
      const P = pairs(o, f[L]); allP[L].push(...P);
      allR[L].push(...rainRows(o, p[L]));
      const m = fitEval(P); if (m) entry.leads[L] = m;
    }
    result.stations.push(entry);
    if (fcs.storm) for (const L of [1, 2]) allS[L].push(...stormDays(st, o, fcs.storm[L]));
    console.log(`- ${st.name}: ${nT} temp, ${nP} lluvia6h ·`, Object.entries(entry.leads).map(([L, m]) => `D${L} ${m.maeRaw}→${m.maeIA} °C`).join(" · "));
  } catch (e) { console.log(`- ${st.name}: falló (${e.message})`); }
}
for (const L of [0, 1, 2]) {
  // modelo general (todas las estaciones juntas) para lugares lejos de una estación con historial
  allP[L].sort((a, b) => a.t - b.t);
  const g = fitEval(allP[L]); if (g) result.global[L] = g;
  const r = rainFit(allR[L]); if (r) result.rain[L] = r;
}
const storm = { updated: result.updated, vars: STORM_VARS, leads: {}, truth: "Día (hora de Paraguay) con tormenta reportada por la estación: código de tiempo presente o METAR con TS/VCTS (NOAA global-hourly)", sources: ["NOAA NCEI Global Hourly (ISD)", "Open-Meteo Previous Runs API"] };
for (const L of [1, 2]) { const m = stormFit(allS[L]); if (m) storm.leads[L] = m; console.log(`Tormenta D${L}:`, m ? JSON.stringify(m.test) : "sin datos suficientes (" + allS[L].length + " días)"); }
fs.mkdirSync(OUT, { recursive: true });
if (Object.keys(storm.leads).length) fs.writeFileSync(path.join(OUT, "storm-model.json"), JSON.stringify(storm));
const all = result.stations.flatMap(s => Object.values(s.leads).filter(m => m.use));
result.summary = all.length ? { models: all.length, maeRaw: r2(all.reduce((s, m) => s + m.maeRaw * m.nTest, 0) / all.reduce((s, m) => s + m.nTest, 0)), maeIA: r2(all.reduce((s, m) => s + m.maeIA * m.nTest, 0) / all.reduce((s, m) => s + m.nTest, 0)), nTest: all.reduce((s, m) => s + m.nTest, 0) } : null;
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "ia-model.json"), JSON.stringify(result));
console.log("Global:", JSON.stringify(Object.fromEntries(Object.entries(result.global).map(([L, m]) => [L, [m.maeRaw, m.maeIA, m.use]]))));
console.log("Lluvia:", JSON.stringify(Object.fromEntries(Object.entries(result.rain).map(([L, m]) => [L, [m.brierRaw, m.brierClim, m.brierIA, m.use]]))));
console.log("Resumen:", JSON.stringify(result.summary));
if (!result.stations.length) { console.error("Sin estaciones utilizables: no se publica."); process.exit(1); }

// ---------- Tormentas: regresión logística sobre días ----------
// Un "día" = 00–24 h de Paraguay (UTC−3). Se usa solo si la estación reportó al menos 6 veces ese día.
function stormDays(st, o, fmap) {
  const days = new Map();
  for (const [t, ob] of o) { if (!ob.rep) continue; const k = Math.floor((t - LOC) / DAY); const d = days.get(k) || { n: 0, th: 0 }; d.n++; d.th = d.th || ob.th; days.set(k, d); }
  const out = [];
  for (const [k, d] of days) {
    if (d.n < 6) continue; // estaciones sinópticas reportan cada 3 h: con 6+ reportes el día está razonablemente cubierto
    const start = k * DAY + LOC, hs = [];
    for (let h = 0; h < 24; h++) hs.push(fmap.get(start + h * 3600e3));
    const f = dayFeats(hs, st.lat, start); if (f) out.push({ t: start, y: d.th ? 1 : 0, ...f });
  }
  return out;
}
function logit(X, y, lam = 0.01, it = 400) {
  const k = X[0].length + 1, w = Array(k).fill(0), n = X.length;
  for (let r = 0; r < it; r++) { // descenso de gradiente con paso adaptativo simple
    const g = Array(k).fill(0);
    for (let i = 0; i < n; i++) { const z = w[0] + X[i].reduce((s, v, j) => s + v * w[j + 1], 0), p = 1 / (1 + Math.exp(-z)), e = p - y[i]; g[0] += e; X[i].forEach((v, j) => g[j + 1] += e * v); }
    for (let j = 0; j < k; j++) w[j] -= 1.5 * (g[j] / n + (j ? lam * w[j] : 0));
  }
  return w;
}
function auc(ps, ys) {
  const pos = ps.filter((_, i) => ys[i]), neg = ps.filter((_, i) => !ys[i]); if (!pos.length || !neg.length) return null;
  const all = ps.map((p, i) => [p, ys[i]]).sort((a, b) => a[0] - b[0]); let rank = 0, sumPos = 0;
  all.forEach(([, y], i) => { rank = i + 1; if (y) sumPos += rank; });
  return (sumPos - pos.length * (pos.length + 1) / 2) / (pos.length * neg.length);
}
function cats(ps, ys, thr) { let a = 0, b = 0, c = 0; ps.forEach((p, i) => { if (p >= thr && ys[i]) a++; else if (p >= thr) b++; else if (ys[i]) c++; }); return { pod: a / (a + c || 1), far: b / (a + b || 1), csi: a / (a + b + c || 1), hits: a, falseAlarms: b, misses: c }; }
function stormFit(S) {
  S.sort((a, b) => a.t - b.t); if (S.length < 1500 || S.filter(s => s.y).length < 100) return null;
  const cut = S[Math.floor(S.length * 0.8)].t, tr = S.filter(s => s.t < cut), te = S.filter(s => s.t >= cut);
  const yTr = tr.map(s => s.y), yTe = te.map(s => s.y);
  const w = logit(tr.map(s => s.x), yTr), wProxy = logit(tr.map(s => [s.proxy / 10]), yTr);
  // climatología por mes (entrenamiento)
  const mon = Array.from({ length: 12 }, () => [0, 0]); tr.forEach(s => { const m = new Date(s.t).getUTCMonth(); mon[m][0] += s.y; mon[m][1]++; });
  const clim = s => { const [a, n] = mon[new Date(s.t).getUTCMonth()]; return (a + 1) / (n + 2); };
  const pIA = te.map(s => plog(w, s.x)), pPx = te.map(s => plog(wProxy, [s.proxy / 10])), pCl = te.map(clim);
  const brier = ps => ps.reduce((a, p, i) => a + (p - yTe[i]) ** 2, 0) / ps.length;
  // umbral de alerta elegido SOLO con datos de entrenamiento (máximo CSI)
  const pTr = tr.map(s => plog(w, s.x)); let best = [0.5, -1];
  for (let th = 0.1; th <= 0.8; th += 0.02) { const c = cats(pTr, yTr, th); if (c.csi > best[1]) best = [+th.toFixed(2), c.csi]; }
  const bIA = brier(pIA), bCl = brier(pCl), bPx = brier(pPx);
  const wAll = logit(S.map(s => s.x), S.map(s => s.y));
  return {
    w: wAll.map(v => +v.toFixed(4)), threshold: best[0], nDays: S.length, stormRate: +(S.filter(s => s.y).length / S.length).toFixed(3),
    test: { from: iso(cut), to: iso(te[te.length - 1].t), n: te.length, storms: yTe.filter(Boolean).length,
      brierIA: +bIA.toFixed(4), brierClim: +bCl.toFixed(4), brierProxy: +bPx.toFixed(4), bssVsClim: +(1 - bIA / bCl).toFixed(3),
      aucIA: +(auc(pIA, yTe) || 0).toFixed(3), aucProxy: +(auc(pPx, yTe) || 0).toFixed(3), ...Object.fromEntries(Object.entries(cats(pIA, yTe, best[0])).map(([k, v]) => [k, +(+v).toFixed(3)])) },
    use: bIA < bCl && bIA <= bPx
  };
}

// ---------- datos sintéticos SOLO para probar la lógica (IA_MOCK=1) ----------
function truth(st, t) { const h = new Date(t).getUTCHours(); return 24 + 6 * Math.sin((h - 12) / 24 * 2 * Math.PI) + 5 * Math.cos(((t / DAY) % 365) / 365 * 2 * Math.PI) + (st.lat > -23 ? 2 : 0); }
function mockIsd(st, y) {
  let s = ""; for (let t = Date.UTC(y, 0, 1); t < Math.min(Date.UTC(y + 1, 0, 1), Date.parse(END)); t += 3 * 3600e3) {
    const d = new Date(t), T = truth(st, t) + Math.sin(t / 7e6) * 1.5, rain = Math.sin(t / 9e6) > 0.85 ? 30 : 0;
    s += `${d.getUTCFullYear()} ${d.getUTCMonth() + 1} ${d.getUTCDate()} ${d.getUTCHours()} ${Math.round(T * 10)} 0 0 0 0 0 -9999 ${d.getUTCHours() % 6 ? -9999 : rain} ${stormMock(t) > 0.7 ? 1 : 0}\n`;
  } return s;
}
function mockFc(st) {
  const f = { 0: new Map(), 1: new Map(), 2: new Map() }, p = { 0: new Map(), 1: new Map(), 2: new Map() };
  for (let t = Date.parse(START); t < Date.parse(END); t += 3600e3) for (const L of [0, 1, 2]) {
    const h = new Date(t).getUTCHours();
    f[L].set(t, truth(st, t) - 2 + 1.2 * Math.cos(h / 24 * 2 * Math.PI) + Math.sin(t / 7e6) * 1.5 * (1 - 0.2 * L));
    p[L].set(t, Math.sin(t / 9e6) > 0.8 ? 1 : 0);
  }
  const storm = { 1: new Map(), 2: new Map() };
  for (let t = Date.parse(START); t < Date.parse(END); t += 3600e3) for (const L of [1, 2]) storm[L].set(t, { cape: 3000 * Math.max(0, stormMock(t) + 0.15 * Math.sin(t / 1.3e6 * L)), precipitation: stormMock(t) > 0.5 ? 2 : 0 });
  STORM_VARS = ["cape", "precipitation"];
  return { f, p, storm };
}

function stormMock(t) { const d = Math.floor((t - 3 * 3600e3) / DAY); return (Math.sin(d * 1.7) + 1) / 2; }
