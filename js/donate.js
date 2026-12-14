// APOYÁ CLIMA PY — donaciones voluntarias por transferencia (alias SIPAP). La app es y sigue gratis para todos:
// donar no cambia lo que ves ni las alertas que recibís. No se procesa ningún pago dentro de la app.
import { DONATE_ALIAS, ANIMAL_DONATE, DONATE_WA } from "./centers.js?v=5";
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
  // Refugios de animales: el aporte va DIRECTO a la organización, no al alias de CLIMA PY.
  const direct = D.goal === "animales" && ANIMAL_DONATE;
  $("dnMine").hidden = !!direct; $("dnDirect").hidden = !direct;
  // Con la meta "Refugios de animales" la tarjeta toma los colores de Dame Una Pata Paraguay.
  const card = $("dnDirect").closest(".dn"); if (card) card.classList.toggle("dup", !!direct);
  proofRender();
}
function directHtml() {
  const A = ANIMAL_DONATE; if (!A) return "";
  const pics = (A.photos || []).map(f => `<figure><img src="${f.src}" alt="${f.alt}" decoding="async"><figcaption>${f.alt}</figcaption></figure>`).join("");
  return `<div class="dup-hero" aria-hidden="true"><svg viewBox="0 0 64 64" class="dup-paw"><g fill="currentColor"><ellipse cx="32" cy="42" rx="14" ry="12"/><ellipse cx="14" cy="26" rx="6" ry="8"/><ellipse cx="26" cy="16" rx="6" ry="8"/><ellipse cx="40" cy="16" rx="6" ry="8"/><ellipse cx="52" cy="26" rx="6" ry="8"/></g></svg><span>¡Dame una pata!</span></div>
    ${pics ? `<div class="dup-pics">${pics}</div>` : ""}
    <b class="dn-h">3 · Doná directo a ${A.org} 🐾</b>
    <p class="muted small">Tu aporte va <b>directo a la organización</b> (asociación civil sin fines de lucro, <a href="https://www.instagram.com/${A.ig}/" target="_blank" rel="noopener noreferrer">@${A.ig}</a>). CLIMA PY no recibe ni intermedia este dinero. Datos enviados por la organización el ${A.checked}.</p>
    ${A.items.map(([k, v], i) => `<div class="dn-alias"><div><small>${k}</small><span>${v}</span></div><button class="hp-btn" type="button" data-copy="${i}">Copiar</button></div>`).join("")}
    <ol class="dn-steps"><li>Elegí cualquiera de las opciones y copiá el dato.</li><li>Antes de confirmar, revisá que el titular sea <b>${A.org}</b>.</li><li>Si querés, avisales por WhatsApp que donaste desde CLIMA PY.</li></ol>`;
}

// Confirmación de donación: la captura se comparte desde el celular de la persona (no se sube a ningún servidor).
const P = { file: null };
function proofTarget() {
  const direct = D.goal === "animales" && ANIMAL_DONATE;
  return direct ? { name: ANIMAL_DONATE.org, wa: ANIMAL_DONATE.wa } : { name: "CLIMA PY", wa: DONATE_WA };
}
function proofText() {
  const v = parseInt(($("dnPaid").value || "").replace(/\D/g, ""), 10), amt = v >= 1000 ? v : D.amount;
  return `¡Hola! 💙 Hice una donación de ${gs(amt)} para "${GOALS[D.goal].name}" desde la app CLIMA PY. Les envío la captura del comprobante para que puedan confirmarlo. ¡Gracias por lo que hacen!`;
}
const API = "https://climapy-push.animestudio-ai.workers.dev";
function proofRender() {
  const t = proofTarget();
  $("dnProofTxt").textContent = `Subí la captura de tu transferencia y ${t.name} la revisa y confirma si le llegó. CLIMA PY no puede verificar pagos por su cuenta: la confirmación la hace quien recibe.`;
  $("dnConsentTxt").textContent = `Acepto enviar esta captura (y mi nombre, si lo puse) a ${t.name}. Se guarda en un servidor de CLIMA PY durante 90 días, solo ${t.name} puede verla, y después se borra sola. Tapá antes lo que no quieras compartir (por ejemplo, tu saldo).`;
  $("dnWa").hidden = !t.wa;
  totals();
}
// Total CONFIRMADO por quien recibe (las donaciones sin confirmar no se suman).
async function totals() {
  try {
    if (!P.tot) { const r = await fetch(API + "/donaciones/total"); P.tot = (await r.json()).tot || {}; }
    const x = P.tot[D.goal]; const el = $("dnTot");
    el.textContent = x && x.n ? `💚 Confirmado hasta ahora para esta meta: ${gs(x.amt)} (${x.n} ${x.n === 1 ? "donación" : "donaciones"}, últimos 90 días).` : "";
  } catch (_) {}
}
// Achica la imagen en el celular (máx. 1280 px, JPEG): pesa menos y se le quitan los metadatos (ubicación, modelo del celular…).
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  let q = 0.72, max = 1280, out;
  for (let i = 0; i < 4; i++) {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    out = c.toDataURL("image/jpeg", q);
    if (out.length < 650000) return out;
    max = Math.round(max * 0.8); q -= 0.1;
  }
  return out.length < 650000 ? out : null;
}
async function proofUpload() {
  const t = proofTarget(), msg = $("dnProofMsg"), btn = $("dnSend");
  if (!P.file) { msg.textContent = "Primero elegí la captura del comprobante."; return; }
  const v = parseInt(($("dnPaid").value || "").replace(/\D/g, ""), 10);
  if (!(v >= 1000)) { msg.textContent = "Escribí el monto que transferiste (mínimo Gs. 1.000)."; return; }
  const fd = $("dnDate").value, fdt = Date.parse(fd + "T12:00:00-03:00");
  if (!fd || !(fdt <= Date.now() + 864e5 && fdt >= Date.now() - 30 * 864e5)) { msg.textContent = "Poné la fecha de la transferencia que figura en el comprobante (últimos 30 días)."; return; }
  if (!$("dnConsent").checked) { msg.textContent = "Para enviarlo tenés que marcar que aceptás."; return; }
  btn.disabled = true; msg.textContent = "Preparando la imagen…";
  try {
    const img = await shrink(P.file); if (!img) throw new Error("La imagen es demasiado grande.");
    msg.textContent = "Enviando…";
    const c = new AbortController(), tm = setTimeout(() => c.abort(), 30000);
    const r = await fetch(API + "/donacion", { method: "POST", headers: { "Content-Type": "application/json" }, signal: c.signal,
      body: JSON.stringify({ goal: D.goal, amount: v, date: fd, name: $("dnName").value, consent: true, img }) }).finally(() => clearTimeout(tm));
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error || "No se pudo enviar ahora.");
    msg.textContent = `¡Gracias! 💙 Tu comprobante de ${gs(v)} llegó a ${t.name}. Cuando lo confirmen, se va a sumar al total de esta meta.`;
    P.file = null; $("dnFile").value = ""; $("dnPrev").hidden = true; $("dnFileLbl").textContent = "📎 Elegir captura del comprobante"; $("dnConsent").checked = false;
  } catch (e) { msg.textContent = (e.name === "AbortError" ? "Se cortó la conexión." : e.message) + " Si no funciona, usá la opción de WhatsApp."; }
  btn.disabled = false;
}
async function proofSend() {
  const t = proofTarget(), text = proofText(), msg = $("dnProofMsg");
  if (!P.file) { msg.textContent = "Primero elegí la captura del comprobante."; return; }
  // 1) Celulares: compartir la imagen + texto directo (el usuario elige WhatsApp y el contacto).
  try {
    if (navigator.canShare && navigator.canShare({ files: [P.file] })) {
      await navigator.share({ files: [P.file], text, title: "Comprobante de donación" });
      msg.textContent = t.wa ? `Listo. Si no lo mandaste a ${t.name}, buscá su número: +${t.wa}.` : "¡Listo, gracias!";
      return;
    }
  } catch (e) { if (e && e.name === "AbortError") return; }
  // 2) Sin "compartir archivos" (computadora): abrir WhatsApp con el texto y pedir que adjunte la captura.
  const url = t.wa ? `https://wa.me/${t.wa}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`;
  window.open(url, "_blank", "noopener");
  msg.textContent = "Se abrió WhatsApp con el mensaje: adjuntá ahí la captura (📎 → Galería) antes de enviar.";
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
  $("dnDirect").innerHTML = directHtml();
  $("dnDirect").querySelectorAll(".dup-pics img").forEach(im => { let n = 0; im.addEventListener("error", () => { if (n++ < 3) setTimeout(() => { im.src = im.src.split("&r=")[0] + "&r=" + Date.now(); }, 1500 * n); }); });
  $("dnFile").addEventListener("change", () => {
    const f = $("dnFile").files && $("dnFile").files[0];
    if (!f || !/^image\//.test(f.type)) { P.file = null; $("dnPrev").hidden = true; return; }
    if (f.size > 15e6) { $("dnProofMsg").textContent = "La imagen es muy pesada (más de 15 MB)."; return; }
    P.file = f; $("dnFileLbl").textContent = "✅ " + f.name.slice(0, 40);
    const r = new FileReader(); r.onload = () => { $("dnPrev").src = r.result; $("dnPrev").hidden = false; }; r.readAsDataURL(f);
  });
  $("dnSend").addEventListener("click", proofUpload);
  $("dnWa").addEventListener("click", proofSend);
  $("dnDirect").addEventListener("click", e => { const b = e.target.closest("[data-copy]"); if (b) copy(ANIMAL_DONATE.items[+b.dataset.copy][1].replace(/\s/g, ""), b); });
  render();
}
try { init(); } catch (e) { console.warn("CLIMA PY · donaciones", e); }
