// APOYÁ CLIMA PY — donaciones voluntarias por transferencia (alias SIPAP). La app es y sigue gratis para todos:
// donar no cambia lo que ves ni las alertas que recibís. No se procesa ningún pago dentro de la app.
import { DONATE_ALIAS } from "./centers.js";
const $ = id => document.getElementById(id);
const GOALS = {
  precision: { ico: "🎯", name: "Mejorar la precisión", txt: "Estaciones meteorológicas propias en zonas sin cobertura, sensores de lluvia y de rayos, para que el pronóstico de tu zona sea más exacto." },
  personas: { ico: "🤝", name: "Ayuda a gente afectada", txt: "Apoyo a familias afectadas por tormentas, inundaciones o sequías, junto a organizaciones de ayuda." },
  animales: { ico: "🐾", name: "Refugios de animales", txt: "Comida, veterinario y rescate de animales afectados por el clima, con rescatistas y refugios." },
};
const AMOUNTS = [10000, 20000, 50000, 100000];
const D = { goal: "precision", amount: 20000 };
const gs = n => "Gs. " + Math.round(n).toLocaleString("es-PY");

async function copy(text, btn) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch (_) {
    const ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select();
    try { ok = document.execCommand("copy"); } catch (_) {} ta.remove();
  }
  const old = btn.dataset.label || btn.textContent; btn.dataset.label = old;
  btn.textContent = ok ? "✅ ¡Copiado!" : "Copialo a mano"; btn.classList.toggle("ok", ok);
  setTimeout(() => { btn.textContent = old; btn.classList.remove("ok"); }, 2200);
}

function concept() { return `CLIMA PY - ${GOALS[D.goal].name}`; }

function render() {
  document.querySelectorAll("[data-goal]").forEach(b => b.classList.toggle("active", b.dataset.goal === D.goal));
  document.querySelectorAll("[data-amt]").forEach(b => b.classList.toggle("active", +b.dataset.amt === D.amount && !$("dnOther").value));
  $("dnGoalTxt").textContent = GOALS[D.goal].txt;
  $("dnSum").innerHTML = `Vas a aportar <b>${gs(D.amount)}</b> para <b>${GOALS[D.goal].ico} ${GOALS[D.goal].name}</b>`;
  $("dnConcept").textContent = concept();
}

function init() {
  if (!$("apoyar")) return;
  $("dnAlias").textContent = DONATE_ALIAS;
  $("dnGoals").innerHTML = Object.entries(GOALS).map(([k, g]) => `<button class="dn-goal" data-goal="${k}"><span>${g.ico}</span>${g.name}</button>`).join("");
  $("dnAmts").innerHTML = AMOUNTS.map(a => `<button class="chip" data-amt="${a}">${gs(a)}</button>`).join("");
  $("dnGoals").addEventListener("click", e => { const b = e.target.closest("[data-goal]"); if (b) { D.goal = b.dataset.goal; render(); } });
  $("dnAmts").addEventListener("click", e => { const b = e.target.closest("[data-amt]"); if (b) { D.amount = +b.dataset.amt; $("dnOther").value = ""; render(); } });
  $("dnOther").addEventListener("input", () => { const v = parseInt($("dnOther").value.replace(/\D/g, ""), 10); if (v >= 1000) { D.amount = v; render(); } });
  $("dnCopy").addEventListener("click", () => copy(DONATE_ALIAS, $("dnCopy")));
  $("dnCopyC").addEventListener("click", () => copy(concept(), $("dnCopyC")));
  render();
}
try { init(); } catch (e) { console.warn("CLIMA PY · donaciones", e); }
