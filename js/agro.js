// CAMPO · índices agrometeorológicos
// Fuente: Open-Meteo Forecast API (modelos combinados "best match"), https://open-meteo.com/en/docs
// Criterios publicados y estándar, mostrados en pantalla:
//  · Helada: mínima a 2 m ≤ 0 °C (helada meteorológica). Con mínima ≤ 3 °C puede helar a ras del suelo
//    (criterio de "helada agrometeorológica" usado por servicios de la región).
//  · Ventana de pulverización (orientativa, buenas prácticas de aplicación): viento 3–15 km/h, ráfaga < 25,
//    temperatura ≤ 30 °C, humedad ≥ 50 %, sin lluvia en esa hora ni en las 2 siguientes, entre 6 y 19 h.
//  · Estrés por calor del ganado: índice THI (Thom) con las categorías del Livestock Weather Safety Index
//    (LCI): < 72 normal · 72–78 alerta · 79–83 peligro · ≥ 84 emergencia.
//  · Balance hídrico: lluvia prevista − evapotranspiración de referencia FAO-56 (ET0), 7 días.
import { $, num, esc, getJSON, dayKey, hourOf, dayName, fmtAt, onPlace, setState } from "./xutil.js";
import { whenVisible } from "./loader.js";

const G = { place: null, key: "", started: false };
const thi = (t, rh) => (1.8 * t + 32) - (0.55 - 0.0055 * rh) * (1.8 * t - 26);
const thiCat = v => v >= 84 ? ["Emergencia", 3] : v >= 79 ? ["Peligro", 2] : v >= 72 ? ["Alerta", 1] : ["Normal", 0];

async function load() {
  const p = G.place; if (!p) return;
  const key = p.lat.toFixed(2) + "," + p.lon.toFixed(2);
  if (key === G.key && $("agBox").dataset.ok) return;
  G.key = key;
  $("agPlace").textContent = p.name;
  setState("agState", "loading", "Calculando…");
  const url = "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
    latitude: p.lat, longitude: p.lon,
    hourly: "temperature_2m,relative_humidity_2m,wind_speed_10m,wind_gusts_10m,precipitation",
    daily: "temperature_2m_min,temperature_2m_max,precipitation_sum,et0_fao_evapotranspiration",
    current: "soil_temperature_0cm,soil_moisture_0_to_1cm",
    forecast_days: "7", timeformat: "unixtime", timezone: "auto"
  });
  try {
    const r = await getJSON(url, { cacheKey: "climapy:agro:" + key, maxAge: 60 * 60e3 });
    if (G.key !== key) return;
    render(r.data, r);
  } catch (e) {
    setState("agState", "error", "Sin datos");
    $("agBox").innerHTML = `<div class="al-empty">No se pudo calcular los índices (${esc(e.message)}). <button class="link" id="agRetry">Reintentar</button></div>`;
    $("agRetry").onclick = () => { G.key = ""; load(); };
  }
}

function render(d, meta) {
  const h = d.hourly, dl = d.daily, off = d.utc_offset_seconds || 0;
  if (!h || !dl || !h.time) throw new Error("Formato inesperado");
  const today = dayKey(Date.now() / 1000, off);
  const now = Date.now() / 1000;

  // Ventanas de pulverización (próximos 3 días)
  const ok = h.time.map((t, i) => {
    const hr = hourOf(t, off);
    const dry = [0, 1, 2].every(j => !num(h.precipitation[i + j]) || h.precipitation[i + j] < 0.1);
    return t >= now - 3600 && hr >= 6 && hr <= 19 && dry &&
      num(h.wind_speed_10m[i]) && h.wind_speed_10m[i] >= 3 && h.wind_speed_10m[i] <= 15 &&
      (!num(h.wind_gusts_10m[i]) || h.wind_gusts_10m[i] < 25) &&
      num(h.temperature_2m[i]) && h.temperature_2m[i] <= 30 && num(h.relative_humidity_2m[i]) && h.relative_humidity_2m[i] >= 50;
  });
  const wins = {};
  let run = null;
  h.time.forEach((t, i) => {
    const dk = dayKey(t, off);
    if (ok[i]) { if (!run) run = { dk, a: hourOf(t, off), b: hourOf(t, off) }; else run.b = hourOf(t, off); }
    if ((!ok[i] || i === h.time.length - 1) && run) { (wins[run.dk] = wins[run.dk] || []).push(run); run = null; }
  });
  const days3 = dl.time.map(t => dayKey(t, off)).filter(k => k >= today).slice(0, 3);
  const sprayHtml = days3.map(k => {
    const w = (wins[k] || []).filter(r => r.b - r.a >= 1);
    return `<div class="ag-row"><b>${esc(dayName(k))}</b><span>${w.length ? w.map(r => `<em class="ag-ok">${r.a}–${r.b + 1} h</em>`).join(" ") : '<em class="ag-no">Sin ventana favorable</em>'}</span></div>`;
  }).join("");

  // Helada + THI + balance por día
  const thiDay = {};
  h.time.forEach((t, i) => { if (!num(h.temperature_2m[i]) || !num(h.relative_humidity_2m[i])) return; const k = dayKey(t, off); thiDay[k] = Math.max(thiDay[k] || 0, thi(h.temperature_2m[i], h.relative_humidity_2m[i])); });
  let rain = 0, et = 0;
  const dayRows = dl.time.map((t, i) => ({ k: dayKey(t, off), i })).filter(x => x.k >= today).map(({ k, i }) => {
    const tn = dl.temperature_2m_min[i];
    if (num(dl.precipitation_sum[i])) rain += dl.precipitation_sum[i];
    if (num(dl.et0_fao_evapotranspiration[i])) et += dl.et0_fao_evapotranspiration[i];
    const fr = !num(tn) ? ["–", 0] : tn <= 0 ? ["Helada", 2] : tn <= 3 ? ["Posible en suelo", 1] : ["No", 0];
    const th = num(thiDay[k]) ? thiCat(thiDay[k]) : ["–", 0];
    return `<tr><td>${esc(dayName(k))}</td><td>${num(tn) ? tn.toFixed(0) + "°" : "–"}</td><td class="ag-l${fr[1]}">${fr[0]}</td><td class="ag-l${th[1]}">${num(thiDay[k]) ? Math.round(thiDay[k]) + " · " + th[0] : "–"}</td><td>${num(dl.et0_fao_evapotranspiration[i]) ? dl.et0_fao_evapotranspiration[i].toFixed(1) : "–"}</td></tr>`;
  }).join("");
  const bal = rain - et;
  const c = d.current || {};
  setState("agState", meta.stale ? "warn" : "ok", (meta.stale ? "Guardado · " : "") + fmtAt(meta.at));
  $("agBox").dataset.ok = "1";
  $("agBox").innerHTML = `
    <div class="ag-grid">
      <div class="card panel"><h3>Ventanas para pulverizar</h3>${sprayHtml}<small class="ag-note">Orientativo. Respetá siempre la etiqueta del producto y la distancia a casas, escuelas y cursos de agua.</small></div>
      <div class="card panel"><h3>Agua del suelo · 7 días</h3>
        <div class="ag-bal ${bal < 0 ? "neg" : "pos"}"><b>${bal >= 0 ? "+" : ""}${bal.toFixed(0)} mm</b><small>Lluvia ${rain.toFixed(0)} mm − evaporación de cultivos (ET0) ${et.toFixed(0)} mm</small></div>
        <p class="ag-note">${bal < -15 ? "Se pierde más agua de la que llueve: el suelo se va a ir secando." : bal > 15 ? "Llueve más de lo que se evapora: el suelo gana humedad." : "Lluvia y evaporación más o menos parejas."}</p>
        <div class="aq-vals"><span><small>Suelo (superficie)</small><b>${num(c.soil_temperature_0cm) ? c.soil_temperature_0cm.toFixed(0) + "°" : "–"}</b></span><span><small>Humedad 0–1 cm</small><b>${num(c.soil_moisture_0_to_1cm) ? Math.round(c.soil_moisture_0_to_1cm * 100) + "%" : "–"}</b> vol.</span></div>
      </div>
    </div>
    <div class="card panel ag-tablebox"><table class="ag-table"><thead><tr><th>Día</th><th>Mín.</th><th>Helada</th><th>Calor ganado (THI)</th><th>ET0 mm</th></tr></thead><tbody>${dayRows}</tbody></table></div>`;
}

function init() {
  if (!$("agBox")) return;
  onPlace(p => { G.place = p; if (G.started) load(); });
  whenVisible($("campo"), () => { G.started = true; load(); });
}
try { init(); } catch (e) { console.warn("CLIMA PY · agro", e); }
