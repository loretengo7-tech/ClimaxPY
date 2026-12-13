// NOTIFICACIONES — opcionales, con explicación previa y sin promesas de cobertura.
// · Con la app abierta (o instalada y en segundo plano reciente): aviso del sistema cuando aparece un
//   boletín especial oficial de la DMH o un riesgo automático de nivel "Peligro" para tu localidad.
// · Android/Chrome con la app instalada: además, comprobación periódica en segundo plano (Periodic Background Sync)
//   cuando el navegador lo permite. iPhone: requiere instalar la app en la pantalla de inicio (iOS 16.4+) y
//   solo avisa al abrirla o mientras está activa; las push reales necesitan un servidor de envío.
const $ = id => document.getElementById(id);
const LS = "climapy:notify";
const N = { on: false, seen: new Set() };

function supported() { return "Notification" in window && "serviceWorker" in navigator; }

function sync() {
  const btn = $("ntToggle"), st = $("ntState");
  if (!supported()) { btn.disabled = true; st.textContent = "Tu navegador no admite notificaciones. En iPhone: Compartir › Agregar a inicio y abrí la app desde allí."; return; }
  const perm = Notification.permission;
  N.on = perm === "granted" && localStorage.getItem(LS) === "on";
  btn.textContent = N.on ? "Desactivar avisos" : "Activar avisos";
  btn.classList.toggle("active", N.on);
  st.textContent = perm === "denied" ? "Bloqueaste las notificaciones en los ajustes del navegador." : N.on ? "Activados para tu localidad. No reemplazan los canales oficiales." : "Desactivados.";
}

async function toggle() {
  if (N.on) { localStorage.setItem(LS, "off"); sync(); return; }
  const p = await Notification.requestPermission();
  if (p === "granted") {
    localStorage.setItem(LS, "on");
    try {
      const reg = await navigator.serviceWorker.ready;
      if ("periodicSync" in reg) await reg.periodicSync.register("climapy-alerts", { minInterval: 60 * 60e3 }).catch(() => {});
      reg.showNotification("CLIMA PY", { body: "Avisos activados. Te avisaremos de boletines especiales de la DMH y riesgos altos.", icon: "/icon-192.png", tag: "climapy-on" });
    } catch (_) {}
  }
  sync();
}

async function notify(a) {
  if (!N.on || N.seen.has(a.key)) return;
  N.seen.add(a.key);
  let shown = [];
  try { shown = JSON.parse(localStorage.getItem(LS + ":seen") || "[]"); } catch (_) {}
  if (shown.includes(a.key)) return;
  shown = shown.concat(a.key).slice(-100);
  localStorage.setItem(LS + ":seen", JSON.stringify(shown));
  try { const reg = await navigator.serviceWorker.ready; reg.showNotification(a.title, { body: a.body, icon: "/icon-192.png", tag: a.key, data: { url: "/#alertas" } }); }
  catch (_) { try { new Notification(a.title, { body: a.body }); } catch (_) {} }
}

function init() {
  if (!$("ntToggle")) return;
  sync();
  $("ntToggle").addEventListener("click", toggle);
  document.addEventListener("climapy:alerts", e => e.detail.forEach(notify));
}

try { init(); } catch (e) { console.error("Notificaciones desactivadas:", e); }
