// CLIMA PY · calibración automática (corre cada hora en GitHub Actions, sin servidor propio).
//
// 1. Lee las observaciones METAR reales de Paraguay y alrededores (NOAA Aviation Weather Center).
// 2. Compara cada observación con lo que cada modelo había pronosticado para esa hora (guardado en
//    corridas anteriores, a +6, +12 y +24 h de anticipación).
// 3. Guarda los nuevos pronósticos de los 6 modelos para cada estación (Open-Meteo, 1 sola consulta).
// 4. Con los últimos 45 días calcula, por modelo y por estación, el error medio (MAE) y el sesgo.
// El resultado (calibration.json) lo lee la app para CLIMA PY+. No se inventa ningún dato:
// si una fuente falla, esa hora simplemente no suma comparaciones.
//
// Uso: node scripts/calibrate.mjs <carpeta-de-datos>
// Pruebas: OM_MOCK=1 usa pronósticos sintéticos; NOW=<unix> simula otra hora.
import fs from "node:fs";
import path from "node:path";
import { fetchEmas } from "./emas.mjs";

const DIR = process.argv[2] || "data";
const NOW = +process.env.NOW || Math.floor(Date.now() / 1000);
const KEEP_DAYS = 45;
const LEADS = [6, 12, 24];
const MODELS = { ecmwf: "ecmwf_ifs025", gfs: "gfs_seamless", icon: "icon_seamless", aifs: "ecmwf_aifs025_single", gem: "gem_seamless" };
const UA = { "User-Agent": "CLIMA-PY-calibration/1.0 (GitHub Actions)" };

const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")); } catch { return d; } };
const wr = (f, v) => fs.writeFileSync(path.join(DIR, f), JSON.stringify(v));
const num = v => typeof v === "number" && isFinite(v);
const r1 = v => Math.round(v * 10) / 10;

// GraphCast publica cada 6 h: interpolación lineal entre valores reales, solo en huecos de hasta 6 h.
function fill(a) {
  const o = a.slice(); let last = -1;
  for (let j = 0; j < o.length; j++) { if (!num(o[j])) continue; if (last >= 0 && j - last > 1 && j - last <= 6) for (let k = last + 1; k < j; k++) o[k] = o[last] + (o[j] - o[last]) * (k - last) / (j - last); last = j; }
  return o;
}

async function get(url, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
      if (r.ok) return await r.json();
      last = new Error(url.split("?")[0] + " → HTTP " + r.status + " " + (await r.text()).slice(0, 120));
      if (r.status < 500 && r.status !== 429) break;
    } catch (e) { last = e; }
    await new Promise(r => setTimeout(r, 4000 * (i + 1)));
  }
  throw last;
}

async function main() {
  fs.mkdirSync(DIR, { recursive: true });
  const log = [];

  // 1) Observaciones
  const metar = await get("https://aviationweather.gov/api/data/metar?" + new URLSearchParams({ bbox: "-28.5,-63,-19,-53.5", format: "json", hours: "3" }));
  const obs = {};
  for (const m of Array.isArray(metar) ? metar : []) {
    if (!num(m.temp) || !num(m.lat) || !m.icaoId) continue;
    const t = Math.floor(Date.parse(m.reportTime) / 1000);
    if (!obs[m.icaoId] || t > obs[m.icaoId].t) obs[m.icaoId] = { id: m.icaoId, lat: m.lat, lon: m.lon, elev: m.elev, t, temp: m.temp, name: m.name };
  }
  // Red de estaciones automáticas de la DMH (EMAs): muchas más estaciones dentro de Paraguay.
  try {
    for (const e of await fetchEmas(3, NOW * 1000)) if (num(e.temp)) obs[e.id] = { id: e.id, lat: e.lat, lon: e.lon, elev: e.elev, t: e.t, temp: e.temp, name: e.name, src: "dmh" };
  } catch (err) { log.push("EMAs DMH no respondieron: " + err.message); }
  const stations = Object.values(obs).filter(o => NOW - o.t < 3 * 3600);
  log.push(`de ellas, estaciones automáticas DMH: ${stations.filter(s => s.src === "dmh").length}`);
  log.push(`estaciones con observación reciente: ${stations.length}`);

  // 2) Comparar pronósticos pendientes con observaciones
  let pending = rd("pending.json", []);
  let pairs = rd("pairs.json", []);
  const still = [];
  let matched = 0;
  for (const p of pending) {
    const o = obs[p.st];
    if (o && Math.abs(o.t - p.v) <= 35 * 60) { pairs.push([p.st, p.v, p.l, o.temp, p.m]); matched++; }
    else if (NOW - p.v < 2 * 3600) still.push(p);
  }
  pending = still;
  log.push(`comparaciones nuevas: ${matched}`);

  // 3) Nuevos pronósticos (una consulta multi-punto y multi-modelo)
  if (stations.length) {
    const hourNow = Math.floor(NOW / 3600) * 3600;
    let fc = null;
    if (process.env.OM_MOCK) {
      fc = stations.map(s => ({ hourly: Object.assign({ time: Array.from({ length: 26 }, (_, i) => hourNow + i * 3600) },
        ...Object.keys(MODELS).map((id, k) => ({ ["temperature_2m_" + MODELS[id]]: Array.from({ length: 26 }, () => r1(s.temp + (k - 2) * 0.6)) }))) }));
    } else {
      try {
        const d = await get("https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
          latitude: stations.map(s => s.lat.toFixed(3)).join(","), longitude: stations.map(s => s.lon.toFixed(3)).join(","),
          elevation: stations.map(s => (num(s.elev) ? s.elev : "nan")).join(","),
          hourly: "temperature_2m", models: Object.values(MODELS).join(","), forecast_hours: "31", past_hours: "6", timeformat: "unixtime"
        }));
        fc = Array.isArray(d) ? d : [d];
      } catch (e) { log.push("Open-Meteo no respondió: " + e.message); }
    }
    if (fc && fc[0] && fc[0].hourly) {
      const empty = Object.entries(MODELS).filter(([, api]) => !(fc[0].hourly["temperature_2m_" + api] || []).some(num)).map(([id]) => id);
      if (empty.length) log.push("modelos sin datos en esta corrida: " + empty.join(", ") + " · claves recibidas: " + Object.keys(fc[0].hourly).join(","));
    }
    if (fc) {
      stations.forEach((s, i) => {
        const h = fc[i] && fc[i].hourly; if (!h) return;
        for (const L of LEADS) {
          const v = hourNow + L * 3600, j = h.time.indexOf(v);
          if (j < 0) continue;
          const m = {};
          for (const [id, api] of Object.entries(MODELS)) { const x = fill(h["temperature_2m_" + api] || [])[j]; if (num(x)) m[id] = r1(x); }
          const ex = pending.find(p => p.st === s.id && p.v === v && p.l === L);
          if (ex) { for (const [id, x] of Object.entries(m)) if (!(id in ex.m)) ex.m[id] = x; }
          else if (Object.keys(m).length) pending.push({ st: s.id, v, l: L, m });
        }
      });
    }
  }

  // 4) Calibración (ventana móvil)
  pairs = pairs.filter(p => NOW - p[1] < KEEP_DAYS * 86400);
  const agg = () => ({ n: 0, se: 0, ae: 0 });
  const models = {}, st = {}, lead = {}, hod = {};
  // Franja horaria local de Paraguay (UTC−3): 0 madrugada · 1 mañana · 2 tarde · 3 noche.
  const band = v => Math.floor((((v / 3600 - 3) % 24) + 24) % 24 / 6);
  for (const [sid, v, L, o, m0] of pairs) {
    // "promedio" = media simple de los modelos disponibles: la referencia que CLIMA PY+ tiene que superar.
    const vals = Object.values(m0).filter(num);
    const m = vals.length >= 3 ? { ...m0, promedio: vals.reduce((x, y) => x + y, 0) / vals.length } : m0;
    for (const [id, v] of Object.entries(m)) {
      const e = v - o;
      for (const a of [models[id] ||= agg(), ((st[sid] ||= {})[id] ||= agg()), ((lead[id] ||= {})[L] ||= agg()), (((hod[sid] ||= {})[id] ||= {})[band(v)] ||= agg())]) { a.n++; a.se += e; a.ae += Math.abs(e); if (Math.abs(e) <= 2) a.ok2 = (a.ok2 || 0) + 1; }
    }
  }
  const fin = a => ({ n: a.n, bias: r1(a.se / a.n), mae: Math.round(a.ae / a.n * 100) / 100, hit2: Math.round(100 * (a.ok2 || 0) / a.n) });
  const out = {
    updated: new Date(NOW * 1000).toISOString(), days: KEEP_DAYS, pairs: pairs.length,
    method: "Error = pronóstico del modelo − temperatura observada (aeropuertos METAR y estaciones automáticas de la DMH), a +6/+12/+24 h, también por franja horaria. Ventana móvil de " + KEEP_DAYS + " días.",
    models: Object.fromEntries(Object.entries(models).map(([id, a]) => [id, { ...fin(a), lead: Object.fromEntries(Object.entries(lead[id]).map(([L, b]) => [L, fin(b)])) }])),
    // Por estación y modelo: error total y sesgo por franja horaria ("hb"), para corregir cada hora del día.
    stations: Object.fromEntries(Object.entries(st).map(([sid, ms]) => [sid, Object.fromEntries(Object.entries(ms).map(([id, a]) => [id, { ...fin(a), hb: Object.fromEntries(Object.entries(hod[sid][id]).map(([b, x]) => [b, { n: x.n, bias: r1(x.se / x.n) }])) }]))])),
    // Ubicación de cada estación (la app elige la más cercana)
    where: Object.fromEntries(Object.values(obs).map(o => [o.id, [Math.round(o.lat * 1e3) / 1e3, Math.round(o.lon * 1e3) / 1e3, o.src === "dmh" ? "DMH" : "METAR", String(o.name || o.id).slice(0, 40)]])),
  };
  wr("pending.json", pending);
  wr("pairs.json", pairs);
  wr("calibration.json", out);
  // Récords del día (fecha de Paraguay, UTC−3): máxima y mínima entre las lecturas horarias de las estaciones DMH.
  // Solo vemos una lectura por hora, así que el pico real puede ser algo mayor/menor: se publica como "según lecturas horarias".
  const day = new Date((NOW - 3 * 3600) * 1000).toISOString().slice(0, 10);
  let today = rd("today.json", {});
  if (today.day !== day) today = { day, max: null, min: null, n: 0 };
  // Control de calidad: una estación que difiere más de 7 °C de la mediana de sus 4 vecinas más cercanas
  // (sensor averiado, dato de prueba) no cuenta para los récords. Ej. real: 2,0 °C en diciembre con vecinas a ~22 °C.
  const dmh = Object.values(obs).filter(o => o.src === "dmh" && num(o.temp));
  const near = (a, b) => Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180));
  const sane = o => {
    const v = dmh.filter(x => x !== o).sort((a, b) => near(o, a) - near(o, b)).slice(0, 4).map(x => x.temp).sort((a, b) => a - b);
    return v.length < 3 || Math.abs(o.temp - (v[1] + v[2]) / 2) <= 7;
  };
  const ok = dmh.filter(sane);
  // Un récord guardado antes de este control que quede >10 °C fuera de lo que miden ahora las estaciones válidas, se descarta.
  if (ok.length) {
    const lo = Math.min(...ok.map(o => o.temp)), hi = Math.max(...ok.map(o => o.temp));
    if (today.min && today.min.temp < lo - 10) today.min = null;
    if (today.max && today.max.temp > hi + 10) today.max = null;
  }
  for (const o of ok) {
    if (new Date((o.t - 3 * 3600) * 1000).toISOString().slice(0, 10) !== day) continue;
    const rec = { temp: o.temp, name: String(o.name).slice(0, 40), id: o.id, t: o.t };
    if (!today.max || o.temp > today.max.temp) today.max = rec;
    if (!today.min || o.temp < today.min.temp) today.min = rec;
    today.n++;
  }
  today.excluded = dmh.filter(o => !ok.includes(o)).map(o => `${String(o.name).slice(0, 40)} (${o.temp} °C)`);
  today.updated = new Date(NOW * 1000).toISOString();
  today.note = "Máxima y mínima entre las lecturas horarias de las estaciones automáticas DMH . Se excluyen lecturas que difieren más de 7 °C de las estaciones vecinas (posible falla del sensor).";
  wr("today.json", today);
  log.push(`pendientes: ${pending.length} · comparaciones totales: ${pairs.length}`);
  if (Object.keys(out.models).length) log.push("MAE por modelo: " + Object.entries(out.models).sort((a, b) => a[1].mae - b[1].mae).map(([id, a]) => `${id} ${a.mae}° (sesgo ${a.bias > 0 ? "+" : ""}${a.bias}°)`).join(" · "));
  console.log(log.join("\n"));
}
main().catch(e => { console.error(e); process.exit(1); });
