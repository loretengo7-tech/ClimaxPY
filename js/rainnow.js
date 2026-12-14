// "¿Llueve ahora en tu zona?": junta varias fuentes, cada una etiquetada por su tipo.
// Medido (estaciones DMH) · satélite (rayos GOES) · radar (RainViewer, solo donde hay cobertura)
// · estimado (modelo Open-Meteo) · reportes de usuarios (anónimos, no verificados, 1 h).
// Cada fuente puede fallar sola sin romper la tarjeta.
const API = "https://climapy-push.animestudio-ai.workers.dev/lluvia";
const RAW = "https://raw.githubusercontent.com/loretengo7-tech/ClimaxPY/rayos/lightning.json";
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const km = (a, b, c, d) => { const R = 6371, r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const CITIES = { "Asunción": [-25.2867, -57.647], "Ciudad del Este": [-25.5097, -54.6111], "Encarnación": [-27.3306, -55.8667], "Concepción": [-23.4064, -57.4344], "Pedro Juan Caballero": [-22.5472, -55.7333], "Villarrica": [-25.7495, -56.4352], "Coronel Oviedo": [-25.4475, -56.4402], "Pilar": [-26.8569, -58.3006], "San Pedro del Ycuamandiyú": [-24.0911, -57.0819] };
const R = { place: null, busy: false };

async function getJSON(url, ms = 12000, opt = {}) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { ...opt, signal: c.signal }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}

async function stations(p) {
  const d = await getJSON("/proxy/dmh/emas", 20000), out = [];
  for (const e of Object.values(d.estaciones || {})) {
    const m = e.metadatos || {}, o = e.ultima_observacion || {};
    const t = Date.parse((o.fecha && o.fecha.utc || "").replace("+0000", "Z")), P = o.precipitacion && o.precipitacion.valor;
    if (!t || Date.now() - t > 90 * 6e4 || typeof P !== "number" || P < 0 || P > 300 || typeof m.latitud !== "number") continue;
    const dk = km(p.lat, p.lon, m.latitud, m.longitud);
    if (dk <= 25) out.push({ name: m.ciudad || m.nombre || "Estación", d: dk, rain: P, t });
  }
  out.sort((a, b) => a.d - b.d);
  if (!out.length) return { kind: "Medido", state: null, txt: "Sin estación DMH con dato reciente a menos de 25 km." };
  const wet = out.filter(s => s.rain > 0);
  return wet.length
    ? { kind: "Medido", state: 1, txt: wet.slice(0, 2).map(s => `${esc(s.name)} (${s.d.toFixed(0)} km): ${s.rain} mm en su última lectura`).join(" · ") }
    : { kind: "Medido", state: 0, txt: `0 mm en ${out.slice(0, 2).map(s => `${esc(s.name)} (${s.d.toFixed(0)} km)`).join(" y ")}. Una estación mide un solo punto: puede llover a pocos km.` };
}

async function lightning(p) {
  const j = await getJSON(RAW + "?t=" + Math.floor(Date.now() / 3e5), 10000);
  if (!j.updated || Date.now() - Date.parse(j.updated) > 40 * 6e4) return { kind: "Satélite", state: null, txt: "Datos de rayos desactualizados." };
  const hit = Object.keys(j.cities || {}).filter(n => CITIES[n] && km(p.lat, p.lon, ...CITIES[n]) < 40);
  return hit.length
    ? { kind: "Satélite", state: 1, txt: `⚡ Rayos detectados cerca de ${hit.map(esc).join(", ")} en la última hora (GOES-19). Suele indicar tormenta.` }
    : { kind: "Satélite", state: null, txt: "Sin rayos detectados cerca en la última hora (no descarta lluvia sin tormenta)." };
}

function tileXY(lat, lon, z) {
  const n = 2 ** z, x = (lon + 180) / 360 * n, r = lat * Math.PI / 180, y = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n;
  return { x: Math.floor(x), y: Math.floor(y), px: Math.floor((x % 1) * 256), py: Math.floor((y % 1) * 256) };
}
async function pixel(url, px, py) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 10000);
  try {
    const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error("HTTP " + r.status);
    const bmp = await createImageBitmap(await r.blob()), cv = document.createElement("canvas"); cv.width = cv.height = 256;
    const g = cv.getContext("2d"); g.drawImage(bmp, 0, 0);
    // Máximo alfa en un cuadrado de ±6 px (~±7 km a z7) para no depender de un solo píxel.
    const d = g.getImageData(Math.max(0, px - 6), Math.max(0, py - 6), 13, 13).data; let a = 0;
    for (let i = 3; i < d.length; i += 4) a = Math.max(a, d[i]);
    return a;
  } finally { clearTimeout(t); }
}
async function radar(p) {
  const z = 7, T = tileXY(p.lat, p.lon, z);
  const cov = await pixel(`https://tilecache.rainviewer.com/v2/coverage/0/256/${z}/${T.x}/${T.y}/0/0_0.png`, T.px, T.py);
  if (cov < 128) return { kind: "Radar", state: null, txt: "Tu zona no tiene cobertura de radar meteorológico (la mayor parte de Paraguay no la tiene)." };
  const j = await getJSON("https://api.rainviewer.com/public/weather-maps.json", 9000);
  const last = j.radar && j.radar.past && j.radar.past.at(-1); if (!last) throw new Error("sin cuadros");
  const a = await pixel(`${j.host}${last.path}/256/${z}/${T.x}/${T.y}/2/0_0.png`, T.px, T.py);
  const m = Math.round((Date.now() / 1e3 - last.time) / 60);
  return a > 0 ? { kind: "Radar", state: 1, txt: `El radar muestra precipitación en tu zona (imagen de hace ${m} min).` }
               : { kind: "Radar", state: 0, txt: `El radar no muestra precipitación en tu zona (imagen de hace ${m} min).` };
}

async function model(p) {
  const j = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&current=precipitation,rain,showers&timezone=America%2FAsuncion`, 10000);
  const c = j.current || {}, v = Math.max(c.precipitation || 0, (c.rain || 0) + (c.showers || 0));
  return { kind: "Estimado", state: v > 0 ? 1 : 0, txt: v > 0 ? `El modelo calcula ${v.toFixed(1)} mm en el último intervalo.` : "El modelo no calcula lluvia ahora. Es una estimación, no una medición." };
}

async function crowd(p) {
  const j = await getJSON(`${API}?lat=${p.lat.toFixed(3)}&lon=${p.lon.toFixed(3)}`, 9000);
  const rs = (j.reports || []).filter(r => r.m <= 45);
  if (!rs.length) return { kind: "Usuarios", state: null, txt: "Nadie reportó en tu zona en los últimos 45 min. ¡Sé el primero!" };
  const yes = rs.filter(r => r.r > 0).length, strong = rs.filter(r => r.r === 2).length, no = rs.length - yes;
  return { kind: "Usuarios", state: yes > no ? 1 : yes < no ? 0 : null, txt: `${yes} dice${yes === 1 ? "" : "n"} que llueve${strong ? ` (${strong} fuerte)` : ""}, ${no} que no · últimos 45 min. Reportes anónimos, no verificados.` };
}

const ICON = { Medido: "📏", Satélite: "🛰️", Radar: "📡", Estimado: "🧮", Usuarios: "👥" };
function verdict(rows) {
  const by = k => rows.find(r => r.kind === k && r.state !== null);
  const strong = ["Medido", "Radar", "Satélite"].map(by).find(r => r && r.state === 1);
  if (strong) return ["🌧️", "Sí, está lloviendo cerca", "wet"];
  const ppl = by("Usuarios");
  if (ppl && ppl.state === 1) return ["🌦️", "Probablemente sí (según vecinos)", "wet"];
  const est = by("Estimado");
  if (by("Medido") || by("Radar") || (ppl && ppl.state === 0)) return est && est.state === 1 ? ["🌥️", "Señales mixtas", "mix"] : ["🌤️", "No se registra lluvia cerca", "dry"];
  if (est) return est.state ? ["🌦️", "Posible lluvia (solo estimación)", "mix"] : ["🌤️", "Sin lluvia estimada", "dry"];
  return ["❔", "Sin datos suficientes", "mix"];
}

async function run() {
  const p = R.place, box = $("rnBody"); if (!p || !box || R.busy) return;
  R.busy = true; $("rnPlace").textContent = p.name || "tu zona";
  box.innerHTML = `<div class="muted small">Consultando fuentes…</div>`;
  const names = ["Medido", "Satélite", "Radar", "Estimado", "Usuarios"];
  const res = await Promise.allSettled([stations(p), lightning(p), radar(p), model(p), crowd(p)]);
  const rows = res.map((r, i) => r.status === "fulfilled" ? r.value : { kind: names[i], state: null, txt: "Fuente no disponible ahora.", err: 1 });
  const [ic, label, cls] = verdict(rows);
  box.innerHTML = `<div class="rn-v rn-${cls}"><span class="rn-ic">${ic}</span><b>${label}</b></div>
    <ul class="rn-src">${rows.map(r => `<li><span class="rn-k">${ICON[r.kind]} ${r.kind}</span> <span class="${r.err ? "muted" : ""}">${r.txt}</span></li>`).join("")}</ul>
    <small class="muted">Actualizado ${new Date().toLocaleTimeString("es-PY", { hour: "2-digit", minute: "2-digit" })}. Combinamos fuentes porque ninguna es perfecta: las estaciones miden un punto, el radar no cubre casi todo el país y el modelo es una estimación.</small>`;
  R.busy = false;
}

async function report(r, btn) {
  const p = R.place, msg = $("rnMsg"); if (!p) return;
  document.querySelectorAll(".rn-btns button").forEach(b => b.disabled = true);
  try {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 9000);
    const res = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lat: +p.lat.toFixed(3), lon: +p.lon.toFixed(3), r }), signal: c.signal }).finally(() => clearTimeout(t));
    const j = await res.json().catch(() => ({}));
    msg.textContent = res.ok && j.ok ? "¡Gracias! Tu reporte ayuda a tus vecinos durante la próxima hora." : (j.error || "No se pudo enviar ahora.");
    if (res.ok) { localStorage.setItem("climapy:rnLast", Date.now()); R.busy = false; run(); }
  } catch (_) { msg.textContent = "Sin conexión: no se pudo enviar."; }
  setTimeout(() => document.querySelectorAll(".rn-btns button").forEach(b => b.disabled = false), 10 * 6e4 - (Date.now() - (+localStorage.getItem("climapy:rnLast") || 0)) > 0 ? 3000 : 0);
}

function init() {
  if (!$("rnBody")) return;
  try { R.place = JSON.parse(localStorage.getItem("climapy:place") || "null"); } catch (_) {}
  if (!R.place) R.place = { name: "Asunción", lat: -25.2867, lon: -57.647 };
  document.addEventListener("climapy:place", e => { if (e.detail && typeof e.detail.lat === "number") { R.place = e.detail; R.busy = false; run(); } });
  document.querySelectorAll(".rn-btns button").forEach(b => b.addEventListener("click", () => report(+b.dataset.r, b)));
  $("rnRefresh").addEventListener("click", () => { R.busy = false; run(); });
  run();
  setInterval(() => { if (!document.hidden) run(); }, 10 * 6e4);
}
try { init(); } catch (e) { const b = $("rnBody"); if (b) b.textContent = "No se pudo cargar este módulo."; }
