// CALIDAD DEL AIRE Y HUMO
// Fuente: Open-Meteo Air Quality API (https://open-meteo.com/en/docs/air-quality-api), que reparte el
// modelo CAMS global de Copernicus (ECMWF). CAMS incluye las emisiones de incendios detectadas por satélite
// (GFAS), por eso capta el humo de quemas. ES UN MODELO (~45 km), NO una medición en tu calle.
// Categorías: índice AQI de EE. UU. (EPA), estándar y publicado.
import { $, num, esc, getJSON, dayKey, dayName, fmtAt, onPlace, setState } from "./xutil.js";
import { whenVisible } from "./loader.js";

const Q = { place: null, key: "", started: false };
const CAT = [
  [50, "Buena", "g", "Aire en buen estado."],
  [100, "Moderada", "m", "Personas muy sensibles: limitá esfuerzos largos al aire libre."],
  [150, "Dañina para grupos sensibles", "s", "Niños, mayores, embarazadas y personas con asma o del corazón: reducí la actividad afuera."],
  [200, "Dañina", "d", "Todos: reducí el esfuerzo al aire libre. Cerrá ventanas si hay olor a humo."],
  [300, "Muy dañina", "v", "Evitá actividades al aire libre. Usá barbijo N95/KN95 si tenés que salir."],
  [9999, "Peligrosa", "p", "Quedate adentro con ventanas cerradas. Seguí las indicaciones del Ministerio de Salud."]
];
const cat = v => CAT.find(c => v <= c[0]);

async function load() {
  const p = Q.place; if (!p) return;
  const key = p.lat.toFixed(2) + "," + p.lon.toFixed(2);
  if (key === Q.key && $("aqNow").dataset.ok) return;
  Q.key = key;
  $("aqPlace").textContent = p.name;
  setState("aqState", "loading", "Consultando CAMS…");
  const url = "https://air-quality-api.open-meteo.com/v1/air-quality?" + new URLSearchParams({
    latitude: p.lat, longitude: p.lon, current: "us_aqi,pm2_5,pm10,carbon_monoxide,aerosol_optical_depth",
    hourly: "us_aqi,pm2_5,aerosol_optical_depth", forecast_days: "4", timeformat: "unixtime", timezone: "auto"
  });
  try {
    const r = await getJSON(url, { cacheKey: "climapy:aq:" + key, maxAge: 60 * 60e3 });
    if (Q.key !== key) return;
    render(r.data, r);
  } catch (e) {
    setState("aqState", "error", "Sin datos");
    $("aqNow").innerHTML = `<div class="al-empty">No se pudo consultar la calidad del aire (${esc(e.message)}). <button class="link" id="aqRetry">Reintentar</button></div>`;
    $("aqRetry").onclick = () => { Q.key = ""; load(); };
  }
}

function render(d, meta) {
  const c = d.current || {}, h = d.hourly || {}, off = d.utc_offset_seconds || 0;
  if (!num(c.us_aqi)) throw new Error("Sin índice actual");
  const k = cat(c.us_aqi);
  // AOD (espesor óptico de aerosoles) alto con PM2.5 alto suele indicar humo o polvo en la columna de aire.
  const smoke = num(c.aerosol_optical_depth) && c.aerosol_optical_depth >= 0.5 && num(c.pm2_5) && c.pm2_5 >= 25;
  setState("aqState", meta.stale ? "warn" : "ok", (meta.stale ? "Guardado · " : "Modelo CAMS · ") + fmtAt(meta.at));
  $("aqNow").dataset.ok = "1";
  $("aqNow").innerHTML = `
    <div class="aq-big aq-${k[2]}"><b>${Math.round(c.us_aqi)}</b><span>AQI<br>${esc(k[1])}</span></div>
    <p class="aq-tip">${esc(k[3])}</p>
    ${smoke ? '<p class="aq-smoke">Hay señales de humo o polvo en el aire (muchas partículas finas y aire cargado). Suele pasar con quemas en la región.</p>' : ""}
    <div class="aq-vals">
      <span><small>PM2.5</small><b>${num(c.pm2_5) ? c.pm2_5.toFixed(0) : "–"}</b> µg/m³</span>
      <span><small>PM10</small><b>${num(c.pm10) ? c.pm10.toFixed(0) : "–"}</b> µg/m³</span>
      <span><small>Aerosoles (AOD)</small><b>${num(c.aerosol_optical_depth) ? c.aerosol_optical_depth.toFixed(2) : "–"}</b></span>
      <span><small>CO</small><b>${num(c.carbon_monoxide) ? c.carbon_monoxide.toFixed(0) : "–"}</b> µg/m³</span>
    </div>`;
  const days = {};
  (h.time || []).forEach((t, i) => { const v = h.us_aqi[i]; if (!num(v)) return; const dk = dayKey(t, off); days[dk] = Math.max(days[dk] || 0, v); });
  const today = dayKey(Date.now() / 1000, off);
  $("aqDays").innerHTML = Object.entries(days).filter(([dk]) => dk >= today).slice(0, 4).map(([dk, v]) => {
    const kk = cat(v); return `<div class="aq-day aq-${kk[2]}"><small>${esc(dayName(dk))}</small><b>${Math.round(v)}</b><small>${esc(kk[1])}</small></div>`;
  }).join("") || '<div class="al-empty">Sin pronóstico por día.</div>';
}

function init() {
  if (!$("aqNow")) return;
  onPlace(p => { Q.place = p; if (Q.started) load(); });
  whenVisible($("aire"), () => { Q.started = true; load(); });
}
try { init(); } catch (e) { console.warn("CLIMA PY · air", e); }
