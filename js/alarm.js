// ALARMA DE ALERTAS — sonido de sirena, vibración y mensaje a pantalla completa.
// · Suena solo para riesgos de nivel "Peligro" (automáticos) o avisos oficiales de la DMH, una vez por aviso.
// · Los navegadores solo permiten sonido después de que la persona tocó la página al menos una vez
//   (regla de iPhone/Android). Por eso el botón "Probar alarma" también la deja habilitada.
// · Con la app cerrada, la web no puede reproducir una sirena: para eso está el canal de Telegram
//   (ver README) o las notificaciones del sistema, que usan el sonido del teléfono.
const $ = id => document.getElementById(id);
const LS = "climapy:alarm";
const LS_SEEN = "climapy:alarm:seen";
const AL = { ctx: null, on: localStorage.getItem(LS) !== "off", queue: [], showing: false };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function unlock() {
  try {
    if (!AL.ctx) { const C = window.AudioContext || window.webkitAudioContext; if (C) AL.ctx = new C(); }
    if (AL.ctx && AL.ctx.state === "suspended") AL.ctx.resume();
  } catch (_) {}
}

// Sirena de dos tonos (~3 s). Generada con Web Audio: no descarga archivos.
function siren(seconds = 3.2) {
  unlock();
  const c = AL.ctx; if (!c || c.state !== "running") return false;
  const t0 = c.currentTime, o = c.createOscillator(), g = c.createGain();
  o.type = "sawtooth";
  for (let k = 0; k < seconds / 0.8; k++) { o.frequency.setValueAtTime(700, t0 + k * 0.8); o.frequency.linearRampToValueAtTime(1250, t0 + k * 0.8 + 0.4); o.frequency.linearRampToValueAtTime(700, t0 + k * 0.8 + 0.8); }
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.05);
  g.gain.setValueAtTime(0.35, t0 + seconds - 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t0 + seconds);
  const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 2600;
  o.connect(f); f.connect(g); g.connect(c.destination); o.start(t0); o.stop(t0 + seconds + 0.05);
  return true;
}

function seen(key) {
  let s = []; try { s = JSON.parse(localStorage.getItem(LS_SEEN) || "[]"); } catch (_) {}
  if (s.includes(key)) return true;
  try { localStorage.setItem(LS_SEEN, JSON.stringify(s.concat(key).slice(-80))); } catch (_) {}
  return false;
}

function addMore(a) {
  const ul = $("alarmModal").querySelector(".am-more");
  const li = document.createElement("li");
  li.textContent = (a.level >= 3 ? "Oficial DMH: " : "") + (a.message || a.body);
  ul.appendChild(li); ul.hidden = false;
}

function show(a) {
  AL.showing = true;
  const more = $("alarmModal").querySelector(".am-more"); more.innerHTML = ""; more.hidden = true;
  const m = $("alarmModal");
  m.querySelector(".am-title").textContent = a.title.replace(/^CLIMA PY · /, "");
  m.querySelector(".am-msg").textContent = a.message || a.body;
  m.querySelector(".am-kind").textContent = a.level >= 3 ? "AVISO OFICIAL · DMH" : "ALERTA ANTICIPADA · estimación automática, no oficial";
  m.classList.toggle("official", a.level >= 3);
  m.hidden = false;
  requestAnimationFrame(() => m.classList.add("open"));
  if (AL.on) siren();
  if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate([400, 200, 400, 200, 800]);
  m.querySelector(".am-ok").focus();
  AL.current = a;
}
function close() {
  const m = $("alarmModal"); m.classList.remove("open");
  setTimeout(() => { m.hidden = true; AL.showing = false; }, 250);
}

function onAlerts(list) {
  list.filter(a => (a.level || 0) >= 2).forEach(a => {
    if (seen(a.key)) return;
    // Varios avisos a la vez: una sola ventana y una sola sirena, con la lista completa.
    if (AL.showing) addMore(a); else show(a);
  });
}

function syncBtn() {
  const b = $("alarmToggle"); if (!b) return;
  b.textContent = AL.on ? "🔔 Alarma sonora: activada" : "🔕 Alarma sonora: desactivada";
  b.classList.toggle("active", AL.on);
}

function init() {
  if (!$("alarmModal")) return;
  ["pointerdown", "keydown", "touchend"].forEach(ev => document.addEventListener(ev, unlock, { passive: true }));
  $("alarmModal").querySelector(".am-ok").addEventListener("click", close);
  $("alarmModal").querySelector(".am-go").addEventListener("click", () => { close(); location.hash = "#alertas"; });
  $("alarmModal").querySelector(".am-say").addEventListener("click", () => document.dispatchEvent(new CustomEvent("climapy:say", { detail: (AL.current && (AL.current.message || AL.current.body)) || "" })));
  document.addEventListener("keydown", e => { if (e.key === "Escape" && AL.showing) close(); });
  $("alarmToggle").addEventListener("click", () => { AL.on = !AL.on; localStorage.setItem(LS, AL.on ? "on" : "off"); syncBtn(); });
  $("alarmTest").addEventListener("click", () => { unlock(); setTimeout(() => { if (!siren(2.4)) $("alarmTest").textContent = "Tu navegador bloqueó el sonido"; }, 60); if (navigator.vibrate) navigator.vibrate([300, 150, 300]); });
  syncBtn();
  document.addEventListener("climapy:alerts", e => onAlerts(e.detail || []));
}
try { init(); } catch (e) { console.warn("CLIMA PY · alarma", e); }
