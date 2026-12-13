// CLIMA PY — controlador principal.
import { getForecast, getModel, MODELS, searchPlaces, saveCached, loadCached, fetchJSON } from "./api.js";
import { wmo, iconSvg, hourLabel, dayLabel, dateLabel, fullDate, windDir, uvLevel, num, r0, esc } from "./weather.js";
import { hourlyChart, modelsChart } from "./charts.js";
import { initMap, setMapPlace, setCityTemps } from "./map.js";
import { initSpace, setSpacePlace, setSpacePoints } from "./space.js";
import { initFx, countTo } from "./fx.js";

const $ = id => document.getElementById(id);

export const CITIES = [
  ["Asunción", -25.2867, -57.647, "Capital", 1], ["San Lorenzo", -25.34, -57.5088, "Central"], ["Luque", -25.267, -57.485, "Central"],
  ["Ciudad del Este", -25.5095, -54.6111, "Alto Paraná", 1], ["Encarnación", -27.3306, -55.8667, "Itapúa", 1], ["Concepción", -23.4064, -57.4344, "Concepción", 1],
  ["Filadelfia", -22.3394, -60.0318, "Boquerón", 1], ["Pedro Juan Caballero", -22.5472, -55.7333, "Amambay", 1], ["Pilar", -26.8587, -58.3064, "Ñeembucú"],
  ["Vallemí", -22.1581, -57.9619, "Concepción"], ["Villarrica", -25.7495, -56.4352, "Guairá"], ["Caaguazú", -25.4667, -56.0167, "Caaguazú"],
  ["Coronel Oviedo", -25.45, -56.45, "Caaguazú"], ["San Pedro", -24.0853, -57.0875, "San Pedro"], ["Mariscal Estigarribia", -22.0333, -60.6167, "Boquerón"],
  ["Fuerte Olimpo", -21.0415, -57.8738, "Alto Paraguay", 1], ["Salto del Guairá", -24.0625, -54.3069, "Canindeyú"], ["Caacupé", -25.3867, -57.1408, "Cordillera"]
];
const QUICK = ["Asunción", "San Lorenzo", "Ciudad del Este", "Encarnación", "Concepción", "Vallemí", "Filadelfia"];

const state = {
  place: null, data: null, ctrl: null, req: 0, modelCtrl: null, modelData: {}, lastOk: 0, refreshTimer: null
};

// ================= Localidad =================
// Modelos que publican cada 6 h (GraphCast): se interpola linealmente entre valores reales, solo en huecos de hasta 6 h.
function fillGaps(a) {
  const out = a.slice();
  let last = -1;
  for (let j = 0; j < out.length; j++) {
    if (typeof out[j] !== "number") continue;
    if (last >= 0 && j - last > 1 && j - last <= 6) for (let k = last + 1; k < j; k++) out[k] = +(out[last] + (out[j] - out[last]) * (k - last) / (j - last)).toFixed(1);
    last = j;
  }
  return out;
}
function placeKey(p) { return p.lat.toFixed(3) + "," + p.lon.toFixed(3); }

function selectPlace(name, lat, lon, region = "Paraguay") {
  const place = { name, lat: Number(lat), lon: Number(lon), region };
  if (!num(place.lat) || !num(place.lon)) return;
  state.place = place;
  try { localStorage.setItem("climapy:place", JSON.stringify(place)); } catch (_) {}
  $("place").textContent = name;
  $("region").textContent = region;
  $("coordinates").textContent = `${place.lat.toFixed(3)}°, ${place.lon.toFixed(3)}°`;
  document.querySelectorAll(".chip[data-city]").forEach(c => c.classList.toggle("active", c.dataset.city === name));
  setMapPlace(place);
  setSpacePlace(place);
  document.dispatchEvent(new CustomEvent("climapy:place", { detail: place })); // para módulos independientes (alertas)
  document.querySelector(".hero-card").classList.remove("swap");
  void document.querySelector(".hero-card").offsetWidth;
  document.querySelector(".hero-card").classList.add("swap");
  loadForecast();
  loadModels();
}

// ================= Pronóstico principal =================
async function loadForecast({ silent = false } = {}) {
  const place = state.place;
  const myReq = ++state.req;
  if (state.ctrl) state.ctrl.abort();         // cancela la consulta anterior
  const ctrl = new AbortController();
  state.ctrl = ctrl;

  const cached = loadCached(placeKey(place));
  if (cached && (!state.data || state.data._key !== placeKey(place))) {
    render(Object.assign(cached.data, { _key: placeKey(place) }), { stale: cached.at });
  } else if (!silent && (!state.data || state.data._key !== placeKey(place))) {
    setSkeleton(true);
  }
  setSource("api", "loading", "Consultando…");
  setLive("loading", "Actualizando");

  try {
    const data = await getForecast(place.lat, place.lon, ctrl.signal);
    if (myReq !== state.req) return;           // llegó tarde: otra localidad ya fue elegida
    data._key = placeKey(place);
    saveCached(data._key, data);
    state.lastOk = Date.now();
    render(data, {});
    setSource("api", "ok", "Conectado");
    setLive("ok", "Datos en vivo");
    hideError();
  } catch (err) {
    if (err.name === "AbortError" || myReq !== state.req) return;
    console.error("CLIMA PY · Open-Meteo:", err);
    setSource("api", "error", "Error");
    setLive("error", "Sin conexión");
    const hasData = state.data && state.data._key === placeKey(place);
    showError(friendly(err), hasData);
    if (!hasData) setSkeleton(false, true);
  }
}

function friendly(err) {
  if (err.status === 429 || /limit/i.test(err.message)) return /daily|diari/i.test(err.message)
    ? "Open-Meteo alcanzó el límite diario de consultas para esta red (IP compartida). Probá con otra conexión (datos móviles) o más tarde."
    : "Demasiadas consultas seguidas a Open-Meteo. Esperá un minuto y reintentá.";
  if (err.status === 400) return "Parámetros rechazados por Open-Meteo: " + err.message;
  if (!navigator.onLine) return "Estás sin conexión a internet.";
  return err.message || "No se pudieron cargar los datos.";
}

function render(d, { stale }) {
  state.data = d;
  setSkeleton(false);
  const tz = d.timezone || "America/Asuncion";
  const c = d.current, h = d.hourly, day = d.daily;
  const info = wmo(c.weather_code, c.is_day);
  document.body.dataset.sky = info.sky;
  countTo($("temp"), c.temperature_2m);
  $("heroIcon").innerHTML = iconSvg(info.icon, 140);
  $("description").textContent = info.text;
  $("feels").textContent = `Sensación ${r0(c.apparent_temperature)}° · Máx ${r0(day.temperature_2m_max[0])}° · Mín ${r0(day.temperature_2m_min[0])}°`;
  const fd = fullDate(c.time, tz);
  $("dateLine").textContent = fd.charAt(0).toUpperCase() + fd.slice(1);
  $("humidity").textContent = r0(c.relative_humidity_2m) + "%";
  $("rainNow").textContent = num(c.precipitation) ? c.precipitation.toFixed(1) + " mm" : "--";
  $("wind").textContent = r0(c.wind_speed_10m) + " km/h";
  $("windDir").textContent = windDir(c.wind_direction_10m);
  $("windArrow").style.transform = `rotate(${(c.wind_direction_10m || 0) + 180}deg)`;
  $("gust").textContent = r0(c.wind_gusts_10m) + " km/h";
  $("pressure").textContent = r0(c.pressure_msl) + " hPa";
  $("clouds").textContent = r0(c.cloud_cover) + "%";
  const uv = day.uv_index_max[0];
  $("uv").textContent = num(uv) ? uv.toFixed(1) : "--";
  $("uvLevel").textContent = uvLevel(uv);
  $("uvBar").style.width = Math.min(100, ((uv || 0) / 11) * 100) + "%";
  $("sunrise").textContent = num(day.sunrise[0]) ? hourLabel(day.sunrise[0], tz) : "--";
  $("sunset").textContent = num(day.sunset[0]) ? hourLabel(day.sunset[0], tz) : "--";
  sunArc(day.sunrise[0], day.sunset[0]);

  // ---- Por hora ----
  const now = Date.now() / 1000;
  let i0 = 0;
  for (let i = 0; i < h.time.length; i++) if (h.time[i] <= now) i0 = i;
  const idx = [];
  for (let i = i0; i < Math.min(h.time.length, i0 + 25); i++) idx.push(i);
  const step = window.innerWidth < 600 ? 54 : 62;
  $("hourChart").innerHTML = hourlyChart({ times: idx.map(i => h.time[i]), temps: idx.map(i => h.temperature_2m[i]), probs: idx.map(i => h.precipitation_probability[i]), step, tz });
  $("hourRow").innerHTML = idx.map((i, k) => {
    const w = wmo(h.weather_code[i], h.is_day[i]);
    const p = h.precipitation_probability[i];
    return `<div class="hr" style="width:${step}px"><time>${k === 0 ? "Ahora" : hourLabel(h.time[i], tz)}</time>${iconSvg(w.icon, 28)}<span class="hr-p${p >= 50 ? " hi" : ""}">${num(p) ? p + "%" : "–"}</span><span class="hr-mm">${num(h.precipitation[i]) && h.precipitation[i] >= 0.1 ? h.precipitation[i].toFixed(1) + " mm" : ""}</span></div>`;
  }).join("");
  $("hourScroll").scrollLeft = 0;

  // ---- 7 días ----
  const mins = day.temperature_2m_min.filter(num), maxs = day.temperature_2m_max.filter(num);
  const lo = Math.min(...mins), hi = Math.max(...maxs);
  $("days").innerHTML = day.time.map((t, i) => {
    const a = day.temperature_2m_min[i], b = day.temperature_2m_max[i], w = wmo(day.weather_code[i], 1);
    const left = ((a - lo) / (hi - lo || 1)) * 100, width = ((b - a) / (hi - lo || 1)) * 100;
    const pr = day.precipitation_probability_max[i];
    return `<details class="day" style="--i:${i}">
      <summary>
        <span class="d-name"><b>${i === 0 ? "Hoy" : dayLabel(t, tz)}</b><small>${dateLabel(t, tz)}</small></span>
        <span class="d-ico">${iconSvg(w.icon, 34)}</span>
        <span class="d-rain${pr >= 50 ? " hi" : ""}">${num(pr) ? pr + "%" : "–"}</span>
        <span class="d-lo">${r0(a)}°</span>
        <span class="d-track"><i style="left:${left}%;width:${Math.max(width, 6)}%"></i>${i === 0 && num(c.temperature_2m) ? `<em style="left:${((c.temperature_2m - lo) / (hi - lo || 1)) * 100}%"></em>` : ""}</span>
        <span class="d-hi">${r0(b)}°</span>
      </summary>
      <div class="d-more">
        <span>${esc(w.text)}</span>
        <span>Lluvia <b>${num(day.precipitation_sum[i]) ? day.precipitation_sum[i].toFixed(1) : "--"} mm</b></span>
        <span>Viento máx <b>${r0(day.wind_speed_10m_max[i])} km/h</b></span>
        <span>UV <b>${num(day.uv_index_max[i]) ? day.uv_index_max[i].toFixed(1) : "--"}</b></span>
        <span>Sol <b>${num(day.sunrise[i]) ? hourLabel(day.sunrise[i], tz) : "--"} – ${num(day.sunset[i]) ? hourLabel(day.sunset[i], tz) : "--"}</b></span>
      </div>
    </details>`;
  }).join("");

  const when = stale ? new Date(stale) : new Date();
  $("updated").textContent = (stale ? "Guardado " : "Actualizado ") + when.toLocaleTimeString("es-PY", { hour: "2-digit", minute: "2-digit", hour12: false });
  $("updated").classList.toggle("stale", !!stale);
  $("footerTime").textContent = "Última consulta: " + when.toLocaleString("es-PY") + " · Fuente: Open-Meteo";
}

function sunArc(rise, set) {
  const now = Date.now() / 1000;
  const p = num(rise) && num(set) ? Math.max(0, Math.min(1, (now - rise) / (set - rise))) : 0;
  const a = Math.PI * (1 - p), x = 60 + 50 * Math.cos(a), y = 58 - 50 * Math.sin(a);
  $("sunDot").setAttribute("cx", x.toFixed(1));
  $("sunDot").setAttribute("cy", y.toFixed(1));
  $("sunDot").style.opacity = now > rise && now < set ? 1 : 0.25;
}

function setSkeleton(on, failed = false) {
  document.body.classList.toggle("is-loading", on);
  if (failed) {
    $("description").textContent = "Sin datos";
    $("hourChart").innerHTML = "";
    $("hourRow").innerHTML = "";
    $("days").innerHTML = '<div class="empty">No hay datos para mostrar. Usá “Reintentar”.</div>';
  }
}

// ================= Modelos (independientes del pronóstico principal) =================
function loadModels() {
  const place = state.place, key = placeKey(place);
  if (state.modelCtrl) state.modelCtrl.abort();
  const ctrl = new AbortController();
  state.modelCtrl = ctrl;
  state.modelData = {};
  setSource("models", "loading", "Consultando 0/" + MODELS.length);
  $("modelChart").innerHTML = '<div class="chart-wait"><span class="spinner"></span> Esperando modelos…</div>';
  $("spread").textContent = "";
  MODELS.forEach(m => loadOneModel(m, place, key, ctrl));
}

async function loadOneModel(m, place, key, ctrl) {
  const card = $("m-" + m.id);
  card.dataset.state = "loading";
  card.querySelector("strong").textContent = "--°";
  card.querySelector("em").textContent = "Consultando…";
  try {
    const d = await getModel(place.lat, place.lon, m.api, ctrl.signal);
    if (ctrl.signal.aborted || placeKey(state.place) !== key) return;
    const now = Date.now() / 1000;
    let i = d.hourly.time.findIndex(t => t >= now - 1800);
    if (i < 0) i = 0;
    // primera hora con dato numérico
    while (i < d.hourly.time.length && !num(d.hourly.temperature_2m[i])) i++;
    state.modelData[m.id] = { tz: d.timezone, times: d.hourly.time, temps: fillGaps(d.hourly.temperature_2m), i, elev: d.elevation };
    card.dataset.state = "ok";
    card.querySelector("strong").textContent = num(d.hourly.temperature_2m[i]) ? Math.round(d.hourly.temperature_2m[i]) + "°" : "--°";
    card.querySelector("em").textContent = "Respondió · " + (i < d.hourly.time.length ? hourLabel(d.hourly.time[i], d.timezone) : "");
  } catch (err) {
    if (err.name === "AbortError" || placeKey(state.place) !== key) return;
    console.warn("Modelo " + m.api + ":", err);
    state.modelData[m.id] = null;
    card.dataset.state = "error";
    card.querySelector("strong").textContent = "N/D";
    card.querySelector("em").innerHTML = `No respondió · <button class="link" data-retry-model="${m.id}">Reintentar</button>`;
  }
  updateModelsSummary();
}

function updateModelsSummary() {
  const done = MODELS.filter(m => m.id in state.modelData);
  // Para módulos independientes (CLIMA PY+): cuando terminaron todos los modelos.
  if (done.length === MODELS.length) document.dispatchEvent(new CustomEvent("climapy:models", { detail: { key: placeKey(state.place), models: Object.assign({}, state.modelData) } }));
  const ok = MODELS.filter(m => state.modelData[m.id]);
  if (done.length < MODELS.length) setSource("models", "loading", `Respondieron ${ok.length}/${MODELS.length}`);
  else setSource("models", ok.length === MODELS.length ? "ok" : ok.length ? "warn" : "error", `${ok.length}/${MODELS.length} disponibles`);
  if (!ok.length) {
    if (done.length === MODELS.length) $("modelChart").innerHTML = '<div class="chart-wait">Ningún modelo respondió. Probá “Reintentar”.</div>';
    return;
  }
  const series = ok.map(m => ({ name: m.name, color: m.color, times: state.modelData[m.id].times, temps: state.modelData[m.id].temps }));
  $("modelChart").innerHTML = modelsChart(series, state.modelData[ok[0].id].tz);
  // Dispersión entre modelos en la próxima hora (indicador de incertidumbre, calculado de datos reales).
  const vals = ok.map(m => { const md = state.modelData[m.id]; return md.temps[md.i]; }).filter(num);
  if (vals.length >= 2) {
    const s = Math.max(...vals) - Math.min(...vals);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    $("spread").innerHTML = `Consenso próxima hora: <b>${mean.toFixed(1)} °C</b> · diferencia entre modelos: <b>${s.toFixed(1)} °C</b> · ${s < 1.5 ? "alta coincidencia" : s < 3 ? "coincidencia media" : "baja coincidencia (más incertidumbre)"}`;
  } else $("spread").textContent = "Se necesita al menos dos modelos para comparar.";
}

// ================= Resumen nacional (mapa + globo) =================
async function loadNational() {
  const url = "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
    latitude: CITIES.map(c => c[1]).join(","), longitude: CITIES.map(c => c[2]).join(","),
    current: "temperature_2m,weather_code,precipitation,is_day", timezone: "auto"
  });
  try {
    const arr = await fetchJSON(url, { timeout: 15000, retries: 1 });
    const list = Array.isArray(arr) ? arr : [arr];
    const temps = {}, points = [];
    list.forEach((d, k) => {
      const city = CITIES[k];
      if (!city || !d.current) return;
      const w = wmo(d.current.weather_code, d.current.is_day);
      const storm = d.current.weather_code >= 95;
      const label = `${Math.round(d.current.temperature_2m)}° · ${w.text}`;
      temps[city[0]] = { temp: d.current.temperature_2m, label, storm };
      points.push({ name: city[0], lat: city[1], lng: city[2], precip: d.current.precipitation, storm, major: !!city[4], label: label + " (pronóstico)" });
    });
    setCityTemps(temps);
    setSpacePoints(points);
  } catch (e) { console.warn("Resumen nacional no disponible:", e); }
}

// ================= Búsqueda =================
let searchCtrl = null, searchTimer = null;
function onSearchInput() {
  clearTimeout(searchTimer);
  const q = $("query").value.trim();
  if (q.length < 2) { closeSuggest(); return; }
  searchTimer = setTimeout(() => doSearch(q), 280);
}
async function doSearch(q, pickFirst = false) {
  if (searchCtrl) searchCtrl.abort();
  searchCtrl = new AbortController();
  const box = $("suggest");
  box.hidden = false;
  box.innerHTML = '<div class="sg-msg"><span class="spinner"></span> Buscando…</div>';
  // Coincidencias locales primero (instantáneas, sin red).
  const norm = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const local = CITIES.filter(c => norm(c[0]).includes(norm(q))).map(c => ({ name: c[0], latitude: c[1], longitude: c[2], admin1: c[3] }));
  try {
    const remote = await searchPlaces(q, searchCtrl.signal);
    const seen = new Set();
    const res = [...local, ...remote].filter(r => { const k = r.name + Math.round(r.latitude * 10); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 8);
    if (pickFirst && res[0]) return pick(res[0]);
    box.innerHTML = res.length ? res.map((r, i) => `<button class="sg-item" data-i="${i}"><b>${esc(r.name)}</b><small>${esc(r.admin1 || "Paraguay")}${r.population ? " · " + r.population.toLocaleString("es-PY") + " hab." : ""}</small></button>`).join("")
      : '<div class="sg-msg">No encontramos esa localidad en Paraguay.</div>';
    box.querySelectorAll(".sg-item").forEach(b => b.addEventListener("click", () => pick(res[+b.dataset.i])));
  } catch (e) {
    if (e.name === "AbortError") return;
    if (local.length) {
      if (pickFirst) return pick(local[0]);
      box.innerHTML = local.map((r, i) => `<button class="sg-item" data-i="${i}"><b>${esc(r.name)}</b><small>${esc(r.admin1)}</small></button>`).join("") + '<div class="sg-msg">Búsqueda en línea no disponible.</div>';
      box.querySelectorAll(".sg-item").forEach(b => b.addEventListener("click", () => pick(local[+b.dataset.i])));
    } else box.innerHTML = '<div class="sg-msg">No se pudo buscar: ' + esc(e.message) + "</div>";
  }
}
function pick(r) {
  closeSuggest();
  $("query").value = "";
  $("query").blur();
  selectPlace(r.name, r.latitude, r.longitude, (r.admin1 || "Paraguay").replace(/^Departamento (de |del )?/, ""));
  document.getElementById("top").scrollIntoView({ behavior: "smooth" });
}
function closeSuggest() { $("suggest").hidden = true; $("suggest").innerHTML = ""; }

// ================= Geolocalización =================
function locate() {
  if (!navigator.geolocation) return toast("Tu navegador no permite geolocalización.");
  $("gps").classList.add("spin");
  navigator.geolocation.getCurrentPosition(p => {
    $("gps").classList.remove("spin");
    const { latitude: lat, longitude: lon } = p.coords;
    let best = null, bd = Infinity;
    CITIES.forEach(c => { const d = Math.hypot(c[1] - lat, c[2] - lon); if (d < bd) { bd = d; best = c; } });
    selectPlace("Mi ubicación", lat, lon, best && bd < 0.6 ? "Cerca de " + best[0] : "GPS");
  }, err => {
    $("gps").classList.remove("spin");
    toast(err.code === 1 ? "Permiso de ubicación denegado. Activalo en Ajustes › Safari › Ubicación." : "No se pudo obtener tu ubicación.");
  }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
}

// ================= Estados visuales =================
function setSource(which, kind, text) {
  const el = $(which === "api" ? "apiState" : "modelState");
  el.dataset.kind = kind;
  el.textContent = text;
}
function setLive(kind, text) { $("live").dataset.kind = kind; $("liveText").textContent = text; }
function showError(msg, keepData) {
  $("errorMsg").textContent = msg + (keepData ? " Se muestran los últimos datos disponibles." : "");
  $("errorBar").hidden = false;
}
function hideError() { $("errorBar").hidden = true; }
let toastTimer;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 4200);
}

// ================= Inicio =================
function boot() {
  $("quick").innerHTML = QUICK.map(n => `<button class="chip" data-city="${n}">${n === "Ciudad del Este" ? "C. del Este" : n}</button>`).join("");
  $("quick").addEventListener("click", e => {
    const b = e.target.closest("[data-city]");
    if (!b) return;
    const c = CITIES.find(x => x[0] === b.dataset.city);
    selectPlace(c[0], c[1], c[2], c[3]);
  });
  $("query").addEventListener("input", onSearchInput);
  $("query").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); const q = $("query").value.trim(); if (q) doSearch(q, true); } if (e.key === "Escape") closeSuggest(); });
  document.addEventListener("click", e => { if (!e.target.closest(".search-wrap")) closeSuggest(); });
  $("gps").addEventListener("click", locate);
  $("refresh").addEventListener("click", () => { $("refresh").classList.add("spin"); setTimeout(() => $("refresh").classList.remove("spin"), 800); loadForecast(); loadModels(); loadNational(); });
  $("retry").addEventListener("click", () => { hideError(); loadForecast(); });
  $("models").addEventListener("click", e => {
    const b = e.target.closest("[data-retry-model]");
    if (!b) return;
    const m = MODELS.find(x => x.id === b.dataset.retryModel);
    delete state.modelData[m.id];
    loadOneModel(m, state.place, placeKey(state.place), state.modelCtrl);
  });
  $("modelLegend").innerHTML = MODELS.map(m => `<span><i style="background:${m.color}"></i>${m.name}</span>`).join("") + '<span><i style="background:#fff"></i>Consenso (promedio)</span><span><i style="background:#ffffff30;height:8px"></i>Rango entre modelos</span>';

  window.addEventListener("online", () => { toast("Conexión restablecida"); loadForecast({ silent: true }); });
  window.addEventListener("offline", () => { setLive("error", "Sin conexión"); toast("Sin conexión: se muestran datos guardados."); });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - state.lastOk > 10 * 60e3) { loadForecast({ silent: true }); loadModels(); }
  });
  setInterval(() => { if (!document.hidden) loadForecast({ silent: true }); }, 15 * 60e3);

  initFx();
  initMap(CITIES, (n, la, lo) => { const c = CITIES.find(x => x[0] === n); selectPlace(n, la, lo, c ? c[3] : "Paraguay"); document.getElementById("top").scrollIntoView({ behavior: "smooth" }); });
  initSpace(() => state.place);

  let saved = null;
  try { saved = JSON.parse(localStorage.getItem("climapy:place")); } catch (_) {}
  if (saved && num(saved.lat) && num(saved.lon)) selectPlace(saved.name, saved.lat, saved.lon, saved.region);
  else selectPlace("Asunción", -25.2867, -57.647, "Capital");
  setTimeout(loadNational, 1200);

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("/sw.js").catch(e => console.warn("SW:", e));
  }
}

boot();
