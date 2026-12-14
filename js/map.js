// Mapa interactivo (Leaflet) + radar de precipitación (RainViewer, observación real).
// https://leafletjs.com/ · https://www.rainviewer.com/api.html
import { loadScript, loadStyle, whenVisible, } from "./loader.js";
import { fetchJSON } from "./api.js";
import { esc } from "./weather.js";

const LEAFLET = "/vendor/leaflet/leaflet.js";
const $ = id => document.getElementById(id);
const M = { map: null, cities: [], onPick: null, marker: null, radar: null, radarOn: false, cityLayer: null, temps: {} };

export function initMap(cities, onPick) {
  M.cities = cities;
  M.onPick = onPick;
  const el = $("map");
  whenVisible(el, start, "300px");
  $("allMap").addEventListener("click", () => view("all"));
  $("metroMap").addEventListener("click", () => view("metro"));
  $("radarToggle").addEventListener("click", toggleRadar);
  const im = $("imergToggle"); if (im) im.addEventListener("click", toggleImerg);
  $("baseToggle").addEventListener("click", () => {
    if (!M.map) return;
    M.map.removeLayer(M.bases[M.base]);
    M.base = M.base === "dark" ? "sat" : "dark";
    M.bases[M.base].addTo(M.map);
    $("baseToggle").classList.toggle("active", M.base === "sat");
    $("baseToggle").textContent = M.base === "sat" ? "Vista satélite" : "Vista mapa";
  });
}

async function start() {
  const el = $("map");
  loadStyle("/vendor/leaflet/leaflet.css");
  try { await loadScript(LEAFLET); }
  catch (_) { el.innerHTML = '<div class="map-fallback">El mapa no está disponible ahora. El pronóstico sigue funcionando.</div>'; return; }
  const L = window.L;
  M.map = L.map(el, { scrollWheelZoom: false, zoomControl: false, attributionControl: true, tap: false }).setView([-23.4, -58.2], 6);
  L.control.zoom({ position: "bottomright" }).addTo(M.map);
  // Mapas base SIN clave de API (CARTO pasó a exigir clave).
  const osm = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  M.bases = {
    dark: L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, className: "tiles-dark", attribution: osm }),
    sat: L.layerGroup([
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 18, attribution: "Imágenes &copy; Esri, Maxar, Earthstar Geographics" }),
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxZoom: 18 })
    ])
  };
  M.bases.dark.addTo(M.map);
  M.base = "dark";
  M.map.on("zoomend", drawCities);
  M.cityLayer = L.layerGroup().addTo(M.map);
  drawCities();
  if (M.pending) setMapPlace(M.pending);
}

function drawCities() {
  if (!M.map) return;
  const L = window.L;
  M.cityLayer.clearLayers();
  const z = M.map.getZoom();
  M.cities.forEach(([name, lat, lon, , major]) => {
    const t = M.temps[name];
    // A zoom bajo solo las ciudades principales muestran la temperatura: evita amontonamiento.
    const showT = t && (major || z >= 8);
    const html = showT
      ? `<div class="city-pin${t.storm ? " storm" : ""}"><b>${Math.round(t.temp)}°</b>${z >= 8 ? `<small>${esc(name)}</small>` : ""}</div>`
      : `<div class="city-dot${t && t.storm ? " storm" : ""}"></div>`;
    const mk = L.marker([lat, lon], { icon: L.divIcon({ html, className: "city-icon", iconSize: [0, 0] }), keyboard: true, title: name });
    mk.bindTooltip(esc(name) + (t ? ` · ${esc(t.label)}` : ""), { direction: "top", offset: [0, -10] });
    mk.on("click", () => M.onPick(name, lat, lon));
    mk.addTo(M.cityLayer);
  });
}

export function setCityTemps(map) {
  M.temps = map;
  drawCities();
}

export function setMapPlace(p) {
  if (!M.map) { M.pending = p; return; }
  const L = window.L;
  if (M.marker) M.map.removeLayer(M.marker);
  M.marker = L.marker([p.lat, p.lon], { icon: L.divIcon({ className: "me-icon", html: '<div class="me-pin"><span></span></div>', iconSize: [0, 0] }), zIndexOffset: 1000 })
    .addTo(M.map).bindPopup(`<b>${esc(p.name)}</b><br>Localidad seleccionada`);
  // Si la pestaña Mapas está oculta, el mapa mide 0 px y la animación falla: se ubica sin animar.
  if (M.map.getContainer().offsetWidth) M.map.flyTo([p.lat, p.lon], Math.max(M.map.getZoom(), 7), { duration: 1.1 });
  else M.map.setView([p.lat, p.lon], Math.max(M.map.getZoom(), 7), { animate: false });
}

function view(which) {
  $("allMap").classList.toggle("active", which === "all");
  $("metroMap").classList.toggle("active", which === "metro");
  if (M.map) which === "all" ? M.map.flyTo([-23.4, -58.2], 6, { duration: 1 }) : M.map.flyTo([-25.32, -57.52], 10, { duration: 1 });
}

async function toggleRadar() {
  const btn = $("radarToggle");
  if (!M.map) return;
  if (M.radarOn) {
    M.radarOn = false;
    btn.classList.remove("active");
    if (M.radar) M.map.removeLayer(M.radar);
    $("radarNote").textContent = "";
    return;
  }
  btn.classList.add("active");
  $("radarNote").textContent = "Cargando radar…";
  try {
    const j = await fetchJSON("https://api.rainviewer.com/public/weather-maps.json", { timeout: 9000, retries: 1 });
    const past = j.radar && j.radar.past;
    if (!past || !past.length) throw new Error("sin frames");
    const last = past[past.length - 1];
    if (M.radar) M.map.removeLayer(M.radar);
    M.radar = window.L.tileLayer(`${j.host}${last.path}/256/{z}/{x}/{y}/4/1_1.png`, { opacity: 0.75, maxNativeZoom: 7, maxZoom: 18, attribution: '<a href="https://www.rainviewer.com/">RainViewer</a>' }).addTo(M.map);
    M.radarOn = true;
    const t = new Intl.DateTimeFormat("es-PY", { timeZone: "America/Asuncion", hour: "2-digit", minute: "2-digit", hour12: false }).format(last.time * 1000);
    const age = Math.round((Date.now() / 1000 - last.time) / 60);
    $("radarNote").textContent = `Radar observado ${t} (hace ${age} min) · fuente RainViewer · la cobertura de radares en Paraguay es parcial` + (age > 45 ? " · ⚠️ imagen atrasada, puede no mostrar la lluvia actual" : "");
  } catch (e) {
    btn.classList.remove("active");
    $("radarNote").textContent = "Radar no disponible ahora.";
  }
}

// Lluvia estimada por satélite: NASA GPM IMERG (30 min), servida por NASA GIBS.
// Cubre todo Paraguay, también el Chaco donde no hay radar. Se publica con unas 4–8 h de demora:
// sirve para saber dónde llovió, no para lo que está pasando en este minuto.
function toggleImerg() {
  const btn = $("imergToggle");
  if (!M.map) return;
  if (M.imerg) { M.map.removeLayer(M.imerg); M.imerg = null; btn.classList.remove("active"); $("radarNote").textContent = ""; return; }
  btn.classList.add("active");
  M.imerg = window.L.tileLayer("https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate_30min/default/default/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png",
    { opacity: 0.8, maxNativeZoom: 6, maxZoom: 18, attribution: 'NASA GPM IMERG · <a href="https://earthdata.nasa.gov/gibs">GIBS</a>' }).addTo(M.map);
  M.imerg.on("tileerror", () => { $("radarNote").textContent = "NASA no entregó la imagen de lluvia por satélite ahora."; });
  $("radarNote").textContent = "Lluvia estimada por satélite (NASA IMERG) · última imagen disponible, con unas 4–8 h de demora · cubre todo el país, también donde no hay radar";
}
