// ESTACIONES DMH EN VIVO — mapa de la red automática oficial (meteorologia.gov.py/emas/), "¿llueve ahora cerca?"
// y récords de hoy. Todo son mediciones reales; nada se rellena. Si la fuente no responde, se dice.
import { loadScript, loadStyle, whenVisible } from "./loader.js";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = v => typeof v === "number" && isFinite(v);
const S = { list: [], ok: [], map: null, layer: null, place: null };
const TODAY_URL = "https://raw.githubusercontent.com/loretengo7-tech/climaxpy/data/today.json";

function km(a, b, c, d) { const R = Math.PI / 180, x = (d - b) * R * Math.cos((a + c) / 2 * R), y = (c - a) * R; return 6371 * Math.hypot(x, y); }
// Control de calidad para récords: descarta una estación que difiere >7 °C de la mediana de sus 4 vecinas (sensor con falla).
function sane(o) {
  const v = S.list.filter(x => x !== o).sort((a, b) => km(o.lat, o.lon, a.lat, a.lon) - km(o.lat, o.lon, b.lat, b.lon)).slice(0, 4).map(x => x.temp).sort((a, b) => a - b);
  return v.length < 3 || Math.abs(o.temp - (v[1] + v[2]) / 2) <= 7;
}
function color(t) { return t >= 38 ? "#d62728" : t >= 33 ? "#ff7f0e" : t >= 27 ? "#f2c12e" : t >= 20 ? "#2ca02c" : t >= 12 ? "#1f9bd1" : "#6a5acd"; }
const ago = t => { const m = Math.round((Date.now() - t) / 6e4); return m < 60 ? `hace ${m} min` : `hace ${Math.round(m / 60)} h`; };
const hm = t => new Date(t).toLocaleTimeString("es-PY", { hour: "2-digit", minute: "2-digit", timeZone: "America/Asuncion" });

async function fetchEmas() {
  const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 20000);
  const r = await fetch("/proxy/dmh/emas", { signal: ctrl.signal }).finally(() => clearTimeout(tm));
  if (!r.ok) throw new Error("HTTP " + r.status);
  const d = await r.json(), out = [];
  for (const e of Object.values(d.estaciones || {})) {
    const m = e.metadatos || {}, o = e.ultima_observacion || {};
    const t = Date.parse((o.fecha && o.fecha.utc || "").replace("+0000", "Z"));
    const T = o.temperatura_aire && o.temperatura_aire.valor;
    if (!t || Date.now() - t > 3 * 3600e3 || !num(T) || T < -15 || T > 50 || !num(m.latitud) || !num(m.longitud)) continue;
    const P = o.precipitacion && o.precipitacion.valor, V = o.velocidad_viento && o.velocidad_viento.valor, H = o.humedad_relativa && o.humedad_relativa.valor;
    out.push({ name: m.ciudad || m.nombre || "Estación DMH", full: m.nombre || "", lat: m.latitud, lon: m.longitud, t, temp: T,
      rain: num(P) && P >= 0 && P < 300 ? P : null, wind: num(V) && V >= 0 && V < 70 ? Math.round(V * 3.6) : null, rh: num(H) && H >= 0 && H <= 100 ? H : null });
  }
  return out;
}

function rainNow() {
  const box = $("stRain"), p = S.place;
  if (!p) { box.innerHTML = `<b>¿Está lloviendo ahora cerca?</b><div class="muted small">Elegí una localidad arriba.</div>`; return; }
  const near = S.list.map(s => ({ ...s, d: km(p.lat, p.lon, s.lat, s.lon) })).filter(s => s.d <= 30 && Date.now() - s.t < 90 * 6e4).sort((a, b) => a.d - b.d);
  const wet = near.filter(s => s.rain > 0);
  let msg;
  if (!near.length) msg = `No hay estaciones DMH con dato reciente a menos de 30 km de ${esc(p.name)}. Mirá el radar en «Mapa».`;
  else if (wet.length) msg = `🌧️ <b>Sí:</b> ${wet.map(s => `${esc(s.name)} (${s.d.toFixed(0)} km) midió ${s.rain} mm`).join(" · ")} en su último registro.`;
  else msg = `☀️ <b>No</b> según ${near.length === 1 ? "la estación" : `las ${near.length} estaciones`} más cercana${near.length > 1 ? "s" : ""}: ${near.slice(0, 3).map(s => `${esc(s.name)} (${s.d.toFixed(0)} km, ${hm(s.t)})`).join(" · ")}. Puede estar lloviendo entre estaciones: confirmá con el radar.`;
  box.innerHTML = `<b>¿Está lloviendo ahora cerca de ${esc(p.name)}?</b><div>${msg}</div><small class="muted">Lluvia medida por pluviómetros automáticos de la DMH en su último registro (cada estación reporta una vez por hora aprox.).</small>`;
}

async function records() {
  const box = $("stRec");
  const hot = S.ok.reduce((a, b) => (!a || b.temp > a.temp ? b : a), null), cold = S.ok.reduce((a, b) => (!a || b.temp < a.temp ? b : a), null);
  let html = `<b>Récords</b>`;
  if (hot) html += `<div class="st-rec"><span>🔥 Más calor ahora</span><b>${hot.temp.toFixed(1)} °C</b><small>${esc(hot.name)} · ${hm(hot.t)}</small></div><div class="st-rec"><span>🧊 Más frío ahora</span><b>${cold.temp.toFixed(1)} °C</b><small>${esc(cold.name)} · ${hm(cold.t)}</small></div>`;
  try {
    const r = await fetch(TODAY_URL, { cache: "no-cache" }); if (!r.ok) throw 0;
    const d = await r.json();
    const day = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
    if (d.day === day && d.max) html += `<div class="st-rec"><span>📈 Máxima de hoy</span><b>${d.max.temp.toFixed(1)} °C</b><small>${esc(d.max.name)} · ${hm(d.max.t * 1000)}</small></div><div class="st-rec"><span>📉 Mínima de hoy</span><b>${d.min.temp.toFixed(1)} °C</b><small>${esc(d.min.name)} · ${hm(d.min.t * 1000)}</small></div><small class="muted">Máxima/mínima de hoy según lecturas horarias de la DMH (el pico real entre lecturas puede ser algo mayor o menor).</small>`;
    else html += `<small class="muted">La máxima y mínima del día se publican con la próxima actualización horaria.</small>`;
  } catch (_) { html += `<small class="muted">Récords del día no disponibles ahora.</small>`; }
  box.innerHTML = html;
}

async function drawMap() {
  loadStyle("/vendor/leaflet/leaflet.css");
  await loadScript("/vendor/leaflet/leaflet.js");
  const L = window.L;
  if (!S.map) {
    S.map = L.map("stMap", { zoomControl: true, attributionControl: true }).setView([-23.4, -58.4], 6);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { className: "tiles-dark", attribution: "© OpenStreetMap · Datos: DMH/DINAC", maxZoom: 12 }).addTo(S.map);
  }
  if (S.layer) S.layer.remove();
  S.layer = L.layerGroup(S.list.map(s => L.marker([s.lat, s.lon], { icon: L.divIcon({ className: "st-pin", html: `<span style="background:${color(s.temp)}">${Math.round(s.temp)}°${s.rain > 0 ? "💧" : ""}</span>`, iconSize: [44, 22], iconAnchor: [22, 11] }) })
    .bindPopup(`<b>${esc(s.name)}</b><br>${esc(s.full)}<br>🌡️ ${s.temp.toFixed(1)} °C${s.rh != null ? ` · 💧 ${s.rh}%` : ""}${s.wind != null ? ` · 💨 ${s.wind} km/h` : ""}${s.rain != null ? `<br>Lluvia último registro: ${s.rain} mm` : ""}<br><small>${ago(s.t)} · DMH</small>`))).addTo(S.map);
}

async function load() {
  const st = $("stState");
  st.dataset.kind = "wait"; st.textContent = "Consultando…";
  try {
    S.list = await fetchEmas();
    S.ok = S.list.filter(sane);
    if (!S.list.length) throw new Error("sin datos recientes");
    st.dataset.kind = "ok"; st.textContent = `${S.list.length} estaciones · ${hm(Math.max(...S.list.map(s => s.t)))}`;
    rainNow(); records();
    try { await drawMap(); } catch (_) { $("stMap").innerHTML = `<div class="al-empty">El mapa no cargó. Los datos de arriba siguen siendo válidos.</div>`; }
  } catch (e) {
    st.dataset.kind = "warn"; st.textContent = "No responde ahora";
    $("stRain").innerHTML = `<b>¿Está lloviendo ahora cerca?</b><div class="al-empty">La red de estaciones de la DMH no respondió (${esc(e.message)}). Probá en unos minutos.</div>`;
    $("stRec").innerHTML = "";
  }
}

function init() {
  if (!$("estaciones")) return;
  try { S.place = JSON.parse(localStorage.getItem("climapy:place") || "null"); } catch (_) {}
  document.addEventListener("climapy:place", e => { S.place = e.detail; if (S.list.length) rainNow(); });
  $("stReload").addEventListener("click", load);
  whenVisible($("estaciones"), load);
}
try { init(); } catch (e) { console.warn("CLIMA PY · estaciones", e); }
