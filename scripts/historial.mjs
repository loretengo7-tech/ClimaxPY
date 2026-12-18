// CLIMA PY · historial y registro público de aciertos (corre cada hora en GitHub Actions, rama "hist").
//
// 1. Archiva cada medición nueva de las estaciones automáticas de la DMH (emas/AAAA-MM.jsonl), para que la IA
//    aprenda zona por zona en el futuro (la DMH no publica historial descargable).
// 2. Registra qué aeropuertos de Paraguay reportaron tormenta (METAR con TS/VCTS) cada día (metar-dias.json).
// 3. Una vez por día (después de las 18 h de Paraguay) guarda la probabilidad de tormenta de la IA para mañana
//    y pasado, en cada aeropuerto con METAR (pronosticos.json). Lo guardado NO se modifica después.
// 4. Compara los pronósticos pasados con lo que realmente reportaron los aeropuertos (verificacion.json):
//    aciertos, falsas alarmas, tormentas no avisadas y puntaje de Brier. Es el "registro de aciertos" público.
//
// Uso: node scripts/historial.mjs <carpeta-rama-hist>
import fs from "node:fs";
import path from "node:path";
import { fetchEmas } from "./emas.mjs";
import { dayFeats, predict, allVars, addModelVars, fillModels } from "../js/stormfeats.js";

const DIR = process.argv[2] || "hist";
const UA = { "User-Agent": "CLIMA-PY-historial/1.0 (GitHub Actions)" };
const DAY = 86400e3, LOC = 3 * 3600e3;
const MODEL = "https://raw.githubusercontent.com/loretengo7-tech/ClimaxPY/ia/storm-model.json";
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")); } catch { return d; } };
const wr = (f, v) => { fs.mkdirSync(path.dirname(path.join(DIR, f)), { recursive: true }); fs.writeFileSync(path.join(DIR, f), JSON.stringify(v)); };
const dayKey = t => new Date(t - LOC).toISOString().slice(0, 10); // fecha en hora de Paraguay
async function get(url) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(40000) });
  if (!r.ok) throw new Error("HTTP " + r.status + " " + url.slice(0, 80));
  return r.json();
}
const now = Date.now();

// 1. Estaciones DMH
try {
  const list = await fetchEmas(3);
  const f = `emas/${new Date(now - LOC).toISOString().slice(0, 7)}.jsonl`, file = path.join(DIR, f);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const seen = new Set(fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(l => { try { const o = JSON.parse(l); return o.id + "|" + o.t; } catch { return ""; } }) : []);
  let n = 0;
  for (const e of list) {
    const k = (e.id || e.name) + "|" + e.t; if (seen.has(k)) continue;
    fs.appendFileSync(file, JSON.stringify({ id: e.id || e.name, name: e.name, lat: e.lat, lon: e.lon, t: e.t, temp: e.temp, rain: e.rain, wind: e.wind, rh: e.rh }) + "\n"); n++;
  }
  console.log("DMH: nuevas mediciones archivadas", n);
} catch (e) { console.log("DMH falló:", e.message); }

// 2. Tormentas en METAR
const md = rd("metar-dias.json", {}); // {día: {ICAO: {n, ts, lat, lon, name}}}
let airports = rd("aeropuertos.json", {});
try {
  const ms = await get("https://aviationweather.gov/api/data/metar?bbox=-28.5,-63,-19,-53.5&format=json&hours=2");
  for (const m of ms) {
    if (!m.icaoId || !/^SG/.test(m.icaoId)) continue; // solo aeropuertos de Paraguay
    const t = (m.obsTime || 0) * 1000; if (!t) continue;
    const k = dayKey(t), d = (md[k] ||= {}), a = (d[m.icaoId] ||= { n: 0, ts: 0, seen: [] });
    if (a.seen.includes(t)) continue;
    a.seen.push(t); a.n++;
    if (/\b(?:[+-]|VC)?TS[A-Z]*\b/.test(m.wxString || "") || /\bTS\b|\bVCTS\b/.test((m.rawOb || "").split(" RMK")[0].split(" ").slice(2).join(" "))) a.ts = 1;
    airports[m.icaoId] = { lat: m.lat, lon: m.lon, name: m.name || m.icaoId };
  }
  for (const k of Object.keys(md)) if (now - Date.parse(k) > 400 * DAY) delete md[k];
  wr("metar-dias.json", md); wr("aeropuertos.json", airports);
  console.log("METAR: aeropuertos PY", Object.keys(airports).length);
} catch (e) { console.log("METAR falló:", e.message); }

// 3. Pronóstico diario (una vez por día, después de las 18 h de Paraguay)
const pr = rd("pronosticos.json", {}); // {díaObjetivo: {ICAO: {p1, p2, thr1, thr2}}}
const hourPY = new Date(now - LOC).getUTCHours(), today = dayKey(now);
const made = rd("hechos.json", {});
if (hourPY >= 18 && !made[today] && Object.keys(airports).length) {
  try {
    const model = await get(MODEL + "?t=" + now);
    const ids = Object.keys(airports), A = ids.map(i => airports[i]);
    const vars = model.vars || ["cape", "precipitation"];
    const j = await get(`https://api.open-meteo.com/v1/forecast?latitude=${A.map(a => a.lat).join(",")}&longitude=${A.map(a => a.lon).join(",")}&hourly=${vars.join(",")}&forecast_days=4&timezone=GMT`);
    const arr = Array.isArray(j) ? j : [j];
    const todayStart = Date.parse(today) + LOC;
    const maps = arr.map(loc => { const h = loc.hourly; return new Map(h.time.map((s, k) => [Date.parse(s + ":00Z"), Object.fromEntries(vars.map(v => [v, h[v][k]]))])); });
    await addModelVars(get, `https://api.open-meteo.com/v1/forecast?latitude=${A.map(a => a.lat).join(",")}&longitude=${A.map(a => a.lon).join(",")}&forecast_days=4&timezone=GMT`, model, maps);
    arr.forEach((loc, i) => {
      const byT = maps[i];
      for (const L of [1, 2]) {
        const m = model.leads[L]; if (!m) continue;
        const start = todayStart + L * DAY, hs = [];
        for (let k = 0; k < 24; k++) hs.push(byT.get(start + k * 3600e3));
        const f = dayFeats(fillModels(hs, model, m), A[i].lat, start, allVars(model)); if (!f) continue;
        const tgt = dayKey(start + 12 * 3600e3), e = ((pr[tgt] ||= {})[ids[i]] ||= {});
        if (e["p" + L] === undefined) { e["p" + L] = +predict(m, f.x).toFixed(3); e["thr" + L] = m.thrSeason ? (m.thrSeason[[9, 10, 11, 0, 1, 2].includes(new Date(start).getUTCMonth()) ? "calido" : "frio"] ?? m.threshold) : m.threshold; e["use" + L] = !!m.use; }
      }
    });
    made[today] = new Date().toISOString();
    for (const k of Object.keys(pr)) if (now - Date.parse(k) > 400 * DAY) delete pr[k];
    for (const k of Object.keys(made)) if (now - Date.parse(k) > 30 * DAY) delete made[k];
    wr("pronosticos.json", pr); wr("hechos.json", made);
    console.log("Pronóstico de tormenta guardado para", Object.keys(airports).length, "aeropuertos");
  } catch (e) { console.log("Pronóstico falló:", e.message); }
}

// 4. Verificación (solo días ya terminados, con al menos 6 reportes del aeropuerto)
const ver = { updated: new Date().toISOString(), method: "Pronóstico de tormenta guardado 1 y 2 días antes vs. METAR del aeropuerto (TS/VCTS en el día, hora de Paraguay). Días con menos de 6 reportes no cuentan.", leads: {} };
for (const L of [1, 2]) {
  let hits = 0, fa = 0, miss = 0, cn = 0, bs = 0, n = 0, first = null;
  for (const [d, byIcao] of Object.entries(pr)) {
    if (d >= today) continue;
    for (const [icao, e] of Object.entries(byIcao)) {
      const p = e["p" + L], o = md[d] && md[d][icao]; if (p === undefined || !o || o.n < 6) continue;
      const y = o.ts ? 1 : 0, warn = p >= e["thr" + L];
      n++; bs += (p - y) ** 2; first = first && first < d ? first : d;
      if (warn && y) hits++; else if (warn) fa++; else if (y) miss++; else cn++;
    }
  }
  ver.leads[L] = { from: first, days: n, storms: hits + miss, hits, falseAlarms: fa, misses: miss, correctNo: cn, brier: n ? +(bs / n).toFixed(4) : null, pod: hits + miss ? +(hits / (hits + miss)).toFixed(3) : null, far: hits + fa ? +(fa / (hits + fa)).toFixed(3) : null };
}
wr("verificacion.json", ver);
console.log("Verificación:", JSON.stringify(ver.leads));
