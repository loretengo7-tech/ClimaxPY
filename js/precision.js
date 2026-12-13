// CLIMA PY+ — Pronóstico propio: multimodelo corregido con observaciones reales.
//
// Cómo funciona (todo en el navegador, sin servidor propio):
//  1. Observaciones METAR reales de aeropuertos de Paraguay y países vecinos (NOAA Aviation Weather
//     Center, https://aviationweather.gov/data/api/). Se leen vía el proxy de Netlify /proxy/metar
//     porque esa API no permite CORS.
//  2. Se compara lo medido con lo que pronosticaban ECMWF, GFS e ICON para esa misma hora.
//  3. Cada modelo recibe un peso según su error actual (el que acierta más, pesa más).
//  4. Al promedio ponderado se le resta el sesgo observado, que se desvanece en ~6 h.
//  5. Verificación honesta: se guardan los pronósticos y, cuando llega la observación real,
//     se calcula el error de CLIMA PY+ y de cada modelo (en este dispositivo).
import { hourLabel } from "./weather.js";

const $ = id => document.getElementById(id);
const TZ = "America/Asuncion";
const LS_OBS = "climapy:metar";
const LS_VER = "climapy:verif";
const P = { place: null, models: null, obs: null, req: 0 };
const num = v => typeof v === "number" && isFinite(v);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function km(a, b, c, d) {
  const R = 6371, r = Math.PI / 180;
  const x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// ---------- Observaciones METAR ----------
async function loadObs() {
  try {
    const c = JSON.parse(localStorage.getItem(LS_OBS) || "null");
    if (c && Date.now() - c.at < 10 * 60e3) return c.data;
  } catch (_) {}
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    // Paraguay y alrededores (Brasil, Argentina, Bolivia): lat -28..-19, lon -63..-54
    const r = await fetch("/proxy/metar?" + new URLSearchParams({ bbox: "-28.5,-63,-19,-53.5", format: "json", hours: "3" }), { signal: ctrl.signal });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const d = await r.json();
    if (!Array.isArray(d)) throw new Error("Formato inesperado");
    const latest = {};
    d.forEach(m => {
      if (!num(m.temp) || !num(m.lat)) return;
      const t = Date.parse(m.reportTime);
      if (!latest[m.icaoId] || t > latest[m.icaoId].t) latest[m.icaoId] = { id: m.icaoId, name: m.name || m.icaoId, lat: m.lat, lon: m.lon, t, temp: m.temp, dewp: m.dewp, wspd: m.wspd, wgst: m.wgst, wdir: m.wdir, altim: m.altim, wx: m.wxString || "", raw: m.rawOb };
    });
    const data = Object.values(latest);
    try { localStorage.setItem(LS_OBS, JSON.stringify({ at: Date.now(), data })); } catch (_) {}
    return data;
  } finally { clearTimeout(t); }
}

function rh(t, td) {
  if (!num(t) || !num(td)) return null;
  const e = x => Math.exp((17.625 * x) / (243.04 + x));
  return Math.round(100 * e(td) / e(t));
}

const WX = { RA: "lluvia", SHRA: "chubascos", TSRA: "tormenta con lluvia", TS: "tormenta", DZ: "llovizna", BR: "neblina", FG: "niebla", HZ: "bruma", FU: "humo", VCTS: "tormenta en las cercanías", "-RA": "lluvia débil", "+RA": "lluvia fuerte", RERA: "lluvia reciente" };
const wxText = s => (s || "").split(" ").map(x => WX[x] || WX[x.replace(/^[-+]/, "")] || "").filter(Boolean).join(", ");

// ---------- Interpolación de una serie horaria ----------
function at(times, vals, tSec) {
  for (let i = 0; i < times.length - 1; i++) {
    if (times[i] <= tSec && times[i + 1] >= tSec) {
      const a = vals[i], b = vals[i + 1];
      if (!num(a) || !num(b)) return null;
      return a + ((b - a) * (tSec - times[i])) / (times[i + 1] - times[i]);
    }
  }
  return null;
}

// ---------- Núcleo: corrección ----------
export function blend(models, obs) {
  // models: {id: {times, temps}}, obs: {t(ms), temp}
  const ids = Object.keys(models).filter(k => models[k]);
  if (!ids.length) return null;
  const tObs = obs ? obs.t / 1000 : null;
  const info = ids.map(id => {
    const m = models[id];
    const v = tObs ? at(m.times, m.temps, tObs) : null;
    const err = num(v) && obs ? v - obs.temp : null;
    return { id, err, w: num(err) ? 1 / (err * err + 0.25) : 1 };
  });
  const W = info.reduce((s, x) => s + x.w, 0);
  info.forEach(x => (x.w /= W));
  const ref = models[ids[0]];
  const now = Date.now() / 1000;
  const out = [];
  for (let i = 0; i < ref.times.length; i++) {
    const t = ref.times[i];
    if (t < now - 3600 || t > now + 48 * 3600) continue;
    let s = 0, ws = 0;
    info.forEach(x => { const v = at(models[x.id].times, models[x.id].temps, t); if (num(v)) { s += v * x.w; ws += x.w; } });
    if (!ws) continue;
    out.push({ t, raw: s / ws });
  }
  let bias = 0;
  if (tObs) {
    let s = 0, ws = 0;
    info.forEach(x => { const v = at(models[x.id].times, models[x.id].temps, tObs); if (num(v)) { s += v * x.w; ws += x.w; } });
    if (ws) bias = s / ws - obs.temp;
  }
  out.forEach(p => { p.v = p.raw - (tObs ? bias * Math.exp(-Math.max(0, p.t - tObs) / (6 * 3600)) : 0); });
  return { series: out, info, bias };
}

// ---------- Verificación ----------
function storeForecast(stationId, series, models) {
  let v = [];
  try { v = JSON.parse(localStorage.getItem(LS_VER) || "[]"); } catch (_) {}
  const now = Date.now() / 1000;
  for (const lead of [3, 6, 12]) {
    const p = series.find(s => s.t >= now + lead * 3600 - 1800 && s.t <= now + lead * 3600 + 1800);
    if (!p) continue;
    const key = stationId + p.t;
    if (v.some(x => x.k === key)) continue;
    const mv = {};
    Object.keys(models).forEach(id => { if (models[id]) mv[id] = at(models[id].times, models[id].temps, p.t); });
    v.push({ k: key, st: stationId, t: p.t, lead, cp: p.v, m: mv });
  }
  v = v.filter(x => now - x.t < 14 * 86400).slice(-400);
  try { localStorage.setItem(LS_VER, JSON.stringify(v)); } catch (_) {}
}

function verify(obsList) {
  let v = [];
  try { v = JSON.parse(localStorage.getItem(LS_VER) || "[]"); } catch (_) {}
  let changed = false;
  v.forEach(x => {
    if (num(x.o)) return;
    const o = obsList.find(s => s.id === x.st && Math.abs(s.t / 1000 - x.t) < 35 * 60);
    if (o) { x.o = o.temp; changed = true; }
  });
  if (changed) try { localStorage.setItem(LS_VER, JSON.stringify(v)); } catch (_) {}
  const done = v.filter(x => num(x.o));
  if (!done.length) return null;
  const mae = f => { const e = done.map(f).filter(num); return e.length ? e.reduce((a, b) => a + Math.abs(b), 0) / e.length : null; };
  return {
    n: done.length,
    cp: mae(x => x.cp - x.o),
    ecmwf: mae(x => num(x.m.ecmwf) ? x.m.ecmwf - x.o : null),
    gfs: mae(x => num(x.m.gfs) ? x.m.gfs - x.o : null),
    icon: mae(x => num(x.m.icon) ? x.m.icon - x.o : null)
  };
}

// ---------- Render ----------
const NAMES = { ecmwf: "ECMWF", gfs: "GFS", icon: "ICON" };

async function run() {
  if (!P.place) return;
  const my = ++P.req;
  const st = $("ppState");
  st.dataset.kind = "loading"; st.textContent = "Leyendo observaciones…";
  let list = [];
  try { list = await loadObs(); }
  catch (e) {
    if (my !== P.req) return;
    st.dataset.kind = "error"; st.textContent = "Observaciones no disponibles";
  }
  if (my !== P.req) return;
  P.obsList = list;
  const near = list.map(s => ({ ...s, d: km(P.place.lat, P.place.lon, s.lat, s.lon) })).sort((a, b) => a.d - b.d);
  const obs = near[0] && near[0].d <= 90 && Date.now() - near[0].t < 3 * 3600e3 ? near[0] : null;
  P.obs = obs;
  renderObs(obs, near[0]);
  renderStations(list);
  if (!P.models) { $("ppForecast").innerHTML = '<div class="pp-wait"><span class="spinner"></span> Esperando los modelos…</div>'; return; }
  const b = blend(P.models, obs);
  if (!b || !b.series.length) { $("ppForecast").innerHTML = '<div class="pp-wait">No hay datos de modelos suficientes.</div>'; return; }
  st.dataset.kind = obs ? "ok" : "warn";
  st.textContent = obs ? "Corregido con observación real" : "Sin estación cercana: solo multimodelo";
  renderForecast(b, obs);
  if (obs) storeForecast(obs.id, b.series, P.models);
  renderVerif(verify(list));
}

function renderObs(obs, nearest) {
  const el = $("ppObs");
  if (!obs) {
    el.innerHTML = `<div class="pp-noobs">No hay una estación meteorológica con datos recientes a menos de 90 km de ${esc(P.place.name)}${nearest ? ` (la más cercana es ${esc(nearest.id)}, a ${Math.round(nearest.d)} km)` : ""}. Se usa solo la combinación de modelos.</div>`;
    return;
  }
  const h = rh(obs.temp, obs.dewp);
  const age = Math.round((Date.now() - obs.t) / 60000);
  el.innerHTML = `
    <div class="pp-obs-top"><span class="pp-live"></span><b>Medido ahora</b> · ${esc(obs.id)} ${esc(obs.name.split(",")[0])} · a ${Math.round(obs.d)} km · hace ${age} min</div>
    <div class="pp-obs-grid">
      <div><small>Temperatura</small><b>${obs.temp.toFixed(0)}°</b></div>
      <div><small>Humedad</small><b>${h != null ? h + "%" : "--"}</b></div>
      <div><small>Viento</small><b>${num(obs.wspd) ? Math.round(obs.wspd * 1.852) : "--"} km/h${num(obs.wgst) ? `<em> ráf. ${Math.round(obs.wgst * 1.852)}</em>` : ""}</b></div>
      <div><small>Presión</small><b>${num(obs.altim) ? Math.round(obs.altim) : "--"} hPa</b></div>
    </div>
    ${obs.wx ? `<div class="pp-wx">Fenómeno observado: <b>${esc(wxText(obs.wx) || obs.wx)}</b></div>` : ""}
    <code class="pp-raw">${esc(obs.raw || "")}</code>`;
}

function renderForecast(b, obs) {
  const s = b.series, now = Date.now() / 1000;
  const pick = h => s.reduce((best, p) => (Math.abs(p.t - (now + h * 3600)) < Math.abs(best.t - (now + h * 3600)) ? p : best), s[0]);
  const marks = [1, 3, 6, 12, 24].map(h => ({ h, p: pick(h) }));
  const W = 700, H = 170, L = 32, R = 8, T = 16, B = 26;
  const vals = s.flatMap(p => [p.v, p.raw]);
  const min = Math.floor(Math.min(...vals) - 1), max = Math.ceil(Math.max(...vals) + 1);
  const x = t => L + ((t - s[0].t) / (s[s.length - 1].t - s[0].t || 1)) * (W - L - R);
  const y = v => T + (1 - (v - min) / (max - min || 1)) * (H - T - B);
  const path = k => s.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p[k]).toFixed(1)}`).join("");
  let grid = "";
  for (let v = min; v <= max; v += Math.max(2, Math.round((max - min) / 4))) grid += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="g-line"/><text x="${L - 5}" y="${y(v) + 4}" text-anchor="end" class="g-lab">${v}°</text>`;
  for (const p of s) { const hh = hourLabel(p.t, TZ); if (/^(00|06|12|18):00$/.test(hh)) grid += `<text x="${x(p.t)}" y="${H - 6}" text-anchor="middle" class="g-lab">${hh}</text>`; }
  const obsDot = obs ? `<circle cx="${x(Math.max(s[0].t, obs.t / 1000))}" cy="${y(obs.temp)}" r="6" class="pp-obsdot"/>` : "";
  $("ppForecast").innerHTML = `
    <div class="pp-marks">${marks.map(m => `<div><small>+${m.h} h · ${hourLabel(m.p.t, TZ)}</small><b>${m.p.v.toFixed(1)}°</b></div>`).join("")}</div>
    <svg viewBox="0 0 ${W} ${H}" class="pp-chart" role="img" aria-label="Pronóstico CLIMA PY+ de temperatura">${grid}
      <path d="${path("raw")}" class="pp-rawline" fill="none"/>
      <path d="${path("v")}" class="pp-line c-line" fill="none" pathLength="1"/>${obsDot}</svg>
    <div class="pp-legend"><span><i class="a"></i>CLIMA PY+ (corregido)</span><span><i class="b"></i>Promedio de modelos sin corregir</span>${obs ? '<span><i class="c"></i>Observación real</span>' : ""}</div>
    <div class="pp-weights">${b.info.map(i => `<span><b>${NAMES[i.id]}</b> peso ${(i.w * 100).toFixed(0)}%${num(i.err) ? ` · error actual ${i.err > 0 ? "+" : ""}${i.err.toFixed(1)}°` : ""}</span>`).join("")}${obs ? `<span>Sesgo corregido: <b>${b.bias > 0 ? "+" : ""}${b.bias.toFixed(1)}°</b></span>` : ""}</div>`;
}

function renderVerif(v) {
  const el = $("ppVerif");
  if (!v) { el.innerHTML = "La verificación empieza a acumularse: guardamos cada pronóstico y, cuando llega la medición real, calculamos el error. Volvé en unas horas."; return; }
  const row = (n, m) => num(m) ? `<span><b>${n}</b> ${m.toFixed(2)} °C</span>` : "";
  el.innerHTML = `<b>Error medio real (${v.n} comprobaciones en este dispositivo):</b> ${row("CLIMA PY+", v.cp)}${row("ECMWF", v.ecmwf)}${row("GFS", v.gfs)}${row("ICON", v.icon)}<small>Menor es mejor. Se mide contra observaciones METAR, a 3, 6 y 12 h de anticipación.</small>`;
}

function renderStations(list) {
  const py = list.filter(s => /^SG/.test(s.id)).sort((a, b) => b.temp - a.temp);
  const other = list.filter(s => !/^SG/.test(s.id));
  $("ppStations").innerHTML = py.map(s => `<span title="${esc(s.raw || "")}"><b>${esc(s.id)}</b> ${s.temp.toFixed(0)}°</span>`).join("") +
    (other.length ? `<span class="muted">+ ${other.length} estaciones de países vecinos</span>` : "");
}

function init() {
  if (!$("precision")) return;
  document.addEventListener("climapy:place", e => { P.place = e.detail; P.models = null; $("ppPlace").textContent = P.place.name; run(); });
  document.addEventListener("climapy:models", e => {
    if (!P.place || e.detail.key !== P.place.lat.toFixed(3) + "," + P.place.lon.toFixed(3)) return;
    P.models = e.detail.models;
    run();
  });
  try { const p = JSON.parse(localStorage.getItem("climapy:place") || "null"); if (p && !P.place) { P.place = p; $("ppPlace").textContent = p.name; run(); } } catch (_) {}
  setInterval(() => { if (!document.hidden) run(); }, 10 * 60e3);
}

try { init(); } catch (e) { console.error("CLIMA PY+ desactivado:", e); }
