// MODO EMERGENCIA (funciona sin conexión)
// · La app completa queda guardada por el service worker y abre aunque no haya internet.
// · Muestra lo último que se guardó en ESTE dispositivo: pronóstico, alertas y centros de ayuda cercanos,
//   siempre con la fecha y hora en que se guardó. Nada se inventa ni se actualiza sin red.
// · Números de emergencia y guías básicas: texto fijo incluido en la app.
// · "Estoy bien": arma un mensaje (con ubicación solo si la persona la autoriza) y lo comparte por la
//   app que elija. No se envía nada automáticamente.
import { $, num, esc, fmtAt, onPlace } from "./xutil.js";
import { wmo } from "./weather.js";

const X = { place: null };
const NUMS = [
  ["911", "Emergencias (Sistema 911: policía, ambulancia, rescate)"],
  ["132", "Bomberos Voluntarios"],
  ["141", "SEME · Emergencias médicas"],
  ["160", "ANDE · Cortes de luz y cables caídos (WhatsApp 0962 160 160)"]
];
const CATN = { hospital: "Hospital", clinic: "Centro de salud", pharmacy: "Farmacia", fire: "Bomberos", police: "Comisaría", shelter: "Refugio", water: "Agua potable" };
const GUIDES = [
  ["Tormenta fuerte", ["Entrá a un lugar cerrado y alejate de ventanas.", "No te refugies bajo árboles ni cerca de postes o cables.", "Desenchufá aparatos; no uses el teléfono con cable.", "Si manejás, no cruces calles inundadas: 30 cm de agua en movimiento pueden arrastrar un auto."]],
  ["Inundación", ["Tené listos documentos, medicamentos, agua, linterna y cargador.", "Cortá la luz desde la llave general si el agua se acerca a los enchufes.", "Subí a un lugar alto; no camines por agua que corre.", "Seguí las indicaciones de la SEN y del municipio para evacuar."]],
  ["Ola de calor", ["Tomá agua seguido aunque no tengas sed.", "Evitá el sol y el esfuerzo entre las 11 y las 17 h.", "Cuidá a bebés, personas mayores y mascotas: nunca los dejes en un auto.", "Mareo, confusión o piel muy caliente y seca: llamá al 141 o al 911."]],
  ["Humo de quemas", ["Cerrá puertas y ventanas.", "Usá barbijo N95/KN95 si tenés que salir (el de tela no filtra humo).", "Personas con asma: tené a mano su medicación.", "Si ves un incendio, llamá al 132."]]
];

function lastForecast() {
  if (!X.place) return null;
  try {
    const raw = localStorage.getItem("climapy:fc:" + X.place.lat.toFixed(3) + "," + X.place.lon.toFixed(3));
    return raw ? JSON.parse(raw) : null;
  } catch (_) { return null; }
}
function lastHelp() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith("climapy:help:v2")) continue;
      const c = JSON.parse(localStorage.getItem(k));
      if (!c || !c.els) continue;
      if (X.place && !k.endsWith(X.place.lat.toFixed(2) + X.place.lon.toFixed(2))) continue;
      out.push({ cat: k.slice(15).replace(/-?\d.*$/, ""), at: c.at, els: c.els });
    }
  } catch (_) {}
  return out;
}

function render() {
  const fc = lastForecast();
  const fcHtml = fc && fc.data && fc.data.daily ? (() => {
    const d = fc.data.daily;
    return `<div class="em-fc">${d.time.slice(0, 3).map((t, i) => {
      const w = wmo(d.weather_code[i]);
      return `<div><small>${new Date(t * 1000).toLocaleDateString("es-PY", { weekday: "short", day: "numeric", timeZone: fc.data.timezone || "America/Asuncion" })}</small><b>${num(d.temperature_2m_max[i]) ? Math.round(d.temperature_2m_max[i]) : "–"}° / ${num(d.temperature_2m_min[i]) ? Math.round(d.temperature_2m_min[i]) : "–"}°</b><small>${esc(w && w.text || "")}${num(d.precipitation_sum[i]) ? " · " + d.precipitation_sum[i].toFixed(0) + " mm" : ""}</small></div>`;
    }).join("")}</div><small class="em-at">Pronóstico guardado el ${esc(fmtAt(fc.at))}${Date.now() - fc.at > 6 * 3600e3 ? " · <b>puede estar desactualizado</b>" : ""}</small>`;
  })() : '<div class="al-empty">Todavía no hay un pronóstico guardado para este lugar en este dispositivo.</div>';

  const help = lastHelp();
  const near = help.flatMap(h => h.els.map(e => ({ ...e, cat: h.cat, at: h.at })))
    .map(e => ({ ...e, d: X.place ? Math.hypot((e.lat - X.place.lat) * 111, (e.lon - X.place.lon) * 101) : 0 }))
    .sort((a, b) => a.d - b.d).slice(0, 8);
  const helpHtml = near.length ? near.map(e => {
    const ph = e.t.phone || e.t["contact:phone"] || e.t["emergency:phone"];
    return `<div class="em-place"><b>${esc(e.t.name || CATN[e.cat] || e.cat)}</b><small>~${e.d.toFixed(1)} km${ph ? ` · <a href="tel:${esc(ph.replace(/[^\d+]/g, ""))}">${esc(ph)}</a>` : ""}</small></div>`;
  }).join("") + `<small class="em-at">Lista de OpenStreetMap guardada en este dispositivo. Abrí "Ayuda" con conexión para actualizarla.</small>`
    : '<div class="al-empty">Abrí la sección "Ayuda" con conexión y los lugares cercanos quedan guardados para usarlos sin internet.</div>';

  let alertHtml = "";
  try {
    const hist = JSON.parse(localStorage.getItem("climapy:alert-history") || "[]");
    const last = hist.slice(0, 3);
    if (last.length) alertHtml = `<div class="em-alerts"><h4>Últimas alertas vistas</h4>${last.map(a => `<small>• ${a.kind === "official" ? "Oficial" : "Estimado"}: ${esc(a.title || "")}${a.place ? " · " + esc(a.place) : ""}${a.from ? " · " + esc(fmtAt(a.from)) : ""}</small>`).join("")}</div>`;
  } catch (_) {}

  $("emFc").innerHTML = fcHtml + alertHtml;
  $("emHelp").innerHTML = helpHtml;
}

function shareOk(withLoc) {
  const send = loc => {
    const txt = "Estoy bien 👍" + (loc ? `\nMi ubicación: https://maps.google.com/?q=${loc.lat.toFixed(5)},${loc.lon.toFixed(5)}` : "") + "\n(enviado desde CLIMA PY · " + new Date().toLocaleString("es-PY", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" }) + ")";
    if (navigator.share) navigator.share({ text: txt }).catch(() => {});
    else window.open("https://wa.me/?text=" + encodeURIComponent(txt), "_blank", "noopener");
  };
  if (!withLoc || !navigator.geolocation) return send(null);
  $("emOkLoc").disabled = true;
  navigator.geolocation.getCurrentPosition(
    p => { $("emOkLoc").disabled = false; send({ lat: p.coords.latitude, lon: p.coords.longitude }); },
    () => { $("emOkLoc").disabled = false; send(null); },
    { timeout: 10000, maximumAge: 300000 }
  );
}

function netState() {
  const off = navigator.onLine === false;
  document.body.classList.toggle("is-offline", off);
  const bar = $("offBar");
  if (bar) bar.hidden = !off;
  if (off) render();
}

function init() {
  if (!$("emergencia")) return;
  $("emNums").innerHTML = NUMS.map(([n, l]) => `<a class="em-num" href="tel:${n}"><b>${n}</b><span>${esc(l)}</span></a>`).join("");
  $("emGuides").innerHTML = GUIDES.map(([t, items]) => `<details class="em-guide"><summary>${esc(t)}</summary><ul>${items.map(i => `<li>${esc(i)}</li>`).join("")}</ul></details>`).join("");
  $("emOk").onclick = () => shareOk(false);
  $("emOkLoc").onclick = () => shareOk(true);
  onPlace(p => { X.place = p; render(); });
  render();
  window.addEventListener("online", netState);
  window.addEventListener("offline", netState);
  netState();
  // Redibuja cuando llegan datos nuevos (pronóstico/modelos, alertas) y cada vez que se abre la sección.
  ["climapy:models", "climapy:alerts"].forEach(ev => document.addEventListener(ev, () => setTimeout(render, 300)));
  if ("IntersectionObserver" in window) new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) render(); }).observe($("emergencia"));
  // Actualiza lo guardado cuando otros módulos terminan de cargar.
  setInterval(() => { if (!document.hidden) render(); }, 60e3);
}
try { init(); } catch (e) { console.warn("CLIMA PY · emergency", e); }
