// PARAGUAY EN VIVO — centraliza información pública verificable.
//  · Publicaciones oficiales de la DMH (API WordPress pública, CORS).
//  · Fenómenos observados ahora en aeropuertos (METAR, NOAA AWC, vía proxy de Netlify).
//  · Eventos naturales confirmados por NASA EONET (lo comparte el módulo de reportes).
//  · Accesos directos a organismos oficiales: no tienen API pública de datos abiertos verificada,
//    así que solo se enlazan (no se muestran datos que no podemos comprobar).
import { whenVisible } from "./loader.js";

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const decode = s => { const t = document.createElement("textarea"); t.innerHTML = s; return t.value; };
const WXM = { TS: "⛈️ Tormenta", TSRA: "⛈️ Tormenta con lluvia", VCTS: "⛈️ Tormenta en las cercanías", RA: "🌧️ Lluvia", "+RA": "🌧️ Lluvia fuerte", "-RA": "🌦️ Lluvia débil", SHRA: "🌦️ Chubascos", DZ: "🌦️ Llovizna", FG: "🌫️ Niebla", BR: "🌫️ Neblina", FU: "🔥 Humo", HZ: "🌫️ Bruma" };

async function getJSON(url, t0 = 15000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), t0);
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}

async function feed() {
  const el = $("lvFeed");
  try {
    const [pub, posts] = await Promise.all([
      getJSON("https://www.meteorologia.gov.py/wp-json/wp/v2/publish?per_page=12&_fields=date,title,link,acf"),
      getJSON("https://www.meteorologia.gov.py/wp-json/wp/v2/posts?per_page=5&_fields=date,title,link").catch(() => [])
    ]);
    const items = [...pub, ...posts].map(p => ({ d: Date.parse(p.date + "-03:00"), t: decode(p.title.rendered), u: (p.acf && p.acf.file) || p.link }))
      .sort((a, b) => b.d - a.d).slice(0, 12);
    el.innerHTML = items.map(i => `<li><a href="${esc(i.u)}" target="_blank" rel="noopener noreferrer"><b>${esc(i.t)}</b></a><small>DMH · ${new Date(i.d).toLocaleString("es-PY", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })}</small></li>`).join("");
  } catch (e) { el.innerHTML = '<li class="muted">No se pudo leer el canal oficial de la DMH ahora.</li>'; }
}

async function observed() {
  const el = $("lvObs");
  try {
    const d = await getJSON("/proxy/metar?" + new URLSearchParams({ bbox: "-28.5,-63,-19,-53.5", format: "json", hours: "2" }));
    const seen = new Set(), rows = [];
    d.sort((a, b) => Date.parse(b.reportTime) - Date.parse(a.reportTime)).forEach(m => {
      if (seen.has(m.icaoId)) return; seen.add(m.icaoId);
      const codes = (m.wxString || "").split(" ").filter(Boolean);
      const txt = codes.map(c => WXM[c] || WXM[c.replace(/^[-+]/, "")]).filter(Boolean);
      const gust = m.wgst ? Math.round(m.wgst * 1.852) : null;
      if (txt.length || (gust && gust >= 50)) rows.push(`<li><b>${esc(m.icaoId)}</b> ${esc((m.name || "").split(",")[0])}: ${txt.join(", ")}${gust ? ` · ráfagas ${gust} km/h` : ""}<small>Observado ${new Date(m.reportTime).toLocaleTimeString("es-PY", { hour: "2-digit", minute: "2-digit", hour12: false })} · METAR</small></li>`);
    });
    el.innerHTML = rows.length ? rows.join("") : `<li class="muted">Ningún aeropuerto de la región reporta lluvia, tormenta, niebla ni ráfagas fuertes ahora (${seen.size} estaciones).</li>`;
  } catch (e) { el.innerHTML = '<li class="muted">Observaciones no disponibles ahora.</li>'; }
}

function eonet(events) {
  $("lvEvents").innerHTML = events.length ? events.slice(0, 6).map(ev => { const g = ev.geometry[ev.geometry.length - 1]; return `<li><b>${esc(ev.title)}</b><small>NASA EONET · ${esc(ev.categories.map(c => c.title).join(", "))} · ${new Date(g.date).toLocaleDateString("es-PY")}</small></li>`; }).join("") : '<li class="muted">Sin eventos naturales abiertos en la región según NASA EONET.</li>';
}

function init() {
  if (!$("envivo")) return;
  document.addEventListener("climapy:eonet", e => eonet(e.detail));
  whenVisible($("envivo"), () => {
    feed(); observed();
    if (!document.querySelector("#eoList li")) fetch("https://eonet.gsfc.nasa.gov/api/v3/events?status=open&bbox=-63,-19,-54,-28&limit=20").then(r => r.json()).then(j => eonet((j.events || []).filter(ev => ev.geometry && ev.geometry.length && Date.now() - Date.parse(ev.geometry[ev.geometry.length - 1].date) < 30 * 864e5))).catch(() => eonet([]));
    setInterval(() => { if (!document.hidden) { feed(); observed(); } }, 15 * 60e3);
  }, "300px");
}

try { init(); } catch (e) { console.error("Paraguay en vivo desactivado:", e); }
