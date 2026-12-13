// MODO RADIO — lee en voz alta el tiempo actual, el pronóstico de hoy y los avisos.
// Usa la voz del propio teléfono (Web Speech API). No hay voces de guaraní en los teléfonos:
// en guaraní/jopara se lee con la voz en español, que pronuncia razonablemente la escritura guaraní.
const $ = id => document.getElementById(id);
const txt = id => ($(id) ? $(id).textContent.replace(/\s+/g, " ").trim() : "");
const R = { speaking: false };

function voice() {
  const vs = window.speechSynthesis.getVoices();
  return vs.find(v => /es[-_](PY|AR|UY)/i.test(v.lang)) || vs.find(v => /es[-_](419|MX|US)/i.test(v.lang)) || vs.find(v => /^es/i.test(v.lang)) || null;
}

export function say(text) {
  if (!("speechSynthesis" in window) || !text) return false;
  window.speechSynthesis.cancel();
  // Partir en frases: iOS corta los textos largos.
  const parts = text.match(/[^.!?]+[.!?]?/g) || [text];
  const v = voice();
  parts.forEach((p, i) => {
    const u = new SpeechSynthesisUtterance(p.trim());
    u.lang = v ? v.lang : "es-ES"; if (v) u.voice = v; u.rate = 0.95;
    if (i === parts.length - 1) u.onend = () => { R.speaking = false; sync(); };
    window.speechSynthesis.speak(u);
  });
  R.speaking = true; sync();
  return true;
}

function script() {
  const l = localStorage.getItem("climapy:lang") || "es";
  const place = txt("place"), temp = txt("temp").replace("°", " grados"), desc = txt("description"), feels = txt("feels").replace("°", " grados");
  const first = document.querySelector("#days .day summary");
  const today = first ? first.textContent.replace(/\s+/g, " ").replace(/°/g, " grados").trim() : "";
  const alerts = [...document.querySelectorAll("#alAuto .al-msg")].map(e => e.textContent).slice(0, 3);
  const banner = $("alertBanner") && !$("alertBanner").hidden ? $("alertBanner").textContent.replace(/Ver$/, "").trim() : "";
  if (l === "gn" || l === "jo") {
    return `CLIMA PY. ${place}-pe ko'ág̃a oĩ ${temp}. ${desc}. ${feels}. Ko árape: ${today}. ` +
      (alerts.length ? "Ñemomarandu: " + alerts.join(" ") : banner ? "Ñemomarandu: " + banner : "Ndaipóri ñemomarandu.") + " Aguyje.";
  }
  return `CLIMA PY. En ${place} hay ahora ${temp}, ${desc}. ${feels}. Hoy: ${today}. ` +
    (alerts.length ? "Atención: " + alerts.join(" ") : banner ? "Atención: " + banner : "No hay alertas para las próximas horas.") + " Recordá seguir siempre los avisos oficiales de la Dirección de Meteorología.";
}

function sync() { const b = $("radioBtn"); if (b) { b.classList.toggle("active", R.speaking); b.setAttribute("aria-pressed", R.speaking); } }

function init() {
  const b = $("radioBtn"); if (!b) return;
  if (!("speechSynthesis" in window)) { b.hidden = true; return; }
  window.speechSynthesis.getVoices();
  b.addEventListener("click", () => {
    if (R.speaking) { window.speechSynthesis.cancel(); R.speaking = false; sync(); return; }
    say(script());
  });
  document.addEventListener("climapy:say", e => say(e.detail));
}
try { init(); } catch (e) { console.warn("CLIMA PY · radio", e); }
