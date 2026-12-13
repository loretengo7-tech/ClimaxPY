// CENTROS DE AYUDA + RED SOLIDARIA
// Fuente de lugares: OpenStreetMap (datos abiertos, ODbL) vía Overpass API — https://wiki.openstreetmap.org/wiki/Overpass_API
// Cada lugar muestra la fecha de su última edición en OSM. No se inventan refugios ni contactos:
// solo aparece lo que existe cargado en OpenStreetMap; lo que falta se indica como tal.
// Red Solidaria: sin servidor propio no se guardan pedidos en ningún lado. La app arma el mensaje
// y lo comparte por WhatsApp u otra app elegida por la persona. Nada se simula como "enviado".
import { whenVisible, loadScript, loadStyle } from "./loader.js";

const $ = id => document.getElementById(id);
const ENDPOINTS = ["https://overpass-api.de/api/interpreter", "/proxy/overpass", "https://overpass.private.coffee/api/interpreter"];
const CATS = {
  hospital: { label: "Hospitales", q: '["amenity"="hospital"]', q2: '["healthcare"="hospital"]', ico: "🏥", g: "hospital" },
  clinic: { label: "Centros de salud", q: '["amenity"~"^(clinic|doctors)$"]', q2: '["healthcare"~"^(clinic|centre|doctor)$"]', ico: "🩺", g: "centro de salud" },
  pharmacy: { label: "Farmacias", q: '["amenity"="pharmacy"]', ico: "💊", g: "farmacia" },
  fire: { label: "Bomberos", q: '["amenity"="fire_station"]', ico: "🚒", g: "bomberos" },
  police: { label: "Comisarías", q: '["amenity"="police"]', ico: "🚓", g: "comisaría" },
  shelter: { label: "Refugios / evacuación", q: '["social_facility"~"shelter"]', q2: '["emergency"="assembly_point"]', ico: "🏠", g: "refugio" },
  water: { label: "Agua potable", q: '["amenity"="drinking_water"]', ico: "💧", g: "agua potable" }
};
const H = { place: null, cat: "hospital", cache: {}, req: 0, map: null, layer: null };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function km(a, b, c, d) { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); }

async function overpass(query) {
  let last;
  for (const ep of ENDPOINTS) {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 25000);
    try {
      const r = await fetch(ep, { method: "POST", body: "data=" + encodeURIComponent(query), headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: c.signal });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      // Overpass a veces responde 200 con "remark" (timeout / sobrecarga) y sin elementos: es un error, no "0 lugares".
      if (j.remark && !(j.elements || []).length) throw new Error(j.remark);
      return j;
    } catch (e) { last = e; } finally { clearTimeout(t); }
  }
  throw last;
}

async function load() {
  if (!H.place) return;
  const my = ++H.req, cat = CATS[H.cat];
  let radius = H.cat === "water" || H.cat === "pharmacy" ? 5000 : 20000;
  const key = "v2" + H.cat + H.place.lat.toFixed(2) + H.place.lon.toFixed(2);
  const st = $("hpState");
  document.querySelectorAll("[data-hcat]").forEach(b => b.classList.toggle("active", b.dataset.hcat === H.cat));
  let els = H.cache[key];
  if (!els) {
    try { const c = JSON.parse(localStorage.getItem("climapy:help:" + key) || "null"); if (c && Date.now() - c.at < 7 * 864e5) els = c.els; } catch (_) {}
  }
  if (!els) {
    st.dataset.kind = "loading"; st.textContent = "Buscando en OpenStreetMap…";
    $("hpList").innerHTML = '<div class="pp-wait"><span class="spinner"></span> Buscando cerca de ' + esc(H.place.name) + "…</div>";
    const ask = async rad => {
      const around = `(around:${rad},${H.place.lat},${H.place.lon})`;
      const q = `[out:json][timeout:25];(nwr${cat.q}${around};${cat.q2 ? `nwr${cat.q2}${around};` : ""});out center meta 60;`;
      const j = await overpass(q);
      return (j.elements || []).map(e => ({
        lat: e.lat || (e.center && e.center.lat), lon: e.lon || (e.center && e.center.lon), t: e.tags || {}, ts: e.timestamp, id: e.type + "/" + e.id
      })).filter(e => e.lat);
    };
    try {
      els = await ask(radius);
      if (!els.length && my === H.req) { radius = 60000; st.textContent = "Ampliando búsqueda a 60 km…"; els = await ask(radius); }
      if (els.length) {
        H.cache[key] = els;
        try { localStorage.setItem("climapy:help:" + key, JSON.stringify({ at: Date.now(), els })); } catch (_) {}
      }
    } catch (e) {
      if (my !== H.req) return;
      st.dataset.kind = "error"; st.textContent = "OpenStreetMap no respondió";
      $("hpList").innerHTML = '<div class="al-empty">No se pudo consultar ahora. <button class="link" id="hpRetry">Reintentar</button> · En emergencia llamá al <a href="tel:911">911</a>.</div>';
      $("hpRetry").onclick = load;
      $("hpList").insertAdjacentHTML("afterbegin", `<div class="hp-gbar"><a class="hp-btn hp-google" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cat.g + " cerca de " + H.place.lat.toFixed(4) + "," + H.place.lon.toFixed(4))}">Buscar en Google Maps ↗</a></div>`);
      return;
    }
  }
  if (my !== H.req) return;
  els = els.map(e => ({ ...e, d: km(H.place.lat, H.place.lon, e.lat, e.lon) })).sort((a, b) => a.d - b.d);
  st.dataset.kind = els.length ? "ok" : "warn";
  const far = els.length ? Math.max(radius / 1000, Math.ceil(els[els.length - 1].d)) : radius / 1000;
  st.textContent = `${els.length} lugar(es) a menos de ${far} km`;
  const gUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cat.g + " cerca de " + H.place.lat.toFixed(4) + "," + H.place.lon.toFixed(4))}`;
  const gBtn = `<a class="hp-btn hp-google" target="_blank" rel="noopener noreferrer" href="${gUrl}">Buscar ${esc(cat.label.toLowerCase())} en Google Maps ↗</a>`;
  $("hpList").innerHTML = `<div class="hp-gbar">${gBtn}<small>Abre Google Maps con datos actualizados de Google (fuera de esta app).</small></div>` + (els.length ? els.slice(0, 25).map(e => {
    const t = e.t, phone = t.phone || t["contact:phone"] || t["emergency:phone"];
    const addr = [t["addr:street"], t["addr:housenumber"], t["addr:city"]].filter(Boolean).join(" ");
    return `<div class="hp-item">
      <span class="hp-ico">${cat.ico}</span>
      <div class="hp-main"><b>${esc(t.name || cat.label.replace(/s$/, "") + " sin nombre en OSM")}</b>
        <small>${e.d.toFixed(1)} km${addr ? " · " + esc(addr) : ""}${t.opening_hours ? " · Horario: " + esc(t.opening_hours) : ""}${t.emergency === "yes" ? " · Urgencias" : ""}</small>
        <small class="hp-src">Dato de OpenStreetMap · editado ${e.ts ? new Date(e.ts).toLocaleDateString("es-PY") : "s/f"} · verificá antes de ir</small></div>
      <div class="hp-act">${phone ? `<a href="tel:${esc(phone.replace(/[^\d+]/g, ""))}" class="hp-btn">Llamar</a>` : ""}<a class="hp-btn" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/dir/?api=1&destination=${e.lat},${e.lon}">Cómo llegar</a></div>
    </div>`;
  }).join("") : `<div class="al-empty">No hay ${cat.label.toLowerCase()} cargados en OpenStreetMap cerca de ${esc(H.place.name)}. ${H.cat === "shelter" ? "Los refugios temporales los habilita la SEN o el municipio durante cada emergencia: consultá sus canales oficiales." : "Podés sumarlos en openstreetmap.org para ayudar a otros."}</div>`);
  drawMap(els.slice(0, 25), cat);
}

function drawMap(els, cat) {
  const L = window.L;
  if (!L) return;
  if (!H.map) {
    H.map = L.map("hpMap", { scrollWheelZoom: false, zoomControl: false, tap: false });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, className: "tiles-dark", attribution: "&copy; OpenStreetMap" }).addTo(H.map);
    H.layer = L.layerGroup().addTo(H.map);
  }
  H.layer.clearLayers();
  L.marker([H.place.lat, H.place.lon], { icon: L.divIcon({ className: "me-icon", html: '<div class="me-pin"><span></span></div>', iconSize: [0, 0] }) }).addTo(H.layer);
  els.forEach(e => L.marker([e.lat, e.lon], { icon: L.divIcon({ className: "", html: `<div class="hp-pin">${cat.ico}</div>`, iconSize: [0, 0] }) }).bindTooltip(esc(e.t.name || cat.label)).addTo(H.layer));
  const pts = [[H.place.lat, H.place.lon], ...els.slice(0, 10).map(e => [e.lat, e.lon])];
  H.map.fitBounds(pts, { padding: [30, 30], maxZoom: 14 });
}

// ---------- Red Solidaria ----------
function solidarity() {
  const f = $("rsForm");
  f.addEventListener("submit", e => {
    e.preventDefault();
    const fd = new FormData(f);
    const tipo = fd.get("tipo"), qty = fd.get("detalle").trim(), zona = fd.get("zona").trim() || (H.place ? H.place.name : "");
    const contacto = fd.get("contacto").trim();
    if (!qty || !zona) { $("rsMsg").textContent = "Completá qué se necesita y la zona."; return; }
    const kind = fd.get("modo") === "ofrezco" ? "OFREZCO AYUDA" : "NECESITO AYUDA";
    const text = `🤝 RED SOLIDARIA · ${kind}\nTipo: ${tipo}\nDetalle: ${qty}\nZona: ${zona}${contacto ? "\nContacto: " + contacto : ""}\n\n(Mensaje generado con CLIMA PY. Verificá siempre antes de enviar o recibir ayuda.)`;
    $("rsPreview").textContent = text;
    $("rsShare").hidden = false;
    $("rsShare").onclick = () => {
      if (navigator.share) navigator.share({ text }).catch(() => {});
      else window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
    };
    $("rsWa").href = "https://wa.me/?text=" + encodeURIComponent(text);
    $("rsWa").hidden = false;
    $("rsMsg").textContent = "Mensaje listo. Todavía no se envió: elegí a quién mandarlo.";
  });
}

async function init() {
  if (!$("ayuda")) return;
  $("hpCats").innerHTML = Object.entries(CATS).map(([k, c]) => `<button class="chip" data-hcat="${k}">${c.ico} ${c.label}</button>`).join("");
  $("hpCats").addEventListener("click", e => { const b = e.target.closest("[data-hcat]"); if (b) { H.cat = b.dataset.hcat; load(); } });
  document.addEventListener("climapy:place", e => { H.place = e.detail; if (H.started) load(); });
  try { H.place = JSON.parse(localStorage.getItem("climapy:place") || "null"); } catch (_) {}
  solidarity();
  whenVisible($("ayuda"), async () => {
    H.started = true;
    loadStyle("https://unpkg.com/leaflet@1.9.4/dist/leaflet.css");
    try { await loadScript("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"); } catch (_) { $("hpMap").hidden = true; }
    load();
  }, "300px");
}

try { init(); } catch (e) { console.error("Ayuda desactivada:", e); }
