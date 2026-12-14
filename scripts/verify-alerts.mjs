// VERIFICACIÓN DE ALERTAS AUTOMÁTICAS — corre cada hora en GitHub Actions.
// 1) Calcula, con las mismas reglas de la app (js/rules.js), las alertas de tormenta y lluvia
//    para los aeropuertos de Paraguay que reportan METAR, y las anota la primera vez que aparecen.
// 2) Anota lo que los aeropuertos OBSERVARON cada hora (tormenta "TS", lluvia "RA/SH/DZ").
// 3) Cuando termina la ventana de una alerta, la marca como ACIERTO (se observó el fenómeno ±1 h)
//    o FALSA ALARMA. Las tormentas observadas sin alerta previa cuentan como NO AVISADAS.
// Limitación honesta: un aeropuerto observa solo su entorno (~10 km); una tormenta puede pasar
// cerca de la ciudad sin que el aeropuerto la registre. Es una medida aproximada, no perfecta.
import fs from "node:fs";
import path from "node:path";
import { evaluate, HOURLY_VARS } from "../js/rules.js";
import { fetchEmas } from "./emas.mjs";
import { lightningNear } from "./glm.mjs";

const DIR = process.argv[2] || "datos";
const DAYS = 30, H = 3600e3;
const STATIONS = [ // aeropuertos paraguayos con METAR (aviationweather.gov)
  ["SGAS", "Asunción", -25.24, -57.52], ["SGES", "Ciudad del Este", -25.45, -54.84],
  ["SGEN", "Encarnación", -27.23, -55.84], ["SGPI", "Pilar", -26.86, -58.32],
  ["SGCO", "Concepción", -23.44, -57.43], ["SGME", "Mariscal Estigarribia", -22.04, -60.63],
  ["SGPJ", "Pedro Juan Caballero", -22.64, -55.83]
];
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")); } catch { return d; } };
const wr = (f, v) => fs.writeFileSync(path.join(DIR, f), JSON.stringify(v));

async function get(url, tries = 3) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(25000) }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
    catch (e) { if (i >= tries - 1) throw e; await new Promise(r => setTimeout(r, 3000 * (i + 1))); }
  }
}

async function main() {
  const now = Date.now(), log = rd("alerts-log.json", { issued: {}, obs: {} });
  // --- observaciones
  try {
    const metar = await get("https://aviationweather.gov/api/data/metar?" + new URLSearchParams({ ids: STATIONS.map(s => s[0]).join(","), format: "json", hours: "3" }));
    for (const m of Array.isArray(metar) ? metar : []) {
      const wx = String(m.wxString || ""), t = Date.parse(m.reportTime || "");
      if (!m.icaoId || !t) continue;
      const hk = new Date(Math.floor(t / H) * H).toISOString().slice(0, 13);
      const o = (log.obs[m.icaoId] = log.obs[m.icaoId] || {});
      const prev = o[hk] || { ts: 0, ra: 0 };
      o[hk] = { ts: prev.ts || +/TS/.test(wx), ra: prev.ra || +/(RA|SH|DZ)/.test(wx) };
    }
  } catch (e) { console.log("METAR no respondió:", e.message); }
  const mark = (st, hk, f) => { const o = (log.obs[st] = log.obs[st] || {}); o[hk] = { ts: 0, ra: 0, ...(o[hk] || {}), [f]: 1 }; };
  const blank = (st, hk) => { const o = (log.obs[st] = log.obs[st] || {}); if (!o[hk]) o[hk] = { ts: 0, ra: 0 }; };
  // Rayos por satélite (GLM) a ≤ 20 km: cuentan como tormenta observada, aunque el aeropuerto no la reporte.
  try {
    const g = await lightningNear(STATIONS.map(s => ({ id: s[0], lat: s[2], lon: s[3] })), { now });
    if (g.frames >= 6) for (let m = 90; m >= 20; m -= 60) { const hk = new Date(now - m * 60e3).toISOString().slice(0, 13); STATIONS.forEach(s => blank(s[0], hk)); }
    for (const [st, hs] of Object.entries(g.hits)) for (const hk of Object.keys(hs)) mark(st, hk, "ts");
    console.log("GLM: cuadros", g.frames, "· estaciones con rayos", Object.keys(g.hits).length);
  } catch (e) { console.log("GLM no disponible:", e.message); }
  // Lluvia medida por estaciones automáticas de la DMH a ≤ 25 km de cada punto.
  try {
    const emas = await fetchEmas(1.5, now);
    for (const s of STATIONS) for (const e of emas) {
      const km = Math.hypot((e.lat - s[2]) * 111, (e.lon - s[3]) * 111 * Math.cos(s[2] * Math.PI / 180));
      if (km > 25 || e.rain == null) continue;
      const hk = new Date(e.t * 1000).toISOString().slice(0, 13);
      if (e.rain > 0) mark(s[0], hk, "ra"); else blank(s[0], hk);
    }
  } catch (e) { console.log("EMAs DMH no respondieron:", e.message); }
  // --- alertas emitidas
  try {
    const d = await get("https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
      latitude: STATIONS.map(s => s[2]).join(","), longitude: STATIONS.map(s => s[3]).join(","),
      hourly: HOURLY_VARS, forecast_days: "4", timezone: "auto", timeformat: "unixtime"
    }));
    (Array.isArray(d) ? d : [d]).forEach((loc, i) => {
      const st = STATIONS[i];
      for (const a of evaluate(loc, now / 1000, st[1])) {
        const type = a.id === "severe" || a.id === "storm" ? "storm" : a.id === "rain" ? "rain" : null;
        if (!type) continue;
        const key = `${st[0]}:${type}:${new Date(a.from).toISOString().slice(0, 13)}`;
        if (!log.issued[key]) log.issued[key] = { st: st[0], type, level: a.level, from: a.from, to: a.to, at: now, lead: Math.round((a.from - now) / H) };
      }
    });
  } catch (e) { console.log("Open-Meteo no respondió:", e.message); }
  // --- limpieza
  const cut = now - DAYS * 864e5;
  for (const k of Object.keys(log.issued)) if (log.issued[k].to < cut) delete log.issued[k];
  for (const o of Object.values(log.obs)) for (const hk of Object.keys(o)) if (Date.parse(hk + ":00Z") < cut) delete o[hk];
  // --- verificación
  const res = { storm: { hits: 0, false: 0, nodata: 0, missed: 0, observed: 0 }, rain: { hits: 0, false: 0, nodata: 0 } };
  const leads = { storm: [], rain: [] };
  const seenObs = (st, a, b, f) => {
    const o = log.obs[st] || {}; let n = 0, yes = 0;
    for (let t = Math.floor(a / H) * H; t <= b; t += H) { const v = o[new Date(t).toISOString().slice(0, 13)]; if (v) { n++; if (v[f]) yes++; } }
    return { n, yes };
  };
  for (const a of Object.values(log.issued)) {
    if (a.to + 2 * H > now) continue; // la ventana todavía no terminó
    const r = seenObs(a.st, a.from - H, a.to + H, a.type === "storm" ? "ts" : "ra");
    const hrs = (a.to - a.from) / H + 3;
    if (r.n < hrs / 2) { res[a.type].nodata++; continue; } // faltan observaciones: no se cuenta
    if (r.yes) { res[a.type].hits++; leads[a.type].push(a.lead); } else res[a.type].false++;
  }
  // tormentas observadas (por estación y día) con o sin alerta previa (emitida ≥ 1 h antes)
  for (const [st, o] of Object.entries(log.obs)) {
    const days = new Set(Object.entries(o).filter(([, v]) => v.ts).map(([hk]) => hk.slice(0, 10)));
    for (const day of days) {
      res.storm.observed++;
      const tsHours = Object.entries(o).filter(([hk, v]) => v.ts && hk.startsWith(day)).map(([hk]) => Date.parse(hk + ":00Z"));
      const warned = Object.values(log.issued).some(a => a.st === st && a.type === "storm" && tsHours.some(t => t >= a.from - 2 * H && t <= a.to + 2 * H && a.at <= t - H));
      if (!warned) res.storm.missed++;
    }
  }
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
  const med = arr => (arr.length ? arr.sort((x, y) => x - y)[Math.floor(arr.length / 2)] : null);
  const out = {
    updated: new Date(now).toISOString(), days: DAYS,
    method: "Alertas de tormenta y lluvia de CLIMA PY para 7 ciudades de Paraguay, comparadas (±1 h) con lo observado: tormenta = rayos del satélite GOES-19 a ≤ 20 km o tormenta en el METAR; lluvia = METAR o estaciones automáticas de la DMH a ≤ 25 km.",
    storm: { ...res.storm, hitRate: pct(res.storm.hits, res.storm.hits + res.storm.false), detected: pct(res.storm.observed - res.storm.missed, res.storm.observed), medianLeadH: med(leads.storm) },
    rain: { ...res.rain, hitRate: pct(res.rain.hits, res.rain.hits + res.rain.false), medianLeadH: med(leads.rain) },
    pending: Object.values(log.issued).filter(a => a.to + 2 * H > now).length
  };
  wr("alerts-log.json", log);
  wr("alerts-verify.json", out);
  console.log(JSON.stringify(out));
}
main().catch(e => { console.error(e); process.exit(0); });
