// NOTIFICACIONES — opcionales, con explicación previa y sin promesas de cobertura.
// · Con la app abierta (o instalada y en segundo plano reciente): aviso del sistema cuando aparece un
//   boletín especial oficial de la DMH o un riesgo automático de nivel "Peligro" para tu localidad.
// · Android/Chrome con la app instalada: además, comprobación periódica en segundo plano (Periodic Background Sync)
//   cuando el navegador lo permite. iPhone: requiere instalar la app en la pantalla de inicio (iOS 16.4+) y
//   solo avisa al abrirla o mientras está activa. Además: alarmas Web Push reales (con la app cerrada)
//   enviadas por cloudflare/push/worker.mjs cada 5 minutos.
const $ = id => document.getElementById(id);
// Alarmas push (llegan con la app cerrada): servidor mínimo en Cloudflare (cloudflare/push/worker.mjs).
const PUSH_API = "https://climapy-push.animestudio-ai.workers.dev";
const VAPID_PUBLIC = "BGn6sih3-UGbPan7l2xDzGgabqwOvfa76gj1ltxfFTS_6GsLaRPQbbeeJMW-uTcxraHY60wIlrY4PkZaAEj-m_c";
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const pushOK = () => "PushManager" in window && "serviceWorker" in navigator;
function place() { try { return JSON.parse(localStorage.getItem("climapy:place") || "null"); } catch (_) { return null; } }
async function post(path, body) {
  const r = await fetch(PUSH_API + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
  return j;
}
async function subscribePush() {
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(VAPID_PUBLIC) });
  const p = place() || {};
  const j = await post("/subscribe", { sub: sub.toJSON(), lat: p.lat, lon: p.lon, ...prefs() });
  localStorage.setItem(LS + ":city", j.city);
  return sub;
}
async function unsubscribePush() {
  try { const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription(); if (sub) { await post("/unsubscribe", { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); } } catch (_) {}
}
const LS = "climapy:notify";
// Preferencias: tipos (o=oficial s=tormenta r=lluvia w=viento h=calor c=frío l=rayos) y horario de silencio.
function prefs() {
  try { const v = JSON.parse(localStorage.getItem(LS + ":prefs") || "null"); if (v) return v; } catch (_) {}
  return { types: "olsrwhc", quiet: "" };
}
function loadPrefs() {
  const v = prefs();
  document.querySelectorAll(".nt-types input").forEach(i => { if (!i.disabled) i.checked = v.types.includes(i.value); });
  if ($("ntQuiet")) $("ntQuiet").value = v.quiet || "";
}
async function savePrefs() {
  let types = "o"; document.querySelectorAll(".nt-types input").forEach(i => { if (i.checked && !i.disabled) types += i.value; });
  localStorage.setItem(LS + ":prefs", JSON.stringify({ types, quiet: $("ntQuiet").value }));
  const st = $("ntState");
  if (!N.on) { st.textContent = "Preferencias guardadas. Se aplican cuando actives las alarmas."; return; }
  try { await subscribePush(); st.textContent = "Preferencias guardadas en el servidor de alarmas."; }
  catch (e) { st.textContent = "No se pudieron guardar ahora (" + e.message + ")."; }
}
const N = { on: false, seen: new Set() };

function supported() { return "Notification" in window && "serviceWorker" in navigator; }

function sync() {
  const btn = $("ntToggle"), st = $("ntState");
  if (!supported() || !pushOK()) { btn.disabled = true; st.textContent = /iPhone|iPad/.test(navigator.userAgent) ? "En iPhone: tocá Compartir › «Agregar a inicio», abrí CLIMA PY desde ese ícono y activá las alarmas ahí (requiere iOS 16.4 o más nuevo)." : "Tu navegador no admite alarmas push. Probá con Chrome o instalá la app."; return; }
  const perm = Notification.permission;
  N.on = perm === "granted" && localStorage.getItem(LS) === "on";
  btn.textContent = N.on ? "Desactivar avisos" : "Activar avisos";
  btn.classList.toggle("active", N.on);
  st.textContent = perm === "denied" ? "Bloqueaste las notificaciones en los ajustes del navegador." : N.on ? `Activadas para ${localStorage.getItem(LS + ":city") || "tu zona"}: te llegan aunque la app esté cerrada (si el teléfono tiene conexión). No reemplazan los canales oficiales.` : "Desactivadas.";
  $("ntTest").hidden = !N.on;
}

async function toggle() {
  const st = $("ntState");
  if (N.on) { localStorage.setItem(LS, "off"); await unsubscribePush(); sync(); return; }
  const p = await Notification.requestPermission();
  if (p === "granted") {
    st.textContent = "Activando…";
    try {
      await subscribePush();
      localStorage.setItem(LS, "on");
    } catch (e) { sync(); st.textContent = "No se pudo activar ahora (" + e.message + "). Probá de nuevo en un rato."; return; }
  }
  sync();
}

async function test() {
  const st = $("ntState"); st.textContent = "Enviando prueba…";
  try {
    const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription();
    if (!sub) throw new Error("sin suscripción");
    const j = await post("/test", { sub: sub.toJSON() });
    st.textContent = j.ok ? "Prueba enviada: en unos segundos debería llegar una notificación (podés cerrar la app para probar)." : "El servicio de push respondió " + j.status + ". Desactivá y activá de nuevo.";
  } catch (e) { st.textContent = "No se pudo enviar la prueba (" + e.message + ")."; }
}

async function notify(a) {
  if (!N.on || N.seen.has(a.key)) return;
  N.seen.add(a.key);
  let shown = [];
  try { shown = JSON.parse(localStorage.getItem(LS + ":seen") || "[]"); } catch (_) {}
  if (shown.includes(a.key)) return;
  shown = shown.concat(a.key).slice(-100);
  localStorage.setItem(LS + ":seen", JSON.stringify(shown));
  try { const reg = await navigator.serviceWorker.ready; reg.showNotification(a.title, { body: a.body, icon: "/icon-192.png?v=2", tag: a.key, data: { url: "/#alertas" } }); }
  catch (_) { try { new Notification(a.title, { body: a.body }); } catch (_) {} }
}

function init() {
  if (!$("ntToggle")) return;
  sync();
  $("ntToggle").addEventListener("click", toggle);
  $("ntTest").addEventListener("click", test);
  loadPrefs(); if ($("ntSave")) $("ntSave").addEventListener("click", savePrefs);
  // Si cambió la ciudad, actualizar la suscripción para recibir las alertas de la zona correcta.
  document.addEventListener("climapy:place", () => { if (N.on) subscribePush().then(sync).catch(() => {}); });
  document.addEventListener("climapy:alerts", e => e.detail.forEach(notify));
}

try { init(); } catch (e) { console.error("Notificaciones desactivadas:", e); }
