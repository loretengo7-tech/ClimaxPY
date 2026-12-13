// Utilidades compartidas por los módulos de probabilidad, aire, campo y emergencia.
export const $ = id => document.getElementById(id);
export const num = v => typeof v === "number" && isFinite(v);
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// fetch con timeout, reintento y caché local (no se inventa nada: si falla, el módulo muestra el error).
export async function getJSON(url, { cacheKey, maxAge = 30 * 60e3, timeout = 20000 } = {}) {
  if (cacheKey) {
    try { const c = JSON.parse(localStorage.getItem(cacheKey) || "null"); if (c && Date.now() - c.at < maxAge) return { data: c.data, at: c.at, cached: true }; } catch (_) {}
  }
  let last;
  for (let i = 0; i < 2; i++) {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (!r.ok) { last = new Error(r.status === 429 ? "Límite de consultas de Open-Meteo alcanzado; probá más tarde" : "HTTP " + r.status); if (r.status < 500 && r.status !== 429) break; continue; }
      const data = await r.json();
      if (data && data.error) throw new Error(data.reason || "Error de la API");
      if (cacheKey) { try { localStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), data })); } catch (_) {} }
      return { data, at: Date.now(), cached: false };
    } catch (e) { last = e.name === "AbortError" ? new Error("La fuente tardó demasiado") : e; }
    finally { clearTimeout(t); }
  }
  // Sin red: último dato guardado, aunque sea viejo, marcado como tal.
  if (cacheKey) { try { const c = JSON.parse(localStorage.getItem(cacheKey) || "null"); if (c) return { data: c.data, at: c.at, cached: true, stale: true }; } catch (_) {} }
  throw last;
}

// Fecha local (YYYY-MM-DD) a partir de unixtime + desfase de la zona horaria del lugar.
export const dayKey = (t, off) => new Date((t + off) * 1000).toISOString().slice(0, 10);
export const hourOf = (t, off) => new Date((t + off) * 1000).getUTCHours();
export function dayName(k) {
  const d = new Date(k + "T12:00:00Z");
  return d.toLocaleDateString("es-PY", { weekday: "short", day: "numeric", timeZone: "UTC" }).replace(".", "");
}
export const fmtAt = at => new Date(at).toLocaleString("es-PY", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export function pct(arr, p) { const s = arr.filter(num).sort((a, b) => a - b); if (!s.length) return null; const i = (s.length - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); }

// Cada módulo escucha el lugar elegido; si app.js ya eligió uno antes de que el módulo cargue, se lee de localStorage.
export function onPlace(fn) {
  document.addEventListener("climapy:place", e => e.detail && fn(e.detail));
  try { const p = JSON.parse(localStorage.getItem("climapy:place") || "null"); if (p && num(p.lat)) fn(p); } catch (_) {}
}
export function setState(id, kind, text) { const el = $(id); if (el) { el.dataset.kind = kind; el.textContent = text; } }
export const CAL_URL = "https://raw.githubusercontent.com/loretengo7-tech/climaxpy/data/calibration.json";
// Link público del canal de Telegram de alertas (completar cuando se cree el canal; vacío = botón oculto).
export const TELEGRAM_URL = "";
