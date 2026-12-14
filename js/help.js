// CENTROS DE AYUDA + RED SOLIDARIA
// Fuente de lugares: OpenStreetMap (datos abiertos, ODbL) vía Overpass API — https://wiki.openstreetmap.org/wiki/Overpass_API
// Cada lugar muestra la fecha de su última edición en OSM. No se inventan refugios ni contactos:
// solo aparece lo que existe cargado en OpenStreetMap; lo que falta se indica como tal.
// Red Solidaria: sin servidor propio no se guardan pedidos en ningún lado. La app arma el mensaje
// y lo comparte por WhatsApp u otra app elegida por la persona. Nada se simula como "enviado".
import { whenVisible, loadScript, loadStyle } from "./loader.js";
import { centersFor, waNumber, telNumber, EMERGENCY, CHECKED, SUGGEST_URL } from "./centers.js";

const $ = id => document.getElementById(id);
const ENDPOINTS = ["https://overpass-api.de/api/interpreter", "/proxy/overpass", "https://overpass.private.coffee/api/interpreter"];
const CATS = {
  hospital: { label: "Hospitales", one: "Hospital", q: '["amenity"="hospital"]', q2: '["healthcare"="hospital"]', ico: "🏥", g: "hospital" },
  clinic: { label: "Centros de salud", one: "Centro de salud", q: '["amenity"~"^(clinic|doctors)$"]', q2: '["healthcare"~"^(clinic|centre|doctor)$"]', ico: "🩺", g: "centro de salud" },
  pharmacy: { label: "Farmacias", one: "Farmacia", q: '["amenity"="pharmacy"]', ico: "💊", g: "farmacia" },
  fire: { label: "Bomberos", one: "Cuartel de bomberos", q: '["amenity"="fire_station"]', ico: "🚒", g: "bomberos" },
  police: { label: "Comisarías", one: "Comisaría", q: '["amenity"="police"]', ico: "🚓", g: "comisaría" },
  shelter: { label: "Refugios / evacuación", one: "Refugio / punto de evacuación", q: '["social_facility"~"shelter"]', q2: '["emergency"="assembly_point"]', ico: "🏠", g: "refugio" },
  water: { label: "Agua potable", one: "Punto de agua potable", q: '["amenity"="drinking_water"]', ico: "💧", g: "agua potable" },
  vet: { label: "Veterinarias", one: "Veterinaria", q: '["amenity"="veterinary"]', ico: "🐾", g: "veterinaria" }
};
const POIS_URL = "https://raw.githubusercontent.com/loretengo7-tech/climaxpy/data/pois.json";
let poisP = null;
// Archivo semanal con todos los lugares de Paraguay (GitHub Actions + Geofabrik). Rápido y sin depender de Overpass.
function pois() {
  if (!poisP) poisP = (async () => {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 20000);
    try { const r = await fetch(POIS_URL, { signal: c.signal }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
    finally { clearTimeout(t); }
  })().catch(e => { poisP = null; throw e; });
  return poisP;
}
function fromFile(j, cat, rad) {
  const rows = (j.cats && j.cats[cat]) || [];
  return rows.map(r => ({ lat: r[0], lon: r[1], ts: /^\d{9,}$/.test(r[8]) ? r[8] * 1000 : r[8] || null, id: r[9],
    t: { name: r[2] || undefined, phone: r[3] || undefined, "addr:street": r[4] || undefined, opening_hours: r[5] || undefined, emergency: r[6] ? "yes" : undefined, "contact:whatsapp": r[7] || undefined } }))
    .filter(e => km(H.place.lat, H.place.lon, e.lat, e.lon) * 1000 <= rad);
}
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
  let radius = H.cat === "water" || H.cat === "pharmacy" || H.cat === "vet" ? 8000 : 20000;
  const key = "v3" + H.cat + H.place.lat.toFixed(2) + H.place.lon.toFixed(2);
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
      let file = null;
      try { file = await pois(); } catch (_) { /* si el archivo no está, se consulta Overpass */ }
      if (file && file.cats && file.cats[H.cat]) {
        els = fromFile(file, H.cat, radius);
        if (!els.length) { radius = 60000; els = fromFile(file, H.cat, radius); }
        H.fileDate = file.updated;
      } else {
        H.fileDate = null;
        els = await ask(radius);
        if (!els.length && my === H.req) { radius = 60000; st.textContent = "Ampliando búsqueda a 60 km…"; els = await ask(radius); }
      }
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
  H.near = els.map(e => ({ ...e, d: km(H.place.lat, H.place.lon, e.lat, e.lon) })).filter(e => e.d < 30);
  els = els.map(e => ({ ...e, d: km(H.place.lat, H.place.lon, e.lat, e.lon) })).sort((a, b) => a.d - b.d);
  st.dataset.kind = els.length ? "ok" : "warn";
  const far = els.length ? Math.max(radius / 1000, Math.ceil(els[els.length - 1].d)) : radius / 1000;
  st.textContent = `${els.length} lugar(es) a menos de ${far} km` + (H.fileDate ? ` · OSM al ${new Date(H.fileDate).toLocaleDateString("es-PY")}` : "");
  const gUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cat.g + " cerca de " + H.place.lat.toFixed(4) + "," + H.place.lon.toFixed(4))}`;
  const gBtn = `<a class="hp-btn hp-google" target="_blank" rel="noopener noreferrer" href="${gUrl}">Buscar ${esc(cat.label.toLowerCase())} en Google Maps ↗</a>`;
  $("hpList").innerHTML = `<div class="hp-gbar">${gBtn}<small>Abre Google Maps con datos actualizados de Google (fuera de esta app).</small></div>` + (els.length ? els.slice(0, 25).map(e => {
    const t = e.t, phone = t.phone || t["contact:phone"] || t["emergency:phone"];
    const addr = [t["addr:street"], t["addr:housenumber"], t["addr:city"]].filter(Boolean).join(" ");
    return `<div class="hp-item">
      <span class="hp-ico">${cat.ico}</span>
      <div class="hp-main"><b>${esc(t.name || (cat.one || cat.label) + " sin nombre en OSM")}</b>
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
    window.addEventListener("resize", () => { if (H.fitLater && H.map.getContainer().offsetWidth) { H.map.invalidateSize(); H.map.fitBounds(H.fitLater, { padding: [30, 30], maxZoom: 14 }); H.fitLater = null; } });
  }
  H.layer.clearLayers();
  L.marker([H.place.lat, H.place.lon], { icon: L.divIcon({ className: "me-icon", html: '<div class="me-pin"><span></span></div>', iconSize: [0, 0] }) }).addTo(H.layer);
  els.forEach(e => L.marker([e.lat, e.lon], { icon: L.divIcon({ className: "", html: `<div class="hp-pin">${cat.ico}</div>`, iconSize: [0, 0] }) }).bindTooltip(esc(e.t.name || cat.label)).addTo(H.layer));
  const pts = [[H.place.lat, H.place.lon], ...els.slice(0, 10).map(e => [e.lat, e.lon])];
  if (H.map.getContainer().offsetWidth) H.map.fitBounds(pts, { padding: [30, 30], maxZoom: 14 });
  else { H.map.setView(pts[0], 13, { animate: false }); H.fitLater = pts; } // se ajusta al abrir la pestaña Ayuda
}

// ---------- Red Solidaria ----------
// El mensaje se arma acá y lo envía la PERSONA desde su WhatsApp/teléfono: no hay servidor intermedio
// y nada se marca como "enviado". Los destinos salen del directorio verificado (centers.js) y de
// lugares cercanos de OpenStreetMap que tengan un WhatsApp cargado.
const clean = s => String(s || "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();

function destinations(modo, tipo, text) {
  const enc = encodeURIComponent(text);
  const rows = centersFor(modo, tipo).map(c => {
    const wa = c.whatsapp && waNumber(c.whatsapp);
    const tels = c.phones.map(p => { const t = telNumber(p.n); return t ? `<a class="hp-btn" href="tel:${t}" title="${esc(p.label)}">📞 ${esc(p.n)}</a>` : ""; }).join("");
    return `<div class="hp-item rs-to">
      <span class="hp-ico">${c.id === "sen" ? "🛟" : "➕"}</span>
      <div class="hp-main"><b>${esc(c.name)}</b><small>${esc(c.area)} · ${esc(c.note)}</small>
        <small class="hp-src">Contacto publicado por la institución · fuente: ${esc(c.source)} · verificado ${CHECKED}</small>
        ${c.phones.map(p => `<small class="muted">${esc(p.n)}: ${esc(p.label)}</small>`).join("")}</div>
      <div class="hp-act">${wa ? `<a class="hp-btn hp-wa" target="_blank" rel="noopener noreferrer" data-to="${esc(c.id)}" href="https://wa.me/${wa}?text=${enc}">Enviar por WhatsApp</a>` : ""}${tels}<a class="hp-btn" target="_blank" rel="noopener noreferrer" href="${esc(c.url)}">Web ↗</a></div>
    </div>`;
  });
  const near = (H.near || []).filter(e => waNumber(e.t["contact:whatsapp"] || e.t.whatsapp)).slice(0, 5).map(e => {
    const wa = waNumber(e.t["contact:whatsapp"] || e.t.whatsapp);
    return `<div class="hp-item rs-to"><span class="hp-ico">📍</span><div class="hp-main"><b>${esc(e.t.name || "Lugar cercano")}</b>
      <small>${e.d.toFixed(1)} km · WhatsApp cargado en OpenStreetMap (no verificado por CLIMA PY)</small></div>
      <div class="hp-act"><a class="hp-btn hp-wa" target="_blank" rel="noopener noreferrer" href="https://wa.me/${wa}?text=${enc}">Enviar por WhatsApp</a></div></div>`;
  });
  const emerg = modo === "necesito" ? `<div class="rs-emerg"><b>¿Hay peligro inmediato para personas?</b> Llamá ya: ${EMERGENCY.map(x => `<a class="hp-btn" href="tel:${x.n}">${x.n} · ${esc(x.label)}</a>`).join(" ")}</div>` : "";
  const none = rows.length || near.length ? "" : `<div class="al-empty">Todavía no tenemos un centro verificado que reciba «${esc(tipo)}» por mensaje. Compartilo con vecinos, tu parroquia o comisión vecinal.</div>`;
  const body = encodeURIComponent(`Nombre del centro:\nCiudad / zona que cubre:\nTipo de ayuda que recibe o da:\nWhatsApp / teléfono:\nPágina oficial donde está publicado ese contacto (obligatorio):\n`);
  const suggest = `<small class="muted">¿Conocés un centro que falte? <a target="_blank" rel="noopener noreferrer" href="${SUGGEST_URL}?title=${encodeURIComponent("Sumar centro de ayuda")}&body=${body}">Proponelo</a> (solo lo agregamos si el contacto está publicado por la propia institución).</small>`;
  const oldDays = (Date.now() - Date.parse(CHECKED)) / 864e5;
  const stale = oldDays > 180 ? `<div class="stale-note">⚠️ Estos contactos se verificaron hace más de 6 meses (${CHECKED}). Confirmá antes de enviar.</div>` : "";
  return `${emerg}${stale}<b class="rs-to-t">Enviar a centros que reciben esto</b>${rows.join("")}${near.join("")}${none}${suggest}`;
}

function solidarity() {
  const f = $("rsForm");
  f.addEventListener("submit", e => {
    e.preventDefault();
    const fd = new FormData(f);
    const tipo = clean(fd.get("tipo")), qty = clean(fd.get("detalle")), zona = clean(fd.get("zona")) || (H.place ? H.place.name : "");
    const contacto = clean(fd.get("contacto"));
    if (!qty || !zona) { $("rsMsg").textContent = "Completá qué se necesita y la zona."; return; }
    const modo = fd.get("modo") === "ofrezco" ? "ofrezco" : "necesito";
    const kind = modo === "ofrezco" ? "OFREZCO AYUDA / DONACIÓN" : "NECESITO AYUDA";
    const gps = H.place && H.place.lat ? `\nUbicación aproximada: https://maps.google.com/?q=${H.place.lat.toFixed(4)},${H.place.lon.toFixed(4)}` : "";
    const text = `🤝 RED SOLIDARIA · ${kind}\nTipo: ${tipo}\nDetalle: ${qty}\nZona: ${zona}${gps}${contacto ? "\nContacto: " + contacto : ""}\n\n(Mensaje preparado con CLIMA PY · climaxpy.netlify.app)`;
    $("rsPreview").textContent = text;
    $("rsShare").hidden = false;
    $("rsShare").textContent = "Compartir con vecinos / grupos…";
    $("rsShare").onclick = () => {
      if (navigator.share) navigator.share({ text }).catch(() => {});
      else window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
    };
    $("rsWa").href = "https://wa.me/?text=" + encodeURIComponent(text);
    $("rsWa").textContent = "WhatsApp (elegir contacto)";
    $("rsWa").hidden = false;
    $("rsTo").innerHTML = destinations(modo, tipo, text);
    $("rsTo").hidden = false;
    $("rsMsg").textContent = "Mensaje listo. Todavía NO se envió: al tocar un botón se abre tu WhatsApp con el texto y lo enviás vos.";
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
    loadStyle("/vendor/leaflet/leaflet.css");
    try { await loadScript("/vendor/leaflet/leaflet.js"); } catch (_) { $("hpMap").hidden = true; }
    load();
  }, "300px");
}

try { init(); } catch (e) { console.error("Ayuda desactivada:", e); }
