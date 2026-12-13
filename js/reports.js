// MAPA CIUDADANO DE EMERGENCIAS
// Arquitectura sin servidor propio:
//  · Reportes del usuario: se guardan SOLO en este dispositivo (localStorage) con estado "Reportado · no verificado"
//    y se pueden compartir (WhatsApp / menú del sistema). La app no afirma que se hayan publicado para otros.
//  · Capa verificada: eventos naturales abiertos de NASA EONET en la región (https://eonet.gsfc.nasa.gov/docs/v3).
// Para que los reportes sean colectivos hace falta un servicio de almacenamiento + moderación (ver README).
import { whenVisible, loadScript, loadStyle } from "./loader.js";

const $ = id => document.getElementById(id);
const LS = "climapy:reports";
export const CATEGORIES = {
  flood: ["🌊", "Calle inundada"], tree: ["🌳", "Árbol caído"], road: ["🚧", "Camino bloqueado"], power: ["⚡", "Sin electricidad"],
  storm: ["⛈️", "Daños por tormenta"], creek: ["🏞️", "Desborde de arroyo"], slide: ["⛰️", "Deslizamiento"], infra: ["🏚️", "Daño en infraestructura"], other: ["❗", "Otro"]
};
export const STATES = { reported: "Reportado", pending: "Pendiente de verificación", confirmed: "Confirmado", resolved: "Resuelto", discarded: "Descartado" };
const M = { map: null, layer: null, pick: null, pickMarker: null, photo: null, place: null };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const all = () => { try { return JSON.parse(localStorage.getItem(LS) || "[]"); } catch (_) { return []; } };
const save = list => { try { localStorage.setItem(LS, JSON.stringify(list)); return true; } catch (_) { return false; } };

function compress(file) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, 720 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.62));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Imagen inválida")); };
    img.src = url;
  });
}

function draw() {
  const L = window.L;
  if (!M.map || !L) return;
  M.layer.clearLayers();
  const list = all();
  list.filter(r => r.state !== "discarded").forEach(r => {
    const c = CATEGORIES[r.cat] || CATEGORIES.other;
    L.marker([r.lat, r.lon], { icon: L.divIcon({ className: "", html: `<div class="rp-pin ${r.state}">${c[0]}</div>`, iconSize: [0, 0] }) })
      .bindPopup(`<b>${c[1]}</b><br>${esc(r.desc)}<br><small>${new Date(r.at).toLocaleString("es-PY")} · ${STATES[r.state]} · solo en este dispositivo</small>${r.photo ? `<br><img src="${r.photo}" style="max-width:180px;border-radius:8px;margin-top:6px">` : ""}`)
      .addTo(M.layer);
  });
  (M.eonet || []).forEach(ev => {
    const g = ev.geometry[ev.geometry.length - 1];
    if (!g || g.type !== "Point") return;
    L.circleMarker([g.coordinates[1], g.coordinates[0]], { radius: 7, color: "#ff9b6a", weight: 2, fillOpacity: 0.6 })
      .bindPopup(`<b>${esc(ev.title)}</b><br><small>Confirmado por NASA EONET · ${new Date(g.date).toLocaleDateString("es-PY")}</small>`).addTo(M.layer);
  });
  renderList(list);
}

function renderList(list) {
  $("rpList").innerHTML = list.length ? list.slice().reverse().map(r => {
    const c = CATEGORIES[r.cat] || CATEGORIES.other;
    return `<div class="rp-item"><span class="hp-ico">${c[0]}</span><div class="hp-main"><b>${c[1]}</b><small>${esc(r.desc)}</small><small class="hp-src">${new Date(r.at).toLocaleString("es-PY")} · <span class="rp-st ${r.state}">${STATES[r.state]}</span> · guardado solo en este dispositivo</small></div>
      <div class="hp-act"><select data-st="${r.id}" aria-label="Estado">${["reported", "resolved", "discarded"].map(s => `<option value="${s}"${s === r.state ? " selected" : ""}>${STATES[s]}</option>`).join("")}</select><button class="hp-btn" data-share-rp="${r.id}">Compartir</button><button class="hp-btn" data-del="${r.id}">Borrar</button></div></div>`;
  }).join("") : '<div class="al-empty">Todavía no hiciste reportes en este dispositivo.</div>';
  $("eoList").innerHTML = (M.eonet || []).length ? M.eonet.slice(0, 8).map(ev => `<li>🔥 <b>${esc(ev.title)}</b> <small>${esc(ev.categories.map(c => c.title).join(", "))} · ${new Date(ev.geometry[ev.geometry.length - 1].date).toLocaleDateString("es-PY")}</small></li>`).join("") : "<li class=\"muted\">Sin eventos naturales abiertos de NASA EONET en la región.</li>";
}

function setPick(lat, lon, label) {
  M.pick = { lat, lon };
  $("rpWhere").textContent = label || `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  if (M.map) {
    if (M.pickMarker) M.map.removeLayer(M.pickMarker);
    M.pickMarker = window.L.marker([lat, lon]).addTo(M.map);
  }
}

async function loadEonet() {
  try {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 15000);
    const r = await fetch("https://eonet.gsfc.nasa.gov/api/v3/events?" + new URLSearchParams({ status: "open", bbox: "-63,-19,-54,-28", limit: "40" }), { signal: c.signal });
    clearTimeout(t);
    const j = await r.json();
    M.eonet = (j.events || []).filter(ev => ev.geometry && ev.geometry.length && Date.now() - Date.parse(ev.geometry[ev.geometry.length - 1].date) < 30 * 864e5);
    document.dispatchEvent(new CustomEvent("climapy:eonet", { detail: M.eonet }));
  } catch (e) { M.eonet = []; console.warn("EONET:", e); }
  draw();
}

async function start() {
  loadStyle("https://unpkg.com/leaflet@1.9.4/dist/leaflet.css");
  try { await loadScript("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"); }
  catch (_) { $("rpMap").innerHTML = '<div class="map-fallback">Mapa no disponible. Podés reportar igual usando tu ubicación.</div>'; }
  const L = window.L;
  if (L) {
    M.map = L.map("rpMap", { scrollWheelZoom: false, zoomControl: false, tap: false }).setView(M.place ? [M.place.lat, M.place.lon] : [-25.3, -57.6], 11);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, className: "tiles-dark", attribution: "&copy; OpenStreetMap" }).addTo(M.map);
    M.layer = L.layerGroup().addTo(M.map);
    M.map.on("click", e => setPick(e.latlng.lat, e.latlng.lng));
  }
  draw();
  loadEonet();
}

function init() {
  if (!$("reportes")) return;
  $("rpCat").innerHTML = Object.entries(CATEGORIES).map(([k, c]) => `<option value="${k}">${c[0]} ${c[1]}</option>`).join("");
  try { M.place = JSON.parse(localStorage.getItem("climapy:place") || "null"); } catch (_) {}
  document.addEventListener("climapy:place", e => { M.place = e.detail; if (M.map) M.map.setView([M.place.lat, M.place.lon], 11); });
  $("rpGps").addEventListener("click", () => {
    if (!navigator.geolocation) return;
    $("rpWhere").textContent = "Obteniendo ubicación…";
    navigator.geolocation.getCurrentPosition(p => { setPick(p.coords.latitude, p.coords.longitude, "Mi ubicación actual"); if (M.map) M.map.setView([p.coords.latitude, p.coords.longitude], 15); },
      () => { $("rpWhere").textContent = "No se pudo obtener la ubicación. Tocá el mapa."; }, { enableHighAccuracy: true, timeout: 12000 });
  });
  $("rpPhoto").addEventListener("change", async e => {
    const f = e.target.files[0];
    M.photo = null;
    if (f) try { M.photo = await compress(f); $("rpPhotoInfo").textContent = "Foto lista (" + Math.round(M.photo.length / 1365) + " KB)"; } catch (_) { $("rpPhotoInfo").textContent = "No se pudo leer la foto"; }
  });
  $("rpForm").addEventListener("submit", e => {
    e.preventDefault();
    const desc = $("rpDesc").value.trim();
    if (!M.pick) { $("rpMsg").textContent = "Elegí la ubicación: tocá el mapa o usá tu GPS."; return; }
    if (desc.length < 5) { $("rpMsg").textContent = "Describí brevemente la situación."; return; }
    const r = { id: Date.now().toString(36), cat: $("rpCat").value, desc: desc.slice(0, 400), lat: M.pick.lat, lon: M.pick.lon, at: Date.now(), state: "reported", photo: M.photo };
    const list = all(); list.push(r);
    if (!save(list)) { r.photo = null; list[list.length - 1] = r; save(list); }
    $("rpForm").reset(); M.photo = null; $("rpPhotoInfo").textContent = "";
    $("rpMsg").textContent = "Guardado en tu dispositivo como «Reportado (no verificado)». Para que otros lo vean, compartilo o avisá al 911 si hay peligro.";
    draw();
  });
  document.addEventListener("change", e => {
    const s = e.target.closest("[data-st]"); if (!s) return;
    const list = all(); const r = list.find(x => x.id === s.dataset.st); if (r) { r.state = s.value; save(list); draw(); }
  });
  document.addEventListener("click", e => {
    const d = e.target.closest("[data-del]");
    if (d) { save(all().filter(x => x.id !== d.dataset.del)); draw(); return; }
    const sh = e.target.closest("[data-share-rp]");
    if (sh) {
      const r = all().find(x => x.id === sh.dataset.shareRp); if (!r) return;
      const c = CATEGORIES[r.cat] || CATEGORIES.other;
      const text = `${c[0]} ${c[1]} (reporte ciudadano NO verificado)\n${r.desc}\n📍 https://www.openstreetmap.org/?mlat=${r.lat.toFixed(5)}&mlon=${r.lon.toFixed(5)}#map=17/${r.lat.toFixed(5)}/${r.lon.toFixed(5)}\n🕒 ${new Date(r.at).toLocaleString("es-PY")}\nVía CLIMA PY`;
      if (navigator.share) navigator.share({ text }).catch(() => {}); else window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
    }
  });
  renderList(all());
  whenVisible($("reportes"), start, "300px");
}

try { init(); } catch (e) { console.error("Mapa ciudadano desactivado:", e); }
