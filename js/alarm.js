// ALARMA DE ALERTAS — sonido de sirena, vibración y mensaje a pantalla completa.
// · Suena EN BUCLE hasta que la persona la quite (Entendido / Ver alertas / Escuchar).
// · Suena solo para riesgos de nivel "Peligro" (automáticos) o avisos oficiales de la DMH, una vez por aviso.
// · Los navegadores solo permiten sonido después de que la persona tocó la página al menos una vez
//   (regla de iPhone/Android). Por eso el botón "Probar alarma" también la deja habilitada.
// · Con la app cerrada, la web no puede reproducir una sirena: para eso está el canal de Telegram
//   (ver README) o las notificaciones del sistema, que usan el sonido del teléfono.
const $ = id => document.getElementById(id);
const LS = "climapy:alarm";
const LS_SEEN = "climapy:alarm:seen";
const AL = { ctx: null, on: localStorage.getItem(LS) !== "off", queue: [], showing: false, nodes: [], loop: null };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function unlock() {
  try {
    if (!AL.ctx) { const C = window.AudioContext || window.webkitAudioContext; if (C) AL.ctx = new C(); }
    if (AL.ctx && AL.ctx.state === "suspended") AL.ctx.resume();
  } catch (_) {}
}

// Sirena antiaérea grave y lenta (estilo "Siren Head"): sube, se sostiene y baja, con distorsión.
// Generada con Web Audio: no descarga archivos ni usa audio de terceros.
function siren(seconds = 6) {
  unlock();
  const c = AL.ctx; if (!c || c.state !== "running") return false;
  const t0 = c.currentTime, end = t0 + seconds;
  const out = c.createGain(), shaper = c.createWaveShaper(), lp = c.createBiquadFilter();
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(3.2 * x); }
  shaper.curve = curve; lp.type = "lowpass"; lp.frequency.value = 1800;
  // Envolvente de la sirena: subida lenta, meseta, bajada (se repite si dura más).
  const rise = Math.min(2.2, seconds * 0.35), hold = Math.max(0.4, seconds - 2 * rise - 0.6), fall = rise;
  const voices = [[1, "sawtooth", 0.22], [1.006, "square", 0.12], [0.5, "triangle", 0.35]];
  for (const [mul, type, vol] of voices) {
    const o = c.createOscillator(), g = c.createGain(); o.type = type;
    o.frequency.setValueAtTime(110 * mul, t0);
    o.frequency.exponentialRampToValueAtTime(560 * mul, t0 + rise);
    o.frequency.setValueAtTime(560 * mul, t0 + rise + hold);
    o.frequency.linearRampToValueAtTime(545 * mul, t0 + rise + hold * 0.5);
    o.frequency.exponentialRampToValueAtTime(90 * mul, t0 + rise + hold + fall);
    g.gain.value = vol; o.connect(g); g.connect(shaper); o.start(t0); o.stop(end + 0.05);
  }
  // Leve vibrato, como una sirena mecánica real
  const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 5.5; lg.gain.value = 0.12;
  lfo.connect(lg); lg.connect(out.gain); lfo.start(t0); lfo.stop(end);
  out.gain.setValueAtTime(0.0001, t0); out.gain.exponentialRampToValueAtTime(0.4, t0 + 0.3);
  out.gain.setValueAtTime(0.4, end - 0.8); out.gain.exponentialRampToValueAtTime(0.0001, end);
  shaper.connect(lp); lp.connect(out); out.connect(c.destination);
  AL.nodes.push(out); if (AL.nodes.length > 6) AL.nodes.shift();
  return true;
}

// Alarma en bucle: la sirena se repite (y el teléfono vibra) hasta que la persona toque "Entendido",
// "Ver alertas", "Escuchar" o Escape. Un solo bucle a la vez.
function startLoop() {
  stopLoop();
  const ring = () => {
    if (AL.on) siren(6);
    if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate([400, 200, 400, 200, 800]);
  };
  ring();
  AL.loop = setInterval(ring, 7000);
}
function stopLoop() {
  if (AL.loop) { clearInterval(AL.loop); AL.loop = null; }
  for (const n of AL.nodes) { try { n.disconnect(); } catch (_) {} }
  AL.nodes = [];
  if (navigator.vibrate) try { navigator.vibrate(0); } catch (_) {}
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
  startLoop();
  m.querySelector(".am-ok").focus();
  AL.current = a;
}
function close() {
  stopLoop();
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
  $("alarmModal").querySelector(".am-say").addEventListener("click", () => (stopLoop(), document.dispatchEvent(new CustomEvent("climapy:say", { detail: (AL.current && (AL.current.message || AL.current.body)) || "" }))));
  document.addEventListener("keydown", e => { if (e.key === "Escape" && AL.showing) close(); });
  $("alarmToggle").addEventListener("click", () => { AL.on = !AL.on; localStorage.setItem(LS, AL.on ? "on" : "off"); syncBtn(); });
  $("alarmTest").addEventListener("click", () => { unlock(); setTimeout(() => { if (!siren(6)) $("alarmTest").textContent = "Tu navegador bloqueó el sonido"; }, 60); if (navigator.vibrate) navigator.vibrate([300, 150, 300]); });
  syncBtn();
  document.addEventListener("climapy:alerts", e => onAlerts(e.detail || []));
}
try { init(); } catch (e) { console.warn("CLIMA PY · alarma", e); }
