// ANIMALES — avisos de mascotas perdidas, encontradas o heridas (se arma el mensaje y se envía por WhatsApp
// al rescatista verificado, o se comparte en grupos), veterinarias cercanas (OpenStreetMap) y consejos según el clima.
// No guardamos nada en servidores: el mensaje lo envía la persona desde su propio teléfono.
import { ANIMAL_RESCUE } from "./centers.js?v=2";
const $ = id => document.getElementById(id);
const clean = s => String(s || "").replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
const A = { place: null, alerts: new Set() };

const TIPS = {
  heat: ["🌡️ Calor extremo", "Agua fresca y sombra todo el día. Paseos solo temprano o de noche: el asfalto quema las patitas. Nunca los dejes en un auto cerrado, ni por un minuto. Jadeo fuerte, babeo o tambaleo = golpe de calor: mojalos con agua fresca (no helada) y andá al veterinario."],
  storm: ["⛈️ Tormentas", "Muchos perros entran en pánico con los truenos y escapan: tenelos adentro, con chapita o collar con tu número. No los dejes atados afuera ni cerca de cables o árboles."],
  rain: ["🌊 Lluvias e inundaciones", "Si tenés que evacuar, llevá a tus animales: correa, agua, comida para 3 días y sus remedios. No los dejes encerrados ni atados en zonas que se pueden inundar."],
  cold: ["🥶 Frío y heladas", "Un rincón seco y abrigado, lejos del piso frío. Cachorros, gatos y animales viejos sufren más. Si podés, dejá una manta o cartón para los animales de la calle."],
};

function msg() {
  const tipo = $("anTipo").value, esp = $("anEsp").value;
  const lines = [`🐾 *${tipo}* · ${esp}`];
  const d = clean($("anDesc").value); if (d) lines.push("Descripción: " + d);
  const z = clean($("anZona").value); if (z) lines.push("Zona: " + z);
  const c = clean($("anCont").value); if (c) lines.push("Contacto: " + c);
  lines.push("(Enviado desde CLIMA PY · climaxpy.pages.dev)");
  return lines.join("\n");
}

function update() {
  const m = msg(), ok = clean($("anDesc").value).length >= 3 && clean($("anZona").value).length >= 2;
  $("anPrev").textContent = m;
  const enc = encodeURIComponent(m);
  $("anWaGroup").href = "https://wa.me/?text=" + enc;
  if (ANIMAL_RESCUE && ANIMAL_RESCUE.wa) $("anWaRescue").href = `https://wa.me/${ANIMAL_RESCUE.wa}?text=${enc}`;
  for (const id of ["anWaRescue", "anWaGroup", "anShare"]) $(id).classList.toggle("disabled", !ok);
  $("anHint").textContent = ok ? "Si tenés foto, adjuntala en WhatsApp después de abrir el mensaje." : "Completá la descripción y la zona para poder enviarlo.";
}

function tips() {
  const order = ["heat", "storm", "rain", "cold"].sort((a, b) => A.alerts.has(b) - A.alerts.has(a));
  $("anTips").innerHTML = order.map(k => `<div class="an-tip${A.alerts.has(k) ? " on" : ""}"><b>${TIPS[k][0]}${A.alerts.has(k) ? ' <span class="an-now">alerta activa en tu zona</span>' : ""}</b><p>${TIPS[k][1]}</p></div>`).join("");
}

function init() {
  if (!$("animales")) return;
  if (ANIMAL_RESCUE && ANIMAL_RESCUE.wa) {
    $("anWaRescue").hidden = false;
    $("anWaRescue").textContent = `🐶 Enviar a ${ANIMAL_RESCUE.name}`;
    $("anRescueInfo").textContent = `${ANIMAL_RESCUE.name}${ANIMAL_RESCUE.note ? " · " + ANIMAL_RESCUE.note : ""} · contacto verificado el ${ANIMAL_RESCUE.checked}. Rescatan con recursos limitados: puede que no respondan al instante ni puedan ir a todos los casos.`;
  } else $("anRescueInfo").textContent = "Estamos sumando rescatistas verificados. Mientras tanto podés compartir el aviso en grupos de WhatsApp de tu barrio.";
  try { A.place = JSON.parse(localStorage.getItem("climapy:place") || "null"); } catch (_) {}
  if (A.place) $("anZona").value = A.place.name;
  document.addEventListener("climapy:place", e => { A.place = e.detail; if (!$("anZona").value) $("anZona").value = e.detail.name; update(); });
  document.addEventListener("climapy:alerts", e => {
    for (const a of e.detail) { const k = String(a.key) + " " + (a.title || ""); for (const id of ["heat", "storm", "rain", "cold"]) if (k.includes(id) || (id === "heat" && /calor/i.test(k)) || (id === "storm" && /tormenta/i.test(k)) || (id === "rain" && /lluvia|inunda/i.test(k)) || (id === "cold" && /fr[ií]o|helada/i.test(k))) A.alerts.add(id); }
    tips();
  });
  ["anTipo", "anEsp", "anDesc", "anZona", "anCont"].forEach(id => $(id).addEventListener("input", update));
  for (const id of ["anWaRescue", "anWaGroup"]) $(id).addEventListener("click", e => { if ($(id).classList.contains("disabled")) e.preventDefault(); });
  $("anShare").addEventListener("click", async () => {
    if ($("anShare").classList.contains("disabled")) return;
    if (navigator.share) { try { await navigator.share({ text: msg() }); } catch (_) {} }
    else { try { await navigator.clipboard.writeText(msg()); $("anHint").textContent = "Mensaje copiado: pegalo donde quieras."; } catch (_) {} }
  });
  $("anVets").addEventListener("click", () => {
    location.hash = "#ayuda";
    setTimeout(() => { const b = document.querySelector('[data-hcat="vet"]'); if (b) { b.click(); b.scrollIntoView({ block: "center" }); } }, 300);
  });
  update(); tips();
}
try { init(); } catch (e) { console.warn("CLIMA PY · animales", e); }
