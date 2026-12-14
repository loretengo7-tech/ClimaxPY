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

const OUT = process.argv[2] || "ia-out";
const MOCK = !!process.env.IA_MOCK;
const START = "2022-01-01", PREV_START = "2024-01-01";
const UA = { "User-Agent": "CLIMA-PY-ia/1.0 (GitHub Actions)" };
const DAY = 86400e3;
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
    for (let k = 1; k < lines.length; k++) {
      const c = splitCsv(lines[k]); if (c.length < head.length - 2) continue;
      const t0 = Date.parse(c[iD] + "Z"); if (!t0) continue;
      const t = Math.round(t0 / 3600e3) * 3600e3; // METAR de :00 o :30 → hora más cercana
      const [tv, tq] = (c[iT] || "").split(","), T = tv && tv !== "+9999" && /^[01459AMCIPRU]$/.test(tq) ? +tv / 10 : null;
      let p6 = null;
      for (const i of iA) { const [hh, dd, , q] = (c[i] || "").split(","); if (+hh === 6 && dd !== "9999" && q !== "3" && q !== "7") p6 = +dd / 10; }
      const prev = m.get(t) || {};
      m.set(t, { T: num(T) && T > -15 && T < 50 ? T : prev.T ?? null, p6: p6 ?? prev.p6 ?? null });
    }
  }
  return m;
}
function splitCsv(l) { const o = []; let cur = "", q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === "," && !q) { o.push(cur); cur = ""; } else cur += ch; } o.push(cur); return o; }
function parseLite(txt, m) {
  for (const l of txt.split("\n")) {
    const f = l.trim().split(/\s+/).map(Number); if (f.length < 12) continue;
    const t = Date.UTC(f[0], f[1] - 1, f[2], f[3]);
    m.set(t, { T: f[4] === -9999 ? null : f[4] / 10, p6: f[11] === -9999 ? null : f[11] === -1 ? 0 : f[11] / 10 });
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
  return { f, p };
}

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
const allP = { 0: [], 1: [], 2: [] }, allR = { 0: [], 1: [], 2: [] };
for (const st of sts) {
  try {
    const o = await obs(st);
    const nT = [...o.values()].filter(v => num(v.T)).length, nP = [...o.values()].filter(v => num(v.p6)).length;
    if (nT < 500) { console.log(`- ${st.name}: pocas mediciones (${nT}), se omite`); continue; }
    const { f, p } = await forecasts(st);
    console.log(`  pronósticos: D0 ${f[0].size} D1 ${f[1].size} D2 ${f[2].size} · pares D0 ${pairs(o, f[0]).length} · ejemplo obs ${new Date([...o.keys()][0]).toISOString()} fc ${f[0].size ? new Date([...f[0].keys()][0]).toISOString() : "-"}`);
    const entry = { id: st.id, name: st.name, lat: st.lat, lon: st.lon, nObs: nT, nRainObs: nP, leads: {} };
    for (const L of [0, 1, 2]) {
      const P = pairs(o, f[L]); allP[L].push(...P);
      allR[L].push(...rainRows(o, p[L]));
      const m = fitEval(P); if (m) entry.leads[L] = m;
    }
    result.stations.push(entry);
    console.log(`- ${st.name}: ${nT} temp, ${nP} lluvia6h ·`, Object.entries(entry.leads).map(([L, m]) => `D${L} ${m.maeRaw}→${m.maeIA} °C`).join(" · "));
  } catch (e) { console.log(`- ${st.name}: falló (${e.message})`); }
}
for (const L of [0, 1, 2]) {
  // modelo general (todas las estaciones juntas) para lugares lejos de una estación con historial
  allP[L].sort((a, b) => a.t - b.t);
  const g = fitEval(allP[L]); if (g) result.global[L] = g;
  const r = rainFit(allR[L]); if (r) result.rain[L] = r;
}
const all = result.stations.flatMap(s => Object.values(s.leads).filter(m => m.use));
result.summary = all.length ? { models: all.length, maeRaw: r2(all.reduce((s, m) => s + m.maeRaw * m.nTest, 0) / all.reduce((s, m) => s + m.nTest, 0)), maeIA: r2(all.reduce((s, m) => s + m.maeIA * m.nTest, 0) / all.reduce((s, m) => s + m.nTest, 0)), nTest: all.reduce((s, m) => s + m.nTest, 0) } : null;
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "ia-model.json"), JSON.stringify(result));
console.log("Global:", JSON.stringify(Object.fromEntries(Object.entries(result.global).map(([L, m]) => [L, [m.maeRaw, m.maeIA, m.use]]))));
console.log("Lluvia:", JSON.stringify(Object.fromEntries(Object.entries(result.rain).map(([L, m]) => [L, [m.brierRaw, m.brierClim, m.brierIA, m.use]]))));
console.log("Resumen:", JSON.stringify(result.summary));
if (!result.stations.length) { console.error("Sin estaciones utilizables: no se publica."); process.exit(1); }

// ---------- datos sintéticos SOLO para probar la lógica (IA_MOCK=1) ----------
function truth(st, t) { const h = new Date(t).getUTCHours(); return 24 + 6 * Math.sin((h - 12) / 24 * 2 * Math.PI) + 5 * Math.cos(((t / DAY) % 365) / 365 * 2 * Math.PI) + (st.lat > -23 ? 2 : 0); }
function mockIsd(st, y) {
  let s = ""; for (let t = Date.UTC(y, 0, 1); t < Math.min(Date.UTC(y + 1, 0, 1), Date.parse(END)); t += 3 * 3600e3) {
    const d = new Date(t), T = truth(st, t) + Math.sin(t / 7e6) * 1.5, rain = Math.sin(t / 9e6) > 0.85 ? 30 : 0;
    s += `${d.getUTCFullYear()} ${d.getUTCMonth() + 1} ${d.getUTCDate()} ${d.getUTCHours()} ${Math.round(T * 10)} 0 0 0 0 0 -9999 ${d.getUTCHours() % 6 ? -9999 : rain}\n`;
  } return s;
}
function mockFc(st) {
  const f = { 0: new Map(), 1: new Map(), 2: new Map() }, p = { 0: new Map(), 1: new Map(), 2: new Map() };
  for (let t = Date.parse(START); t < Date.parse(END); t += 3600e3) for (const L of [0, 1, 2]) {
    const h = new Date(t).getUTCHours();
    f[L].set(t, truth(st, t) - 2 + 1.2 * Math.cos(h / 24 * 2 * Math.PI) + Math.sin(t / 7e6) * 1.5 * (1 - 0.2 * L));
    p[L].set(t, Math.sin(t / 9e6) > 0.8 ? 1 : 0);
  }
  return { f, p };
}
