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
import { dayFeats, plog, predict, featInfo, SHEAR, MODELS } from "../js/stormfeats.js";

const OUT = process.argv[2] || "ia-out";
const MOCK = !!process.env.IA_MOCK;
const START = "2022-01-01", PREV_START = "2024-01-01";
// Memoria histórica de tormentas: reanálisis ERA5 (cómo estaba la atmósfera cada día) + tormentas observadas por NOAA.
// Cada corrida (diaria) agrega años más viejos (hacia HIST_FROM) y los guarda en storm-hist.json.gz (rama "ia"), así la IA
// sigue aprendiendo semana a semana sin que cada corrida tarde más.
const HIST_FROM = +(process.env.IA_HIST_FROM || 1990), HIST_YEARS_PER_RUN = +(process.env.IA_HIST_YEARS || 3);
const HIST_MINUTES = +(process.env.IA_HIST_MIN || 60);
const UA = { "User-Agent": "CLIMA-PY-ia/1.0 (GitHub Actions)" };
const DAY = 86400e3, LOC = 3 * 3600e3; // LOC: Paraguay = UTC−3
const iso = t => new Date(t).toISOString().slice(0, 10);
const END = iso(Date.now() - 3 * DAY);
const num = v => typeof v === "number" && isFinite(v);
const r2 = v => Math.round(v * 100) / 100;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url, type = "json", tries = 6) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(120000) });
      if (r.status === 404) return null;
      if (r.status === 429) { console.log("  límite de Open-Meteo: espero 70 s"); await sleep(70000); continue; } // respetar el límite gratuito
      if (!r.ok) throw new Error("HTTP " + r.status + " " + url.slice(0, 90));
      return type === "json" ? await r.json() : type === "text" ? await r.text() : Buffer.from(await r.arrayBuffer()); // "buf" → binario
    } catch (e) { last = e; await sleep(4000 * (i + 1)); }
  }
  throw last;
}

// ---------- 1. Estaciones de Paraguay en NOAA ----------
function csvRow(l) { return l.split('","').map(s => s.replace(/^"|"$/g, "")); }
async function stations() {
  if (MOCK) return [{ id: "862180-99999", name: "ASUNCION (MOCK)", lat: -25.24, lon: -57.52, core: true }, { id: "860680-99999", name: "MCAL ESTIGARRIBIA (MOCK)", lat: -22.05, lon: -60.62, core: true }];
  const t = await get("https://www.ncei.noaa.gov/pub/data/noaa/isd-history.csv", "text");
  const out = [];
  for (const l of t.split("\n").slice(1)) {
    const c = csvRow(l); if (c.length < 11 || !["PA", "BR", "AR", "BL"].includes(c[3])) continue;
    const lat = +c[6], lon = +c[7];
    if (+c[10] < 20250101 || +c[9] > 20230101) continue;
    if (c[3] === "PA" && lat > -28.5 && lat < -19 && lon > -63 && lon < -54) out.push({ id: c[0] + "-" + c[1], name: c[2], lat, lon, core: true });
    // Vecinos con el mismo clima de tormentas (Brasil, Argentina, Bolivia cerca de la frontera): solo para entrenar tormentas.
    else if (c[3] !== "PA" && lat > -30 && lat < -17 && lon > -64 && lon < -51 && !/\bAFB\b|\bBASE\b/.test(c[2])) out.push({ id: c[0] + "-" + c[1], name: c[2] + " (" + c[3] + ")", lat, lon, core: false });
  }
  const d = s => Math.hypot(s.lat + 23.4, s.lon + 58.4);
  const nb = out.filter(s => !s.core).sort((a, b) => d(a) - d(b)).slice(0, 22);
  return out.filter(s => s.core).concat(nb);
}

// ---------- 2. Observaciones NOAA (global-hourly; ISD-Lite solo para datos sintéticos) ----------
// Columnas: año mes día hora temp(×10) rocío presión dirViento velViento cielo lluvia1h lluvia6h  (-9999 = falta)
async function obs(st, y0 = +START.slice(0, 4), y1 = new Date().getUTCFullYear()) {
  const m = new Map(); // epoch-hora UTC → {t, p6}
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
  // cortes de red o límite de Open-Meteo: se reintenta la estación entera (hasta 2 veces) en vez de perder sus días
  for (let r = 0; r < 3; r++) {
    const o = await stormVars1(base);
    if (o[1].size || !STORM_VARS) return o;
    console.log(`  variables de tormenta: reintento ${r + 1} de la estación en 90 s`); await sleep(90000);
  }
  return { 1: new Map(), 2: new Map() };
}
async function stormVars1(base) {
  const out = { 1: new Map(), 2: new Map() };
  const tries = STORM_VARS ? [STORM_VARS] : [["cape", "lifted_index", "precipitation", "wind_gusts_10m", "relative_humidity_2m", "total_column_integrated_water_vapour", ...SHEAR, "relative_humidity_700hPa"], ["cape", "lifted_index", "convective_inhibition", "precipitation", "wind_gusts_10m", "relative_humidity_2m"], ["cape", "lifted_index", "precipitation", "wind_gusts_10m", "relative_humidity_2m"], ["cape", "precipitation", "wind_gusts_10m", "relative_humidity_2m"], ["cape", "precipitation"]];
  for (const vars of tries) {
    try {
      for (let a = Date.parse(PREV_START); a < Date.parse(END); a += 365 * DAY) {
        const b = Math.min(a + 364 * DAY, Date.parse(END));
        const q = vars.flatMap(v => [v + "_previous_day1", v + "_previous_day2"]).join(",");
        const j = await get(`https://previous-runs-api.open-meteo.com/v1/forecast?${base}&start_date=${iso(a)}&end_date=${iso(b)}&hourly=${q}`, "json", 6);
        if (j && j.error) throw new Error(String(j.reason || "error"));
        const h = j && j.hourly; if (!h) throw new Error("sin hourly");
        for (const L of [1, 2]) h.time.forEach((s, i) => { const o = {}; for (const v of vars) o[v] = h[v + "_previous_day" + L][i]; out[L].set(Date.parse(s + ":00Z"), o); });
        await sleep(1500);
      }
      if (!STORM_VARS) {
        // Variables que el archivo devuelve vacías (o casi): se descartan para todo el entrenamiento.
        const vals = [...out[1].values()];
        const keep = vars.filter(v => vals.filter(o => num(o[v])).length >= 0.8 * vals.length);
        console.log("  variables de tormenta con datos:", keep.join(","), "· descartadas:", vars.filter(v => !keep.includes(v)).join(",") || "ninguna");
        if (!keep.includes("cape") || !keep.includes("precipitation")) throw new Error("variable sin datos: faltan CAPE o lluvia");
        // la cizalladura necesita las 4 variables de viento: si falta una, se sacan todas
        STORM_VARS = SHEAR.every(v => keep.includes(v)) ? keep : keep.filter(v => !SHEAR.includes(v));
      }
      await modelVars(base, out);
      return out;
    } catch (e) {
      console.log(`  variables de tormenta [${vars.join(",")}] fallaron (${e.message.slice(0, 80)})`); out[1].clear(); out[2].clear();
      if (STORM_VARS || !/HTTP 400|invalid|Cannot|variable/i.test(e.message)) return out; // error de red/límite: no cambiar de variables
    }
  }
  return out;
}
let STORM_VARS = null, STORM_MVARS = null; // MVARS: pistas de otros modelos del tiempo, p. ej. "cape@gfs_seamless"
const ALLV = () => (STORM_VARS || []).concat(STORM_MVARS || []);
// CAPE y lluvia pronosticadas 1 y 2 días antes por otros modelos (GFS, ICON): si coinciden con el principal, la tormenta es más creíble.
async function modelVars(base, out) {
  const cand = STORM_MVARS ? [...new Set(STORM_MVARS.map(v => v.split("@")[1]))] : MODELS;
  const got = [];
  for (const m of cand) {
    try {
      for (let a = Date.parse(PREV_START); a < Date.parse(END); a += 365 * DAY) {
        const b = Math.min(a + 364 * DAY, Date.parse(END));
        const j = await get(`https://previous-runs-api.open-meteo.com/v1/forecast?${base}&models=${m}&start_date=${iso(a)}&end_date=${iso(b)}&hourly=cape_previous_day1,cape_previous_day2,precipitation_previous_day1,precipitation_previous_day2`, "json", 6);
        if (j && j.error) throw new Error(String(j.reason || "error"));
        const h = j && j.hourly; if (!h) throw new Error("sin hourly");
        for (const L of [1, 2]) h.time.forEach((s, i) => { const t = Date.parse(s + ":00Z"), o = out[L].get(t); if (o) { o["cape@" + m] = h["cape_previous_day" + L][i]; o["precipitation@" + m] = h["precipitation_previous_day" + L][i]; } });
        await sleep(1500);
      }
      const vals = [...out[1].values()], ok = ["cape", "precipitation"].every(v => vals.filter(o => num(o[v + "@" + m])).length >= 0.8 * vals.length);
      if (ok) got.push(m); else if (!STORM_MVARS) console.log(`  modelo ${m}: casi sin datos en el archivo, no se usa`);
    } catch (e) { if (!STORM_MVARS) console.log(`  modelo ${m}: falló (${e.message.slice(0, 80)}), no se usa`); else throw e; }
  }
  if (!STORM_MVARS) { STORM_MVARS = got.flatMap(m => ["cape@" + m, "precipitation@" + m]); console.log("  otros modelos del tiempo:", got.join(",") || "ninguno"); }
}
const NO_STORM = new Set();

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
    if (!st.core) {
      const sv = await stormVars(`latitude=${st.lat}&longitude=${st.lon}&timezone=GMT`);
      const dd = [];
      for (const L of [1, 2]) {
        const x = stormDays(st, o, sv[L]);
        // Estaciones que nunca reportan tormenta (automáticas sin sensor de rayos/truenos) darían etiquetas falsas de "no hubo": se excluyen.
        if (x.length && x.filter(d => d.y).length / x.length < 0.02) { NO_STORM.add(st.id); if (L === 1) console.log(`  ${st.name}: casi nunca reporta tormentas (${x.filter(d => d.y).length}/${x.length}): se excluye`); dd.push(0); continue; }
        allS[L].push(...x); dd.push(x.length);
      }
      console.log(`- ${st.name} (vecina, solo tormentas): ${nT} obs · días D1 ${dd[0]}, tormentas ${allS[1].slice(-dd[0]).filter(x => x.y).length}`);
      continue;
    }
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
// Fuente histórica de la atmósfera: se prueban varias de Open-Meteo y se usa la primera que trae TODAS las variables
// de tormenta (algunos archivos, como ERA5, no traen CAPE). Se recuerda la que anduvo para no gastar consultas.
const HIST_SRC = [
  { n: "pronóstico histórico (día 0)", u: "https://historical-forecast-api.open-meteo.com/v1/forecast", m: null, from: 2022, chunk: 3 }, // trae CAPE e índice de levantamiento
  { n: "ERA5 (ecmwf_ifs)", u: "https://archive-api.open-meteo.com/v1/archive", m: "ecmwf_ifs", from: 2017 },
  { n: "ERA5", u: "https://archive-api.open-meteo.com/v1/archive", m: "era5", from: 1940 },
  { n: "ERA5 seamless", u: "https://archive-api.open-meteo.com/v1/archive", m: "era5_seamless", from: 1940 },
];
const srcOk = new Map(); // nombre → true/false
const hist = await history(sts);
const storm = { updated: result.updated, vars: STORM_VARS, mvars: STORM_MVARS || [], leads: {}, truth: "Día (hora de Paraguay) con tormenta reportada por la estación: código de tiempo presente o METAR con TS/VCTS (NOAA global-hourly)", sources: ["NOAA NCEI Global Hourly (ISD)", "Open-Meteo Previous Runs API", "Open-Meteo Historical Weather API (ERA5)"] };
for (const L of [1, 2]) { const m = stormFit(allS[L], hist, (STORM_MVARS || []).length); if (m) storm.leads[L] = m; console.log(`Tormenta D${L}:`, m ? m.method + " " + JSON.stringify(m.valBrier) + " " + m.testScope + " " + JSON.stringify(m.test) + " · todas: " + JSON.stringify(m.testAll) : "sin datos suficientes (" + allS[L].length + " días)"); }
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

// ---------- Memoria histórica de tormentas (crece en cada corrida) ----------
// Cada fila es un día en una estación: lo que mostraba el reanálisis ERA5 (CAPE, lluvia, etc.) y si la estación
// reportó tormenta. ERA5 no es un pronóstico, así que el entrenamiento la usa solo si mejora la validación con
// pronósticos reales (ver stormFit); la prueba final siempre es con pronósticos reales.
async function loadHist() {
  let buf = null;
  try {
    if (process.env.IA_HIST_IN) buf = fs.existsSync(process.env.IA_HIST_IN) ? fs.readFileSync(process.env.IA_HIST_IN) : null;
    else if (!MOCK && process.env.GITHUB_REPOSITORY) buf = await get(`https://raw.githubusercontent.com/${process.env.GITHUB_REPOSITORY}/ia/storm-hist.json.gz`, "buf", 3);
  } catch (e) { console.log("  memoria histórica: no se pudo leer la anterior (" + e.message.slice(0, 80) + ")"); }
  if (!buf) return { vars: null, done: {}, rows: [] };
  try { return JSON.parse(zlib.gunzipSync(buf).toString()); } catch (e) { console.log("  memoria histórica dañada: se empieza de cero"); return { vars: null, done: {}, rows: [] }; }
}
async function era5(st, y) {
  const m = new Map();
  if (MOCK) { for (let t = Date.UTC(y, 0, 1); t < Date.UTC(y + 1, 0, 1); t += 3600e3) m.set(t, { cape: 3000 * Math.max(0, stormMock(t) + 0.1 * Math.sin(t / 1.7e6)), precipitation: stormMock(t) > 0.5 ? 2 : 0 }); return m; }
  let lastErr = HIST_SRC.some(S => y >= S.from) ? "ninguna fuente histórica trae las variables" : "ninguna fuente cubre " + y;
  for (const S of HIST_SRC) {
    if (y < S.from || srcOk.get(S.n) === false) continue;
    // pedidos por tramos (trimestres) para que el servidor no corte la conexión con un año entero
    const step = S.chunk || 12, parts = [];
    for (let mo = 1; mo <= 12; mo += step) {
      const e = mo + step - 1, last = new Date(Date.UTC(y, e, 0)).getUTCDate(), p2 = n => String(n).padStart(2, "0");
      const j = await get(`${S.u}?latitude=${st.lat}&longitude=${st.lon}&timezone=GMT${S.m ? "&models=" + S.m : ""}&start_date=${y}-${p2(mo)}-01&end_date=${y}-${p2(e)}-${last}&hourly=${STORM_VARS.join(",")}`, "json", 5);
      if (j && j.error && /limit/i.test(j.reason || "")) throw new Error("límite de Open-Meteo: " + j.reason);
      parts.push(j && j.hourly);
    }
    const h = parts.every(Boolean) ? { time: parts.flatMap(q => q.time) } : null;
    if (h) for (const v of STORM_VARS) h[v] = parts.every(q => q[v]) ? parts.flatMap(q => q[v]) : null;
    const miss = h ? STORM_VARS.filter(v => !h[v] || h[v].filter(num).length < 0.8 * h.time.length) : STORM_VARS;
    if (miss.length) { lastErr = `${S.n} no trae ${miss.join(",")}`; if (!srcOk.has(S.n)) { console.log("  memoria histórica: " + lastErr + ", se prueba otra fuente"); srcOk.set(S.n, false); } continue; }
    if (!srcOk.get(S.n)) console.log(`  memoria histórica: se usa ${S.n} (desde ${S.from})`);
    srcOk.set(S.n, true); m.src = S.n;
    h.time.forEach((s, i) => { const o = {}; for (const v of STORM_VARS) o[v] = h[v][i]; m.set(Date.parse(s + ":00Z"), o); });
    return m;
  }
  throw new Error(lastErr);
}
function enc(d) { return [Math.round((d.t - LOC) / DAY), d.y, d.core ? 1 : 0, +d.proxy.toFixed(4), ...d.x.map(v => +v.toFixed(4))]; }
function dec(r) { return ({ t: r[0] * DAY + LOC, y: r[1], core: !!r[2], proxy: r[3], x: r.slice(4), hist: 1 }); }
async function history(sts) {
  if (!STORM_VARS) { console.log("Memoria histórica: sin variables de tormenta en esta corrida, se omite"); return []; }
  if ((STORM_MVARS || []).length || SHEAR.some(v => STORM_VARS.includes(v))) { console.log("Memoria histórica: el modelo usa pistas que el archivo histórico no tiene (otros modelos / viento en altura), se omite"); return []; }
  const H = await loadHist();
  if (H.vars && H.vars.join() !== STORM_VARS.join()) { console.log(`Memoria histórica: cambiaron las variables (${H.vars} → ${STORM_VARS}), se rearma`); H.rows = []; H.done = {}; }
  H.vars = STORM_VARS;
  const yTop = +PREV_START.slice(0, 4) - 1, deadline = Date.now() + HIST_MINUTES * 60e3;
  let added = 0, years = 0, stop = null, fails = 0;
  const usable = sts.filter(st => !NO_STORM.has(st.id));
  for (let pass = 0; pass < HIST_YEARS_PER_RUN && !stop; pass++) {
    for (const st of usable) {
      if (Date.now() > deadline) { stop = "se acabó el tiempo de esta corrida"; break; }
      const done = H.done[st.id] || (H.done[st.id] = []);
      let y = yTop; while (y >= HIST_FROM && done.includes(y)) y--;
      if (y < HIST_FROM) continue;
      try {
        const o = await obs(st, y, y);
        if (o.size < 300) { done.push(y); continue; } // la estación no tiene ese año en NOAA
        const e = await era5(st, y), rows = stormDays(st, o, e);
        const nDays = new Set([...o.keys()].map(t => Math.floor((t - LOC) / DAY))).size;
        if (!rows.length && nDays > 60) throw new Error(`ERA5 no permitió armar días (${nDays} días con reportes)`);
        if (rows.length && rows.filter(r => r.y).length / rows.length < 0.01) { console.log(`  ${st.name} ${y}: casi sin tormentas reportadas, no se usa`); done.push(y); continue; }
        H.rows.push(...rows.map(enc)); done.push(y); added += rows.length; years++;
        fails = 0;
      } catch (e) {
        if (/ninguna fuente (cubre|histórica)|no permitió armar días/.test(e.message)) { done.push(y); console.log("  memoria histórica: " + st.name + " " + y + " sin días armables, se saltea"); continue; } // sin fuente con CAPE para ese año
        // cortes de red: se saltea esa estación-año (se reintenta en la próxima corrida); se frena solo si fallan varias seguidas o es el límite
        const msg = `${st.name} ${y}: ${e.message.slice(0, 120)}`;
        if (/límite/.test(e.message) || ++fails >= 4) { stop = msg; break; }
        console.log("  memoria histórica: falló " + msg + ", sigo con otra estación"); await sleep(15000);
      }
    }
  }
  const allDone = Object.values(H.done).flat(), oldest = allDone.length ? Math.min(...allDone) : null;
  console.log(`Memoria histórica: +${added} días (${years} estación-años) en esta corrida · total ${H.rows.length} días · hasta ${oldest ?? "-"}${stop ? " · se frenó: " + stop : ""}`);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "storm-hist.json.gz"), zlib.gzipSync(JSON.stringify(H), { level: 9 }));
  return H.rows.map(dec);
}

// ---------- Ingeniería inversa del modelo ----------
// 1) errores: en qué meses acierta, falla o da falsas alarmas (prueba);
// 2) qué aprendió: importancia de cada variable (cuánto empeora la prueba si se mezcla esa variable al azar)
//    y cómo es un día típico con y sin tormenta;
// 3) tormentas pasadas: reglas simples (dos variables) que precedieron tormentas en toda la historia, con su tasa en la prueba.
function insights(model, tr, te, all, thrOf) {
  const F = featInfo(ALLV()), k = tr[0].x.length, y = te.map(s => s.y);
  const p = te.map(s => predict(model, s.x)), brier = ps => ps.reduce((a, v, i) => a + (v - y[i]) ** 2, 0) / ps.length, b0 = brier(p);
  // 1) errores por mes
  const byMonth = Array.from({ length: 12 }, (_, m) => ({ m: m + 1, n: 0, storms: 0, hits: 0, falseAlarms: 0, misses: 0 }));
  te.forEach((s, i) => { const r = byMonth[new Date(s.t).getUTCMonth()], w = p[i] >= thrOf(s); r.n++; if (s.y) r.storms++; if (w && s.y) r.hits++; else if (w) r.falseAlarms++; else if (s.y) r.misses++; });
  // 2) importancia por permutación (semilla fija → resultado reproducible)
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const imp = [];
  for (let j = 0; j < k; j++) {
    const col = te.map(s => s.x[j]); for (let i = col.length - 1; i > 0; i--) { const r = Math.floor(rnd() * (i + 1)); [col[i], col[r]] = [col[r], col[i]]; }
    imp.push(brier(te.map((s, i) => predict(model, s.x.map((v, jj) => jj === j ? col[i] : v)))) - b0);
  }
  // las dos de "época del año" (seno y coseno) se informan juntas
  const groups = new Map(); F.forEach((f, j) => { if (j >= k) return; const g = groups.get(f.n) || { n: f.n, k: f.k, d: 0 }; g.d += Math.max(0, imp[j]); groups.set(f.n, g); });
  const tot = [...groups.values()].reduce((a, g) => a + g.d, 0) || 1;
  const importance = [...groups.values()].map(g => ({ k: g.k, n: g.n, share: +(g.d / tot).toFixed(3) })).sort((a, b) => b.share - a.share);
  const med = (D, j) => { const v = D.map(s => s.x[j]).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
  const yes = tr.filter(s => s.y), no = tr.filter(s => !s.y);
  const profile = F.slice(0, k).map((f, j) => ({ k: f.k, n: f.n, u: f.u, storm: +f.inv(med(yes, j)).toFixed(1), calm: +f.inv(med(no, j)).toFixed(1) })).filter(f => !["sin", "cos", "lat", "capepr"].includes(f.k));
  // 3) reglas de dos variables minadas en toda la historia; se informa también su tasa en la prueba
  const top = importance.filter(g => !["sin", "lat", "capepr"].includes(g.k)).slice(0, 4).map(g => F.findIndex(f => f.k === g.k)).filter(j => j >= 0 && j < k);
  const base = all.filter(s => s.y).length / all.length, rules = [];
  const qv = (j, q) => { const v = all.map(s => s.x[j]).sort((a, b) => a - b); return v[Math.floor(q * (v.length - 1))]; };
  const dir = j => F[j].k === "li" || F[j].k === "cin" ? -1 : 1; // índice de levantamiento y CIN: más bajo = más inestable
  const ok = (s, j, t) => dir(j) > 0 ? s.x[j] >= t : s.x[j] <= t;
  for (let a = 0; a < top.length; a++) for (let b = a + 1; b < top.length; b++) for (const qa of [0.6, 0.75, 0.9]) for (const qb of [0.6, 0.75, 0.9]) {
    const ja = top[a], jb = top[b], ta = qv(ja, dir(ja) > 0 ? qa : 1 - qa), tb = qv(jb, dir(jb) > 0 ? qb : 1 - qb);
    if (ta === qv(ja, dir(ja) > 0 ? 0 : 1) || tb === qv(jb, dir(jb) > 0 ? 0 : 1)) continue; // corte igual al mínimo (p. ej. lluvia ≥ 0): no filtra nada
    const hit = all.filter(s => ok(s, ja, ta) && ok(s, jb, tb)); if (hit.length < 200) continue;
    const rate = hit.filter(s => s.y).length / hit.length, cover = hit.filter(s => s.y).length / (all.filter(s => s.y).length || 1);
    const ht = te.filter(s => ok(s, ja, ta) && ok(s, jb, tb));
    rules.push({ if: [[F[ja].n, dir(ja) > 0 ? "≥" : "≤", +F[ja].inv(ta).toFixed(1), F[ja].u], [F[jb].n, dir(jb) > 0 ? "≥" : "≤", +F[jb].inv(tb).toFixed(1), F[jb].u]],
      days: hit.length, stormRate: +rate.toFixed(3), lift: +(rate / base).toFixed(2), coverStorms: +cover.toFixed(3), testDays: ht.length, testRate: ht.length >= 30 ? +(ht.filter(s => s.y).length / ht.length).toFixed(3) : null });
  }
  rules.sort((a, b) => b.lift * Math.sqrt(b.coverStorms) - a.lift * Math.sqrt(a.coverStorms));
  const pick = []; for (const r of rules) { if (pick.length >= 3) break; if (pick.some(q => q.if[0][0] === r.if[0][0] && q.if[1][0] === r.if[1][0])) continue; pick.push(r); }
  console.log("  importancia:", importance.map(g => `${g.k} ${Math.round(g.share * 100)}%`).join(", "));
  pick.forEach(r => console.log(`  regla: ${r.if.map(c => c.join(" ")).join(" y ")} → tormenta ${Math.round(r.stormRate * 100)}% (${r.days} días; prueba ${r.testRate === null ? "-" : Math.round(r.testRate * 100) + "%"})`));
  return { errors: { byMonth, scope: "prueba" }, importance, profile, rules: pick, baseRate: +base.toFixed(3) };
}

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
    const f = dayFeats(hs, st.lat, start, ALLV()); if (f) out.push({ t: start, y: d.th ? 1 : 0, core: st.core !== false, ...f });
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
function season(t) { const m = new Date(t).getUTCMonth(); return m >= 9 || m <= 2 ? "calido" : "frio"; } // oct–mar: temporada de tormentas
function cats(ps, ys, thr) { const T = i => Array.isArray(thr) ? thr[i] : thr; let a = 0, b = 0, c = 0; ps.forEach((p, i) => { const thr = T(i); if (p >= thr && ys[i]) a++; else if (p >= thr) b++; else if (ys[i]) c++; }); return { pod: a / (a + c || 1), far: b / (a + b || 1), csi: a / (a + b + c || 1), hits: a, falseAlarms: b, misses: c }; }
// Gradient boosting (árboles de profundidad 2, pérdida logística, paso de Newton).
// Usa histogramas: cada variable se discretiza una vez en ≤ bins cortes (cuantiles), y cada división se busca
// en una sola pasada. Así entrena con cientos de miles de días (la memoria histórica) en segundos.
function gbm(X, y, { M = 200, lr = 0.08, minLeaf = 40, bins = 24 } = {}) {
  const n = X.length, k = X[0].length;
  const base = y.reduce((a, b) => a + b, 0) / n, f0 = Math.log((base + 1e-6) / (1 - base + 1e-6));
  const cuts = [], B = [];
  for (let j = 0; j < k; j++) {
    const v = X.map(x => x[j]).sort((a, b) => a - b), t = new Set();
    for (let q = 1; q < bins; q++) t.add(v[Math.floor(q / bins * (n - 1))]);
    const ts = [...t].sort((a, b) => a - b); cuts.push(ts);
    const bj = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const x = X[i][j]; let lo = 0, hi = ts.length; while (lo < hi) { const md = (lo + hi) >> 1; if (x <= ts[md]) hi = md; else lo = md + 1; } bj[i] = lo; } // bin = primer corte ≥ x
    B.push(bj);
  }
  const F = new Float64Array(n).fill(f0), trees = [], g = new Float64Array(n), h = new Float64Array(n);
  const leaf = idx => { let G = 0, H = 0; for (const i of idx) { G += g[i]; H += h[i]; } return G / (H + 1); };
  function split(idx) {
    let best = null, Gt = 0, Ht = 0; for (const i of idx) { Gt += g[i]; Ht += h[i]; }
    const base = Gt * Gt / (Ht + 1);
    for (let j = 0; j < k; j++) {
      const nb = cuts[j].length + 1, hg = new Float64Array(nb), hh = new Float64Array(nb), hc = new Int32Array(nb), bj = B[j];
      for (const i of idx) { const b = bj[i]; hg[b] += g[i]; hh[b] += h[i]; hc[b]++; }
      let GL = 0, HL = 0, nL = 0;
      for (let c = 0; c < cuts[j].length; c++) { // izquierda: x ≤ cuts[j][c]  ⇔  bin ≤ c
        GL += hg[c]; HL += hh[c]; nL += hc[c];
        const nR = idx.length - nL; if (nL < minLeaf || nR < minLeaf) continue;
        const gain = GL * GL / (HL + 1) + (Gt - GL) ** 2 / (Ht - HL + 1) - base;
        if (!best || gain > best.gain) best = { f: j, c, t: cuts[j][c], gain };
      }
    }
    return best;
  }
  const part = (idx, sp) => { const a = [], b = []; const bj = B[sp.f]; for (const i of idx) (bj[i] <= sp.c ? a : b).push(i); return [a, b]; };
  const all = [...Array(n).keys()];
  for (let m = 0; m < M; m++) {
    for (let i = 0; i < n; i++) { const p = 1 / (1 + Math.exp(-F[i])); g[i] = y[i] - p; h[i] = p * (1 - p); }
    const s0 = split(all); if (!s0) break;
    const [L, R] = part(all, s0);
    const mk = idx => { const sp = split(idx); if (!sp || sp.gain <= 0) return +leaf(idx).toFixed(4); const [a, b] = part(idx, sp); return { f: sp.f, t: +sp.t.toFixed(4), l: +leaf(a).toFixed(4), r: +leaf(b).toFixed(4) }; };
    const tr = { f: s0.f, t: +s0.t.toFixed(4), l: mk(L), r: mk(R) };
    trees.push(tr);
    for (let i = 0; i < n; i++) { let nd = tr; while (typeof nd === "object") nd = X[i][nd.f] <= nd.t ? nd.l : nd.r; F[i] += lr * nd; }
  }
  return { type: "gbm", f0: +f0.toFixed(4), lr, trees };
}
function stormFit(S, Hr = [], nM = 0) {
  S.sort((a, b) => a.t - b.t); if (S.length < 1500 || S.filter(s => s.y).length < 100) return null;
  const cut = S[Math.floor(S.length * 0.8)].t, tr = S.filter(s => s.t < cut), te = S.filter(s => s.t >= cut);
  // Elección del método SIN mirar la prueba: dentro del entrenamiento, el último 20 % sirve de validación.
  const vcut = tr[Math.floor(tr.length * 0.8)].t, fit = tr.filter(s => s.t < vcut), val = tr.filter(s => s.t >= vcut);
  const br = (m, D) => D.reduce((a, s) => a + (predict(m, s.x) - s.y) ** 2, 0) / D.length;
  const mkLog = D => ({ type: "logit", w: logit(D.map(s => s.x), D.map(s => s.y)) });
  const cands = { logit: mkLog, gbm: D => gbm(D.map(s => s.x), D.map(s => s.y)) };
  // Con y sin la memoria histórica (ERA5): se queda con lo que mejor anda en validación, que son solo pronósticos reales.
  const valScore = {};
  // La historia viene de pronósticos del mismo día (más precisos que los de D1/D2), así que se prueba con menos peso:
  // se usa solo una parte, repartida en el tiempo (25 %, 50 % o toda). Gana la que mejor anda en validación.
  const HF = [0.25, 0.5, 1], Hpart = fr => fr >= 1 ? Hr : Hr.filter((_, i) => i % Math.round(1 / fr) === 0);
  for (const [k, f] of Object.entries(cands)) { valScore[k] = br(f(fit), val); if (Hr.length) for (const fr of HF) valScore[`${k}+hist${fr * 100}`] = br(f(Hpart(fr).concat(fit)), val); }
  // Sin las pistas de otros modelos (GFS…): sus columnas se ponen en 0 al entrenar, así el modelo las ignora. Se compara en validación.
  const Z = A => A.map(s => ({ ...s, x: s.x.map((v, j) => j >= s.x.length - nM ? 0 : v) }));
  if (nM) for (const [k, f] of Object.entries(cands)) valScore[k + "-modelos"] = br(f(Z(fit)), val);
  const pick = Object.entries(valScore).sort((a, b) => a[1] - b[1])[0][0], noM = pick.endsWith("-modelos"), method = pick.replace(/\+hist\d+$|-modelos$/, ""), hFr = /\+hist(\d+)$/.test(pick) ? +pick.match(/(\d+)$/)[1] / 100 : 0, withH = hFr > 0;
  const D = A => noM ? Z(A) : withH ? Hpart(hFr).concat(A) : A;
  console.log("  validación (Brier):", JSON.stringify(Object.fromEntries(Object.entries(valScore).map(([k, v]) => [k, +v.toFixed(4)]))), "→", pick);
  // umbral de aviso: máximo CSI en validación (con el modelo entrenado sin validación)
  const mFit = cands[method](D(fit)), pVal = val.map(s => predict(mFit, s.x)), yVal = val.map(s => s.y);
  const bestThr = idx => { let b = [0.5, -1]; for (let th = 0.1; th <= 0.8; th += 0.02) { const c = cats(idx.map(i => pVal[i]), idx.map(i => yVal[i]), th); if (c.csi > b[1]) b = [+th.toFixed(2), c.csi]; } return b; };
  const best = bestThr(val.map((_, i) => i));
  // Análisis de errores → umbral por temporada (cálida/fría), elegido en validación; se adopta solo si mejora el CSI.
  const thrS = {}; for (const z of ["calido", "frio"]) { const idx = val.map((s, i) => season(s.t) === z ? i : -1).filter(i => i >= 0); thrS[z] = idx.filter(i => yVal[i]).length >= 20 ? bestThr(idx)[0] : best[0]; }
  const csiS = cats(pVal, yVal, val.map(s => thrS[season(s.t)])).csi, useS = csiS > best[1] + 0.005;
  const thrOf = s => useS ? thrS[season(s.t)] : best[0];
  console.log(`  umbral: único ${best[0]} (CSI val ${best[1].toFixed(3)}) · por temporada ${JSON.stringify(thrS)} (CSI val ${csiS.toFixed(3)}) → ${useS ? "por temporada" : "único"}`);
  const model = cands[method](D(tr)), yTe = te.map(s => s.y);
  const wProxy = logit(tr.map(s => [s.proxy / 10]), tr.map(s => s.y));
  const mon = Array.from({ length: 12 }, () => [0, 0]); tr.forEach(s => { const m = new Date(s.t).getUTCMonth(); mon[m][0] += s.y; mon[m][1]++; });
  const clim = s => { const [a, n] = mon[new Date(s.t).getUTCMonth()]; return (a + 1) / (n + 2); };
  const score = D => {
    const y = D.map(s => s.y), pIA = D.map(s => predict(model, s.x)), pPx = D.map(s => plog(wProxy, [s.proxy / 10])), pCl = D.map(clim);
    const brier = ps => ps.reduce((a, p, i) => a + (p - y[i]) ** 2, 0) / ps.length;
    const bIA = brier(pIA), bCl = brier(pCl), bPx = brier(pPx);
    return { n: D.length, storms: y.filter(Boolean).length, brierIA: +bIA.toFixed(4), brierClim: +bCl.toFixed(4), brierProxy: +bPx.toFixed(4), bssVsClim: +(1 - bIA / bCl).toFixed(3),
      aucIA: +(auc(pIA, y) || 0).toFixed(3), aucProxy: +(auc(pPx, y) || 0).toFixed(3), ...Object.fromEntries(Object.entries(cats(pIA, y, D.map(thrOf))).map(([k, v]) => [k, +(+v).toFixed(3)])) };
  };
  const tAll = score(te), tPY = te.filter(s => s.core).length > 100 ? score(te.filter(s => s.core)) : null;
  const final = cands[method](D(S));
  const why = insights(model, D(tr), tPY ? te.filter(s => s.core) : te, D(S), thrOf);
  return {
    ...final, method, history: withH ? { days: Hpart(hFr).length, weight: hFr, storms: Hpart(hFr).filter(s => s.y).length, from: iso(Math.min(...Hr.map(s => s.t))), to: iso(Math.max(...Hr.map(s => s.t))), source: "Open-Meteo histórico (ERA5/IFS o pronóstico día 0) + tormentas NOAA" } : null,
    thrSeason: useS ? thrS : null, ...why,
    valBrier: Object.fromEntries(Object.entries(valScore).map(([k, v]) => [k, +v.toFixed(4)])), threshold: best[0], nDays: S.length, nDaysPY: S.filter(s => s.core).length, stormRate: +(S.filter(s => s.y).length / S.length).toFixed(3),
    test: { from: iso(cut), to: iso(te[te.length - 1].t), ...(tPY || tAll) }, testScope: tPY ? "solo estaciones de Paraguay" : "todas las estaciones", testAll: tAll,
    noModels: noM || undefined,
    use: (tPY || tAll).brierIA < (tPY || tAll).brierClim && (tPY || tAll).brierIA <= (tPY || tAll).brierProxy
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
  for (let t = Date.parse(START); t < Date.parse(END); t += 3600e3) for (const L of [1, 2]) storm[L].set(t, { cape: 3000 * Math.max(0, stormMock(t) + 0.15 * Math.sin(t / 1.3e6 * L)), precipitation: stormMock(t) > 0.5 ? 2 : 0,
    wind_speed_850hPa: 20, wind_direction_850hPa: 0, wind_speed_500hPa: 40 + 30 * stormMock(t), wind_direction_500hPa: 270, relative_humidity_700hPa: 50 + 40 * stormMock(t),
    "cape@gfs_seamless": 2500 * stormMock(t), "precipitation@gfs_seamless": stormMock(t) > 0.6 ? 3 : 0 });
  STORM_VARS = ["cape", "precipitation", ...SHEAR, "relative_humidity_700hPa"]; STORM_MVARS = ["cape@gfs_seamless", "precipitation@gfs_seamless"];
  return { f, p, storm };
}

function stormMock(t) { const d = Math.floor((t - 3 * 3600e3) / DAY); return (Math.sin(d * 1.7) + 1) / 2; }
