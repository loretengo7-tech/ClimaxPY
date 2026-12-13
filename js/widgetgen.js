// Generador del código del widget (iframe a /widget.html) para la localidad elegida.
import { $, onPlace, TELEGRAM_URL } from "./xutil.js";
const G = { place: null };
function build() {
  const p = G.place; if (!p || !$("wgCode")) return;
  const name = ($("wgName").value || p.name).trim().slice(0, 40);
  const src = `${location.origin}/widget.html?` + new URLSearchParams({ lat: p.lat.toFixed(3), lon: p.lon.toFixed(3), name, theme: $("wgTheme").value });
  $("wgCode").value = `<iframe src="${src}" width="320" height="250" style="border:0;border-radius:18px;max-width:100%" title="El tiempo en ${name.replace(/"/g, "")} · CLIMA PY" loading="lazy"></iframe>`;
  if ($("wgFrame").dataset.src !== src) { $("wgFrame").src = src; $("wgFrame").dataset.src = src; }
}
function init() {
  if (TELEGRAM_URL && $("tgLink")) { $("tgLink").href = TELEGRAM_URL; $("tgLink").hidden = false; }
  if (!$("widget")) return;
  onPlace(p => { G.place = p; $("wgName").value = p.name; build(); });
  $("wgName").addEventListener("input", build);
  $("wgTheme").addEventListener("change", build);
  $("wgCopy").addEventListener("click", () => {
    const t = $("wgCode").value;
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => { $("wgCopy").textContent = "Copiado ✓"; }).catch(() => { $("wgCode").select(); document.execCommand && document.execCommand("copy"); $("wgCopy").textContent = "Seleccionado: copialo"; });
    setTimeout(() => { $("wgCopy").textContent = "Copiar código"; }, 2500);
  });
}
try { init(); } catch (e) { console.warn("CLIMA PY · widget", e); }
