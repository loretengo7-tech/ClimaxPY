// CLIMA PY+ — Pronóstico propio: multimodelo corregido con observaciones reales.
//
// Cómo funciona (todo en el navegador, sin servidor propio):
//  1. Observaciones METAR reales de aeropuertos de Paraguay y países vecinos (NOAA Aviation Weather
//     Center) y de la red de estaciones automáticas de la DMH/DINAC (meteorologia.gov.py/emas/).
//     Se leen vía /proxy/ porque esas fuentes no permiten CORS.
//  2. Se compara lo medido con lo que pronosticaban ECMWF, GFS, ICON, AIFS y GEM para esa misma hora.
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

// ---------- Observaciones: aeropuertos (METAR) + estaciones automáticas de la DMH (EMAs) ----------
async function fetchT(url, ms = 15000) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), ms);
  try { const r = await fetch(url, { signal: ctrl.signal }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
async function loadMetar() {
  // Paraguay y alrededores (Brasil, Argentina, Bolivia): lat -28..-19, lon -63..-54
  const d = await fetchT("/proxy/metar?" + new URLSearchParams({ bbox: "-28.5,-63,-19,-53.5", format: "json", hours: "3" }));
  if (!Array.isArray(d)) throw new Error("Formato inesperado");
  const latest = {};
  d.forEach(m => {
    if (!num(m.temp) || !num(m.lat)) return;
    const t = Date.parse(m.reportTime);
    if (!latest[m.icaoId] || t > latest[m.icaoId].t) latest[m.icaoId] = { id: m.icaoId, name: m.name || m.icaoId, lat: m.lat, lon: m.lon, t, temp: m.temp, dewp: m.dewp, wspd: m.wspd, wgst: m.wgst, wdir: m.wdir, altim: m.altim, wx: m.wxString || "", raw: m.rawOb, elev: m.elev, src: "METAR" };
  });
  return Object.values(latest);
}
// Red oficial de la DMH/DINAC (~50 estaciones transmitiendo), la misma de meteorologia.gov.py/emas/
async function loadEmas() {
  const d = await fetchT("/proxy/dmh/emas");
  const out = [];
  for (const e of Object.values(d.estaciones || {})) {
    const m = e.metadatos || {}, o = e.ultima_observacion || {};
    const t = Date.parse((o.fecha && o.fecha.utc || "").replace("+0000", "Z"));
    const T = o.temperatura_aire && o.temperatura_aire.valor;
    if (!t || Date.now() - t > 3 * 3600e3 || !num(T) || T < -15 || T > 50 || !num(m.latitud)) continue;
    const H = o.humedad_relativa && o.humedad_relativa.valor, V = o.velocidad_viento && o.velocidad_viento.valor;
    out.push({ id: "DMH" + (m.codigo_omm || m.codigo || m.id), name: m.ciudad || m.nombre || "Estación DMH", full: m.nombre, lat: m.latitud, lon: m.longitud, t, temp: T,
      rh: num(H) && H >= 0 && H <= 100 ? H : null, wspd: num(V) ? Math.round(V * 1.944) : null, wdir: o.direccion_viento && o.direccion_viento.valor, wx: "",
      rain: o.precipitacion && o.precipitacion.valor, elev: num(m.altura) ? m.altura : null, src: "DMH" });
  }
  return out;
}
async function loadObs() {
  try {
    const c = JSON.parse(localStorage.getItem(LS_OBS) || "null");
    if (c && Date.now() - c.at < 10 * 60e3 && c.v === 2) return c.data;
  } catch (_) {}
  const [a, b] = await Promise.allSettled([loadMetar(), loadEmas()]);
  if (a.status === "rejected" && b.status === "rejected") throw a.reason;
  const data = [...(a.value || []), ...(b.value || [])];
  try { localStorage.setItem(LS_OBS, JSON.stringify({ at: Date.now(), v: 2, data })); } catch (_) {}
  return data;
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
export function blend(models, obs, cal) {
  // models: {id: {times, temps}}, obs: {t(ms), temp}
  const ids = Object.keys(models).filter(k => models[k]);
  if (!ids.length) return null;
  const tObs = obs ? obs.t / 1000 : null;
  // Calibración histórica (GitHub Actions): sesgo propio de cada modelo en la estación y error medio regional.
  // Sesgo propio de cada modelo en la estación; si hay historia suficiente, el de la franja horaria (madrugada/mañana/tarde/noche).
  const band = t => Math.floor((((t / 3600 - 3) % 24) + 24) % 24 / 6);
  const hb = (id, t) => {
    const s = cal && cal.station && cal.station[id]; if (!s || s.n < 24) return 0;
    const b = t != null && s.hb && s.hb[band(t)];
    return b && b.n >= 20 ? b.bias : s.bias;
  };
  const hm = id => (cal && cal.models && cal.models[id] && cal.models[id].n >= 48 ? cal.models[id].mae : null);
  const val = (id, t) => { const v = at(models[id].times, models[id].temps, t); return num(v) ? v - hb(id, t) : null; };
  const info = ids.map(id => {
    const v = tObs ? val(id, tObs) : null;
    const err = num(v) && obs ? v - obs.temp : null;
    const h = hm(id);
    // Peso = inverso del error cuadrático: combina el error de ahora con el histórico (si hay suficiente historia).
    const e2 = num(err) && num(h) ? 0.5 * err * err + 0.5 * h * h : num(err) ? err * err : num(h) ? h * h : null;
    return { id, err, hist: h, hbias: hb(id, tObs), w: num(e2) ? 1 / (e2 + 0.25) : 1 };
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
    info.forEach(x => { const v = val(x.id, t); if (num(v)) { s += v * x.w; ws += x.w; } });
    if (!ws) continue;
    out.push({ t, raw: s / ws });
  }
  let bias = 0;
  if (tObs) {
    let s = 0, ws = 0;
    info.forEach(x => { const v = val(x.id, tObs); if (num(v)) { s += v * x.w; ws += x.w; } });
    if (ws) bias = s / ws - obs.temp;
  }
  out.forEach(p => { p.v = p.raw - (tObs ? bias * Math.exp(-Math.max(0, p.t - tObs) / (6 * 3600)) : 0); });
  return { series: out, info, bias };
}

// ---------- Calibración histórica ----------
// La genera cada hora el GitHub Action del repositorio (scripts/calibrate.mjs) en la rama "data".
// Si no existe todavía o falla, CLIMA PY+ funciona igual que antes (solo con la observación actual).
import { CAL_URL } from "./xutil.js";
let CAL = null;
async function loadCal(stationId) {
  try {
    if (!CAL) {
      const c = JSON.parse(localStorage.getItem("climapy:cal") || "null");
      if (c && Date.now() - c.at < 3 * 3600e3) CAL = c.data;
      else {
        const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 8000);
        const r = await fetch(CAL_URL, { signal: ctrl.signal }).finally(() => clearTimeout(t));
        if (!r.ok) return null;
        CAL = await r.json();
        try { localStorage.setItem("climapy:cal", JSON.stringify({ at: Date.now(), data: CAL })); } catch (_) {}
      }
    }
    if (!CAL || !CAL.models) return null;
    return { updated: CAL.updated, pairs: CAL.pairs, days: CAL.days, models: CAL.models, station: (CAL.stations || {})[stationId] || null };
  } catch (_) { return null; }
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
    models: Object.fromEntries(Object.keys(NAMES).map(id => [id, mae(x => num(x.m[id]) ? x.m[id] - x.o : null)]))
  };
}

// ---------- Render ----------
const NAMES = { ecmwf: "ECMWF", gfs: "GFS", icon: "ICON", aifs: "AIFS (IA)", graphcast: "GraphCast (IA)", gem: "GEM" };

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
  // Corrección por altura: la estación puede estar más alta o más baja que el lugar elegido.
  // Se lleva la temperatura medida a la altura del punto del modelo con el gradiente estándar (0,65 °C cada 100 m).
  const pe = Object.values(P.models).find(m => m && num(m.elev));
  let obsA = obs;
  if (obs && pe && num(obs.elev) && Math.abs(obs.elev - pe.elev) >= 30) obsA = { ...obs, temp: obs.temp + 0.0065 * (obs.elev - pe.elev), dz: pe.elev - obs.elev };
  const cal = obs ? await loadCal(obs.id) : null;
  if (my !== P.req) return;
  const b = blend(P.models, obsA, cal);
  if (b) b.cal = cal;
  if (b && obsA && obsA.dz) b.dz = obsA.dz;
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
  const h = num(obs.rh) ? Math.round(obs.rh) : rh(obs.temp, obs.dewp);
  const age = Math.round((Date.now() - obs.t) / 60000);
  el.innerHTML = `
    <div class="pp-obs-top"><span class="pp-live"></span><b>Medido ahora</b> · ${obs.src === "DMH" ? "Estación automática DMH" : esc(obs.id)} ${esc(obs.name.split(",")[0])} · a ${Math.round(obs.d)} km · hace ${age} min</div>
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
    <div class="pp-weights">${b.info.map(i => `<span><b>${NAMES[i.id]}</b> peso ${(i.w * 100).toFixed(0)}%${num(i.err) ? ` · error actual ${i.err > 0 ? "+" : ""}${i.err.toFixed(1)}°` : ""}</span>`).join("")}${obs ? `<span>Sesgo corregido: <b>${b.bias > 0 ? "+" : ""}${b.bias.toFixed(1)}°</b></span>` : ""}${b.dz ? `<span>Ajuste por altura: estación ${b.dz > 0 ? Math.round(b.dz) + " m más baja" : Math.round(-b.dz) + " m más alta"}</span>` : ""}</div>
    <div class="pp-cal">${b.cal && b.cal.pairs ? `Calibración histórica: <b>${b.cal.pairs.toLocaleString("es-PY")}</b> comparaciones modelo vs. estación de los últimos ${b.cal.days || "?"} días · actualizada ${new Date(b.cal.updated).toLocaleString("es-PY", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}${b.cal.station ? " · incluye el sesgo propio de esta estación" : ""}${(() => { const m = b.cal.station && (b.cal.station.promedio || b.cal.station.ecmwf); return m && m.n >= 48 ? ` · <b>en esta zona solemos errar ±${m.mae.toFixed(1)} °C</b>` : ""; })()}` : "Calibración histórica: todavía acumulando datos (se activa sola cuando hay suficiente historia)."}</div>`;
}

function renderVerif(v) {
  const el = $("ppVerif");
  if (!v) { el.innerHTML = "La verificación empieza a acumularse: guardamos cada pronóstico y, cuando llega la medición real, calculamos el error. Volvé en unas horas."; return; }
  const row = (n, m) => num(m) ? `<span><b>${n}</b> ${m.toFixed(2)} °C</span>` : "";
  el.innerHTML = `<b>Error medio real (${v.n} comprobaciones en este dispositivo):</b> ${row("CLIMA PY+", v.cp)}${Object.entries(v.models).filter(([, e]) => num(e)).map(([id, e]) => row(NAMES[id] || id, e)).join("")}<small>Menor es mejor. Se mide contra observaciones METAR, a 3, 6 y 12 h de anticipación.</small>`;
}

function renderStations(list) {
  const py = list.filter(s => /^SG/.test(s.id)).sort((a, b) => b.temp - a.temp);
  const dmh = list.filter(s => s.src === "DMH");
  const other = list.filter(s => s.src !== "DMH" && !/^SG/.test(s.id));
  $("ppStations").innerHTML = py.map(s => `<span title="${esc(s.raw || "")}"><b>${esc(s.id)}</b> ${s.temp.toFixed(0)}°</span>`).join("") +
    (dmh.length ? `<span><b>DMH</b> ${dmh.length} estaciones automáticas</span>` : "") +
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
