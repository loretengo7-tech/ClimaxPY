// CLIMA PY — Módulo de ALERTAS (Fase 1). Independiente: si falla, el resto de la app sigue igual.
//
// Fuentes (verificadas el 13/12/2026):
//  1) OFICIAL — DMH/DINAC, API REST pública de www.meteorologia.gov.py (WordPress, CORS habilitado):
//     /wp-json/wp/v2/publish  (boletines: "Boletín Especial por Sistema de Tormentas", ríos, etc.)
//     /wp-json/wp/v2/today_weather (tiempo de hoy) · /wp-json/wp/v2/sigmet (SIGMET aeronáuticos)
//     El "aviso meteorológico vigente" de /avisos/ NO está expuesto en la API: se enlaza a la página oficial.
//  2) AUTOMATIZADO — Riesgo estimado con el pronóstico de modelos de Open-Meteo (consulta propia, liviana).
//     Criterios propios de CLIMA PY, publicados en pantalla. NO son umbrales oficiales.
// Nunca se generan alertas de tornado, granizo, inundación ni sequía de forma automática.

const $ = id => document.getElementById(id);
const DMH = "https://www.meteorologia.gov.py/wp-json/wp/v2/";
const LS_HIST = "climapy:alert-history";
const LS_DMH = "climapy:dmh";
const TZ = "America/Asuncion";

const A = { place: null, ctrl: null, req: 0, official: null, auto: [] };

// ---------- utilidades ----------
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const decode = s => { const t = document.createElement("textarea"); t.innerHTML = s; return t.value; };
const fmtDT = ms => new Intl.DateTimeFormat("es-PY", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(ms);
const fmtH = ms => new Intl.DateTimeFormat("es-PY", { timeZone: TZ, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(ms);

async function getJSON(url, signal, timeout = 12000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeout);
  const onAbort = () => c.abort();
  if (signal) signal.addEventListener("abort", onAbort);
  try {
    const r = await fetch(url, { signal: c.signal, headers: { Accept: "application/json" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.json();
  } finally { clearTimeout(t); if (signal) signal.removeEventListener("abort", onAbort); }
}

// ---------- criterios automatizados (publicados en la interfaz) ----------
// Cada regla: tipo, nivel (1 = precaución, 2 = peligro), condición sobre las próximas 48 h.
export const CRITERIA = [
  { id: "storm", name: "Tormentas", test: "El modelo pronostica código de tormenta (WMO 95–99) en alguna hora." },
  { id: "rain", name: "Lluvia intensa", test: "Nivel 1: ≥ 20 mm en una hora o ≥ 50 mm en 24 h. Nivel 2: ≥ 40 mm/h o ≥ 80 mm/24 h." },
  { id: "wind", name: "Vientos fuertes", test: "Nivel 1: ráfagas ≥ 60 km/h. Nivel 2: ráfagas ≥ 90 km/h." },
  { id: "heat", name: "Calor extremo", test: "Nivel 1: máxima ≥ 39 °C o sensación ≥ 42 °C. Nivel 2: máxima ≥ 42 °C." },
  { id: "cold", name: "Frío / heladas", test: "Nivel 1: mínima ≤ 3 °C. Nivel 2: mínima ≤ 0 °C (posible helada)." }
];

const ADVICE = {
  storm: ["Evitá espacios abiertos, árboles aislados y estructuras metálicas.", "Desconectá artefactos eléctricos sensibles.", "Asegurá objetos sueltos en patios y balcones."],
  rain: ["No cruces calles ni arroyos inundados, ni a pie ni en vehículo.", "Mantené limpias canaletas y desagües.", "Alejate de cauces de arroyos durante y después de la lluvia."],
  wind: ["Alejate de árboles, carteles y cables eléctricos.", "Asegurá techos livianos y objetos que puedan volar.", "Manejá con precaución, especialmente en rutas abiertas."],
  heat: ["Tomá agua con frecuencia aunque no tengas sed.", "Evitá el sol entre las 10 y las 17 h.", "Prestá atención a niños, personas mayores y mascotas."],
  cold: ["Abrigate en capas y protegé a personas mayores y niños.", "No uses braseros ni estufas a combustión en ambientes cerrados.", "Protegé cultivos y animales si se prevé helada."]
};

function evaluate(d) {
  const h = d.hourly, now = Date.now() / 1000, end = now + 48 * 3600, out = [];
  const idx = [];
  for (let i = 0; i < h.time.length; i++) if (h.time[i] >= now - 3600 && h.time[i] <= end) idx.push(i);
  if (!idx.length) return out;
  const push = (id, level, title, detail, from, to) => out.push({ id, level, title, detail, from: from * 1000, to: to * 1000 });
  const span = arr => [Math.min(...arr.map(i => h.time[i])), Math.max(...arr.map(i => h.time[i])) + 3600];
  const num = v => typeof v === "number" && isFinite(v);

  const storm = idx.filter(i => h.weather_code[i] >= 95);
  if (storm.length) { const [a, b] = span(storm); push("storm", 1, "Posibles tormentas", `${storm.length} h con tormenta pronosticada por el modelo.`, a, b); }

  const rainH = idx.filter(i => num(h.precipitation[i]) && h.precipitation[i] >= 20);
  let best24 = 0, at24 = idx[0];
  for (const i of idx) { let s = 0; for (let k = i; k < i + 24 && k < h.time.length; k++) s += h.precipitation[k] || 0; if (s > best24) { best24 = s; at24 = i; } }
  const maxH = Math.max(0, ...idx.map(i => h.precipitation[i] || 0));
  if (rainH.length || best24 >= 50) {
    const lvl = maxH >= 40 || best24 >= 80 ? 2 : 1;
    const [a, b] = rainH.length ? span(rainH) : [h.time[at24], h.time[at24] + 86400];
    push("rain", lvl, lvl === 2 ? "Lluvia muy intensa" : "Lluvia intensa", `Máximo horario ${maxH.toFixed(1)} mm · acumulado 24 h hasta ${best24.toFixed(0)} mm.`, a, b);
  }

  const gust = idx.filter(i => num(h.wind_gusts_10m[i]) && h.wind_gusts_10m[i] >= 60);
  if (gust.length) {
    const mx = Math.max(...gust.map(i => h.wind_gusts_10m[i]));
    const [a, b] = span(gust);
    push("wind", mx >= 90 ? 2 : 1, mx >= 90 ? "Ráfagas muy fuertes" : "Ráfagas fuertes", `Ráfagas de hasta ${Math.round(mx)} km/h.`, a, b);
  }

  const tmax = Math.max(...idx.map(i => h.temperature_2m[i]).filter(num));
  const app = Math.max(...idx.map(i => h.apparent_temperature[i]).filter(num));
  if (tmax >= 39 || app >= 42) {
    const hot = idx.filter(i => h.temperature_2m[i] >= 37);
    const [a, b] = span(hot.length ? hot : idx);
    push("heat", tmax >= 42 ? 2 : 1, tmax >= 42 ? "Calor extremo" : "Calor intenso", `Máxima prevista ${Math.round(tmax)} °C · sensación hasta ${Math.round(app)} °C.`, a, b);
  }
  const tmin = Math.min(...idx.map(i => h.temperature_2m[i]).filter(num));
  if (tmin <= 3) {
    const cold = idx.filter(i => h.temperature_2m[i] <= 5);
    const [a, b] = span(cold.length ? cold : idx);
    push("cold", tmin <= 0 ? 2 : 1, tmin <= 0 ? "Posible helada" : "Frío intenso", `Mínima prevista ${Math.round(tmin)} °C.`, a, b);
  }
  return out.sort((x, y) => y.level - x.level);
}

// ---------- carga ----------
async function loadAuto(place) {
  const my = ++A.req;
  if (A.ctrl) A.ctrl.abort();
  A.ctrl = new AbortController();
  setAutoState("loading", "Analizando pronóstico…");
  const url = "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
    latitude: place.lat.toFixed(4), longitude: place.lon.toFixed(4),
    hourly: "temperature_2m,apparent_temperature,precipitation,weather_code,wind_gusts_10m",
    forecast_days: "3", timezone: "auto", timeformat: "unixtime"
  });
  try {
    const d = await getJSON(url, A.ctrl.signal, 15000);
    if (my !== A.req) return;
    if (!d.hourly || !Array.isArray(d.hourly.time)) throw new Error("Respuesta incompleta");
    A.auto = evaluate(d);
    A.autoAt = Date.now();
    document.dispatchEvent(new CustomEvent("climapy:alerts", { detail: A.auto.filter(a => a.level >= 2).map(a => ({ key: "auto:" + place.name + a.id + Math.round(a.from / 36e5), title: "CLIMA PY · " + a.title, body: `${place.name}: ${a.detail} (estimación automática, no oficial)` })) }));
    renderAuto();
    record(A.auto.map(a => ({ kind: "auto", place: place.name, title: a.title, level: a.level, at: Date.now(), from: a.from })));
  } catch (e) {
    if (e.name === "AbortError" && my !== A.req) return;
    if (my !== A.req) return;
    A.auto = null;
    setAutoState("error", "No se pudo analizar el pronóstico ahora.");
    $("alAuto").innerHTML = `<div class="al-empty">Sin análisis automático. <button class="link" id="alRetry">Reintentar</button></div>`;
    $("alRetry").onclick = () => loadAuto(A.place);
    updateBanner();
  }
}

async function loadOfficial() {
  // Caché local 15 min para no repetir consultas al servidor de la DMH.
  try {
    const c = JSON.parse(localStorage.getItem(LS_DMH) || "null");
    if (c && Date.now() - c.at < 15 * 60e3) { A.official = c.data; renderOfficial(true); return; }
  } catch (_) {}
  setOffState("loading", "Consultando DMH…");
  try {
    const [pub, today, sig] = await Promise.all([
      getJSON(DMH + "publish?per_page=40&_fields=id,date,date_gmt,title,link,acf"),
      getJSON(DMH + "today_weather?per_page=1&_fields=date,acf").catch(() => []),
      getJSON(DMH + "sigmet?per_page=3&_fields=date,title,acf").catch(() => [])
    ]);
    const aviso = await fetch("/proxy/dmh/avisos").then(r => r.ok ? r.text() : null).then(parseAviso).catch(() => null);
    A.official = { pub, today, sig, aviso, at: Date.now() };
    try { localStorage.setItem(LS_DMH, JSON.stringify({ at: Date.now(), data: A.official })); } catch (_) {}
    renderOfficial(false);
  } catch (e) {
    let c = null;
    try { c = JSON.parse(localStorage.getItem(LS_DMH) || "null"); } catch (_) {}
    if (c) { A.official = c.data; renderOfficial(true, true); return; }
    setOffState("error", "DMH no respondió");
    $("alOfficial").innerHTML = `<div class="al-empty">No se pudo consultar a la DMH. Consultá directamente <a href="https://www.meteorologia.gov.py/avisos/" target="_blank" rel="noopener noreferrer">meteorologia.gov.py/avisos</a>. <button class="link" id="alOffRetry">Reintentar</button></div>`;
    $("alOffRetry").onclick = () => { localStorage.removeItem(LS_DMH); loadOfficial(); };
    updateBanner();
  }
}

// Página oficial /avisos/ (HTML) leída vía proxy de Netlify. Si no hay aviso dice "No hay aviso meteorológico vigente".
export function parseAviso(html) {
  if (!html) return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,style,nav,header,footer").forEach(n => n.remove());
  const txt = (doc.body ? doc.body.textContent : "").replace(/\s+/g, " ");
  const i = txt.search(/Detalle de Aviso Meteorol[oó]gico/i);
  if (i < 0) return null;
  let part = txt.slice(i).replace(/Detalle de Aviso Meteorol[oó]gico/i, "").trim();
  const end = part.search(/Inicio Aviso meteorol[oó]gico|Pron[oó]stico del interior|Centro Meteorol[oó]gico Nacional/i);
  if (end > 0) part = part.slice(0, end).trim();
  if (/no hay aviso/i.test(part.slice(0, 60))) return { active: false, text: part.slice(0, 80) };
  return part.length > 10 ? { active: true, text: part } : null;
}

// ---------- render ----------
const LEVEL = { 1: ["Precaución", "l1"], 2: ["Peligro", "l2"], 3: ["Oficial", "l3"] };

function renderAuto() {
  const list = A.auto || [];
  setAutoState(list.length ? "warn" : "ok", list.length ? `${list.length} riesgo(s) estimado(s)` : "Sin riesgos estimados");
  $("alAuto").innerHTML = list.length ? list.map(a => `
    <details class="al-card ${LEVEL[a.level][1]}">
      <summary>
        <span class="al-ico al-${a.id}" aria-hidden="true"></span>
        <span class="al-main"><b>${esc(a.title)}</b><small>${esc(A.place.name)} · ${fmtH(a.from)} → ${fmtH(a.to)}</small></span>
        <span class="al-lvl">${LEVEL[a.level][0]}</span>
      </summary>
      <div class="al-body">
        <p>${esc(a.detail)}</p>
        <p class="al-type">Tipo: <b>Riesgo estimado por modelos</b> · Fuente: Open-Meteo · Emitido ${fmtDT(A.autoAt)}. No es una alerta oficial.</p>
        <ul>${ADVICE[a.id].map(x => `<li>${esc(x)}</li>`).join("")}</ul>
        <button class="al-share" data-share="${esc(a.title + " en " + A.place.name + " (" + fmtH(a.from) + "). Estimación automática de CLIMA PY, no oficial. Consultá la DMH: meteorologia.gov.py")}">Compartir</button>
      </div>
    </details>`).join("")
    : `<div class="al-empty ok">Ningún criterio automático se cumple en las próximas 48 h para <b>${esc(A.place.name)}</b>. Esto no descarta fenómenos locales: seguí siempre los avisos oficiales.</div>`;
  updateBanner();
}

function renderOfficial(cached, stale) {
  const o = A.official, now = Date.now();
  const items = (o.pub || []).map(p => ({ title: decode(p.title.rendered), date: Date.parse(p.date_gmt ? p.date_gmt + "Z" : p.date + "-03:00"), link: p.link, file: p.acf && p.acf.file }));
  const special = items.filter(i => /especial|alerta|aviso/i.test(i.title) && !/caacup/i.test(i.title));
  const recentSpecial = special.filter(i => now - i.date < 48 * 3600e3);
  const rivers = items.find(i => /altura de r[ií]os/i.test(i.title));
  A.officialActive = (o.aviso && o.aviso.active ? [{ title: "Aviso meteorológico vigente: " + o.aviso.text.slice(0, 90), date: o.at }] : []).concat(recentSpecial);
  document.dispatchEvent(new CustomEvent("climapy:alerts", { detail: A.officialActive.map(i => ({ key: "off:" + i.title + i.date, title: "⚠️ DMH · oficial", body: i.title })) }));
  const t = o.today && o.today[0] && o.today[0].acf;
  const sig = (o.sig || []).filter(s => now - Date.parse(s.date + "-03:00") < 6 * 3600e3);

  setOffState(recentSpecial.length ? "warn" : "ok", (stale ? "Sin conexión · " : "") + (recentSpecial.length ? "Boletín especial reciente" : "Conectado") + (cached ? " · guardado " + new Intl.DateTimeFormat("es-PY", { hour: "2-digit", minute: "2-digit", hour12: false }).format(o.at) : ""));
  let html = "";
  html += o.aviso && o.aviso.active
    ? `<a class="al-card l3 al-doc al-vigente" href="https://www.meteorologia.gov.py/avisos/" target="_blank" rel="noopener noreferrer"><span class="al-ico al-official" aria-hidden="true"></span><span class="al-main"><b>AVISO METEOROLÓGICO VIGENTE · DMH</b><small>${esc(o.aviso.text.slice(0, 420))}</small></span><span class="al-lvl">Oficial</span></a>`
    : `<a class="al-official-link" href="https://www.meteorologia.gov.py/avisos/" target="_blank" rel="noopener noreferrer"><b>${o.aviso ? "DMH: no hay aviso meteorológico vigente" : "Ver aviso meteorológico vigente (DMH)"}</b><small>${o.aviso ? "Leído de la página oficial de avisos · " + fmtDT(o.at) : "No se pudo leer la página oficial; tocá para abrirla."}</small></a>`;
  html += recentSpecial.length
    ? recentSpecial.map(i => `<a class="al-card l3 al-doc" href="${esc(i.file || i.link)}" target="_blank" rel="noopener noreferrer"><span class="al-ico al-official" aria-hidden="true"></span><span class="al-main"><b>${esc(i.title)}</b><small>DMH/DINAC · emitido ${fmtDT(i.date)} · documento oficial (PDF)</small></span><span class="al-lvl">Oficial</span></a>`).join("")
    : `<div class="al-empty ok">Sin boletines especiales de la DMH en las últimas 48 h.</div>`;
  if (sig.length) html += sig.map(s => `<div class="al-card l3 al-sig"><span class="al-ico al-storm" aria-hidden="true"></span><span class="al-main"><b>${esc(decode(s.title.rendered))} · aeronáutico</b><small>DMH · ${fmtDT(Date.parse(s.date + "-03:00"))} · ${/TS/.test(s.acf.informacion || "") ? "tormentas observadas en la región de información de vuelo" : "fenómeno significativo"}</small><code>${esc(s.acf.informacion || "")}</code></span></div>`).join("");
  if (t) html += `<div class="al-today"><b>Tiempo de hoy según la DMH</b> (${esc(t.fecha || "")})<p>${esc(t.primera_hora || "")}: ${esc(t.texto_primera_hora || "")} <span class="muted">${esc(t.temp_primera_hora || "")} °C</span></p><p>${esc(t.segunda_hora || "")}: ${esc(t.texto_segunda_hora || "")} <span class="muted">${esc(t.temp_segunda_hora || "")} °C</span></p></div>`;
  if (rivers) html += `<a class="al-mini-link" href="${esc(rivers.file || rivers.link)}" target="_blank" rel="noopener noreferrer">📄 ${esc(rivers.title)} (DMH)</a>`;
  $("alOfficial").innerHTML = html;
  if (!cached) record(recentSpecial.map(i => ({ kind: "official", place: "Paraguay", title: i.title, level: 3, at: i.date, from: i.date, link: i.file || i.link })));
  updateBanner();
}

function updateBanner() {
  const b = $("alertBanner");
  const off = A.officialActive || [], auto = A.auto || [];
  const top = auto[0];
  if (off.length) {
    b.className = "alert-banner l3"; b.hidden = false;
    b.innerHTML = `<span class="ab-dot"></span><span><b>Boletín especial oficial DMH</b> · ${esc(off[0].title)}</span><a href="#alertas">Ver</a>`;
  } else if (top) {
    b.className = "alert-banner " + LEVEL[top.level][1]; b.hidden = false;
    b.innerHTML = `<span class="ab-dot"></span><span><b>${esc(top.title)}</b> en ${esc(A.place.name)} · estimación automática</span><a href="#alertas">Ver</a>`;
  } else b.hidden = true;
  const n = off.length + auto.length;
  const badge = $("navAlertBadge");
  if (badge) { badge.textContent = n; badge.hidden = !n; }
}

function setAutoState(kind, text) { const el = $("alAutoState"); el.dataset.kind = kind; el.textContent = text; }
function setOffState(kind, text) { const el = $("alOffState"); el.dataset.kind = kind; el.textContent = text; }

// ---------- historial (solo en este dispositivo) ----------
function record(entries) {
  if (!entries.length) return;
  let h = [];
  try { h = JSON.parse(localStorage.getItem(LS_HIST) || "[]"); } catch (_) {}
  for (const e of entries) {
    if (!h.some(x => x.title === e.title && x.place === e.place && Math.abs(x.from - e.from) < 6 * 3600e3)) h.unshift(e);
  }
  h = h.filter(x => Date.now() - x.at < 30 * 864e5).slice(0, 60);
  try { localStorage.setItem(LS_HIST, JSON.stringify(h)); } catch (_) {}
  renderHistory(h);
}
function renderHistory(h) {
  if (!h) { try { h = JSON.parse(localStorage.getItem(LS_HIST) || "[]"); } catch (_) { h = []; } }
  $("alHistory").innerHTML = h.length ? h.map(x => `<li class="${x.kind}"><span>${x.kind === "official" ? "Oficial" : "Estimado"}</span><b>${esc(x.title)}</b> · ${esc(x.place)}<small>${fmtDT(x.from)}</small></li>`).join("") : "<li class=\"none\">Todavía no hay registros en este dispositivo.</li>";
}

// ---------- inicio ----------
function init() {
  if (!$("alertas")) return;
  $("alCriteria").innerHTML = CRITERIA.map(c => `<li><b>${c.name}:</b> ${c.test}</li>`).join("") + "<li><b>No se estiman automáticamente:</b> tornados, granizo, inundaciones, crecidas ni sequías. Para esos fenómenos solo vale la información oficial.</li>";
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-share]");
    if (!b) return;
    const text = b.dataset.share;
    if (navigator.share) navigator.share({ title: "CLIMA PY", text, url: location.origin }).catch(() => {});
    else if (navigator.clipboard) navigator.clipboard.writeText(text + " " + location.origin).then(() => { b.textContent = "Copiado ✓"; });
  });
  document.addEventListener("climapy:place", e => { A.place = e.detail; $("alPlace").textContent = A.place.name; loadAuto(A.place); });
  // Si la app ya eligió localidad antes de que cargue este módulo:
  try { const p = JSON.parse(localStorage.getItem("climapy:place") || "null"); if (p && !A.place) { A.place = p; $("alPlace").textContent = p.name; loadAuto(p); } } catch (_) {}
  renderHistory();
  loadOfficial();
  setInterval(() => { if (!document.hidden && A.place) { loadAuto(A.place); loadOfficial(); } }, 20 * 60e3);
}

try { init(); } catch (e) { console.error("Módulo de alertas desactivado:", e); }
