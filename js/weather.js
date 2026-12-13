// Utilidades meteorológicas y de formato (códigos WMO usados por Open-Meteo).

export function wmo(code, isDay = 1) {
  const d = isDay !== 0;
  if (code === 0) return { text: d ? "Despejado" : "Noche despejada", icon: d ? "sun" : "moon", sky: d ? "clear" : "night" };
  if (code === 1) return { text: "Mayormente despejado", icon: d ? "sun-cloud" : "moon-cloud", sky: d ? "clear" : "night" };
  if (code === 2) return { text: "Parcialmente nublado", icon: d ? "sun-cloud" : "moon-cloud", sky: d ? "cloudy" : "night" };
  if (code === 3) return { text: "Nublado", icon: "cloud", sky: "overcast" };
  if (code === 45 || code === 48) return { text: "Niebla", icon: "fog", sky: "overcast" };
  if (code >= 51 && code <= 57) return { text: "Llovizna", icon: "drizzle", sky: "rain" };
  if (code >= 61 && code <= 67) return { text: code >= 65 ? "Lluvia intensa" : "Lluvia", icon: "rain", sky: "rain" };
  if (code >= 71 && code <= 77) return { text: "Nieve", icon: "snow", sky: "overcast" };
  if (code >= 80 && code <= 82) return { text: "Chubascos", icon: "rain", sky: "rain" };
  if (code === 85 || code === 86) return { text: "Chubascos de nieve", icon: "snow", sky: "overcast" };
  if (code >= 95) return { text: code > 95 ? "Tormenta con granizo" : "Tormenta", icon: "storm", sky: "storm" };
  return { text: "Sin dato", icon: "cloud", sky: "overcast" };
}

// Íconos SVG propios (sin emojis: se ven igual en iOS, Android y PC).
const SUN = '<circle cx="24" cy="24" r="8" fill="url(#gSun)"/><g stroke="#ffd36e" stroke-width="2.4" stroke-linecap="round" class="rays"><path d="M24 6v4M24 38v4M6 24h4M38 24h4M11.3 11.3l2.8 2.8M33.9 33.9l2.8 2.8M11.3 36.7l2.8-2.8M33.9 14.1l2.8-2.8"/></g>';
const MOON = '<path d="M30 10a14 14 0 1 0 8 22A12 12 0 0 1 30 10z" fill="#dfe8ff"/>';
const CLOUD = (x = 0, y = 0, f = "url(#gCloud)") => `<path transform="translate(${x} ${y})" d="M15 38h20a8 8 0 0 0 0-16 11 11 0 0 0-21-2 9 9 0 0 0 1 18z" fill="${f}"/>`;
const DEFS = '<defs><linearGradient id="gSun" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#ffe08a"/><stop offset="1" stop-color="#ffab4a"/></linearGradient><linearGradient id="gCloud" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#f4f9ff"/><stop offset="1" stop-color="#b9cde0"/></linearGradient><linearGradient id="gDark" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#9fb3c8"/><stop offset="1" stop-color="#5d7288"/></linearGradient></defs>';
const DROPS = '<g stroke="#73d8ed" stroke-width="2.4" stroke-linecap="round" class="drops"><path d="M18 41l-2 5M26 41l-2 5M34 41l-2 5"/></g>';

export function iconSvg(name, size = 48) {
  let body = "";
  switch (name) {
    case "sun": body = SUN; break;
    case "moon": body = MOON; break;
    case "sun-cloud": body = '<g transform="translate(-6 -6) scale(.85)">' + SUN + "</g>" + CLOUD(4, 2); break;
    case "moon-cloud": body = '<g transform="translate(-4 -6) scale(.8)">' + MOON + "</g>" + CLOUD(4, 2); break;
    case "cloud": body = CLOUD(-6, -10, "url(#gDark)") + CLOUD(0, -2); break;
    case "fog": body = CLOUD(0, -6) + '<g stroke="#b9cde0" stroke-width="2.4" stroke-linecap="round"><path d="M10 38h28M14 44h22"/></g>'; break;
    case "drizzle": body = CLOUD(0, -6) + '<g stroke="#73d8ed" stroke-width="2" stroke-linecap="round" class="drops"><path d="M19 38v3M27 38v3M35 38v3"/></g>'; break;
    case "rain": body = CLOUD(0, -6, "url(#gDark)") + DROPS.replace(/41/g, "37").replace(/46/g, "43"); break;
    case "snow": body = CLOUD(0, -6) + '<g fill="#eaf4ff"><circle cx="18" cy="40" r="2"/><circle cx="26" cy="44" r="2"/><circle cx="34" cy="40" r="2"/></g>'; break;
    case "storm": body = CLOUD(0, -8, "url(#gDark)") + '<path d="M26 30l-6 9h6l-3 8 10-12h-6l4-5z" fill="#ffd36e" class="bolt"/>'; break;
    default: body = CLOUD(0, -2);
  }
  return `<svg class="wx-ico wx-${name}" viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true">${DEFS}${body}</svg>`;
}

// ---------- Tiempo ----------
// Con timeformat=unixtime los tiempos son segundos UTC; mostramos en la zona horaria de la localidad
// (no la del dispositivo), lo que evita errores si el usuario está fuera de Paraguay.
const fmtCache = new Map();
function fmt(tz, opts) {
  const k = tz + JSON.stringify(opts);
  if (!fmtCache.has(k)) {
    try { fmtCache.set(k, new Intl.DateTimeFormat("es-PY", Object.assign({ timeZone: tz }, opts))); }
    catch (_) { fmtCache.set(k, new Intl.DateTimeFormat("es-PY", opts)); }
  }
  return fmtCache.get(k);
}
export const hourLabel = (t, tz) => fmt(tz, { hour: "2-digit", minute: "2-digit", hour12: false }).format(t * 1000);
export const dayLabel = (t, tz) => fmt(tz, { weekday: "short" }).format(t * 1000).replace(".", "");
export const dateLabel = (t, tz) => fmt(tz, { day: "numeric", month: "short" }).format(t * 1000).replace(".", "");
export const fullDate = (t, tz) => fmt(tz, { weekday: "long", day: "numeric", month: "long" }).format(t * 1000);

export function windDir(deg) {
  if (typeof deg !== "number") return "";
  return ["N", "NE", "E", "SE", "S", "SO", "O", "NO"][Math.round(deg / 45) % 8];
}

export function uvLevel(uv) {
  if (uv == null) return "Sin dato";
  if (uv < 3) return "Bajo";
  if (uv < 6) return "Moderado";
  if (uv < 8) return "Alto";
  if (uv < 11) return "Muy alto";
  return "Extremo";
}

export const num = v => typeof v === "number" && isFinite(v);
export const r0 = v => num(v) ? Math.round(v) : "--";
export function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
