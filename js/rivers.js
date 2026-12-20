// RÍO PY — Monitoreo de ríos.
// Fuentes:
//  · OFICIAL: DMH/DINAC, alturas diarias de estaciones convencionales, con mínimos y máximos históricos
//    https://www.meteorologia.gov.py/nivel-rio/indexconvencional.php (leído vía el proxy de Netlify /proxy/dmh/).
//    Historial: vermas_convencional.php?code=…&page=N (15 días por página, serie en JSON "php_vars").
//  · MODELO: GloFAS (Copernicus) vía Open-Meteo Flood API — caudal pronosticado (m³/s), 30 días.
//    https://open-meteo.com/en/docs/flood-api
// No se inventan umbrales de alerta: solo se muestran los récords históricos oficiales de cada estación.
import { whenVisible } from "./loader.js";

const $ = id => document.getElementById(id);
const BASE = "/proxy/dmh/nivel-rio/";
const LS = "climapy:rios";
const R = { list: [], sel: null };
const num = v => typeof v === "number" && isFinite(v);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Estaciones paraguayas principales y su río (para agrupar y para la consulta GloFAS).
const RIVER = {
  "Bahía Negra": ["Paraguay", -20.23, -58.17], "Fuerte Olimpo": ["Paraguay", -21.04, -57.87], "Isla Margarita": ["Paraguay", -21.0, -57.8],
  "Vallemi": ["Paraguay", -22.16, -57.96], "Concepción": ["Paraguay", -23.41, -57.45], "Rosario": ["Paraguay", -24.45, -57.15],
  "Asunción": ["Paraguay", -25.27, -57.67], "Villeta": ["Paraguay", -25.51, -57.58], "Alberdi": ["Paraguay", -26.19, -58.14],
  "Pilar": ["Paraguay", -26.86, -58.31], "Humaitá": ["Paraguay", -27.07, -58.52],
  "Encarnación": ["Paraná", -27.33, -55.88], "Ayolas": ["Paraná", -27.39, -56.85], "Cerrito": ["Paraná", -27.3, -57.65], "Salto del Guairá": ["Paraná", -24.06, -54.3],
  "Pozo Hondo": ["Pilcomayo", -22.36, -62.6], "Pto. Ayolas": ["Paraná", -27.39, -56.85]
};
const riverOf = name => { const k = Object.keys(RIVER).find(k => name.toLowerCase().includes(k.toLowerCase().replace("pto. ", ""))); return k ? RIVER[k] : null; };

const parseM = s => { const m = /(-?\d+(?:[.,]\d+)?)\s*m/.exec(s || ""); return m ? parseFloat(m[1].replace(",", ".")) : null; };
const parseDate = s => { const m = /(\d{2})-(\d{2})-(\d{4})/.exec(s || ""); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };

async function getText(url, timeout = 20000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), timeout);
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.text(); }
  finally { clearTimeout(t); }
}

export function parseTable(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const rows = [];
  doc.querySelectorAll("tr").forEach(tr => {
    const td = tr.querySelectorAll("td");
    const a = tr.querySelector('a[href*="vermas_convencional"]');
    if (td.length < 6 || !a) return;
    const varTxt = td[3].textContent.trim();
    const up = !!td[3].querySelector(".fa-arrow-up"), down = !!td[3].querySelector(".fa-arrow-down");
    const cm = parseFloat((/(-?\d+)\s*cm/.exec(varTxt) || [])[1]);
    const [minV, minD] = td[4].textContent.split("-->");
    const [maxV, maxD] = td[5].textContent.split("-->");
    rows.push({
      name: td[0].textContent.trim(), date: parseDate(td[1].textContent), level: parseM(td[2].textContent),
      change: num(cm) ? (down ? -cm : cm) : null, dir: up ? 1 : down ? -1 : 0,
      min: parseM(minV), minDate: (minD || "").trim(), max: parseM(maxV), maxDate: (maxD || "").trim(),
      code: (/code=(\d+)/.exec(a.getAttribute("href")) || [])[1]
    });
  });
  return rows;
}

export function parseSeries(html) {
  const m = /var php_vars = (\{.*?\});/s.exec(html);
  if (!m) return null;
  const j = JSON.parse(m[1]);
  return (j.categories || []).map((d, i) => ({ date: parseDate(d), v: j.data[i] })).filter(p => p.date && num(p.v));
}

async function loadList() {
  const st = $("rvState");
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(LS) || "null"); } catch (_) {}
  if (cached && Date.now() - cached.at < 30 * 60e3) { R.list = cached.rows; renderList(cached.at, false); return; }
  st.dataset.kind = "loading"; st.textContent = "Consultando DMH…";
  try {
    const rows = parseTable(await getText(BASE + "indexconvencional.php"));
    if (!rows.length) throw new Error("Tabla vacía o cambió el formato");
    R.list = rows;
    try { localStorage.setItem(LS, JSON.stringify({ at: Date.now(), rows })); } catch (_) {}
    renderList(Date.now(), false);
  } catch (e) {
    console.warn("Río PY:", e);
    if (cached) { R.list = cached.rows; renderList(cached.at, true); return; }
    st.dataset.kind = "error"; st.textContent = "DMH no disponible";
    $("rvList").innerHTML = `<div class="al-empty">No se pudo leer la tabla oficial de la DMH. <a href="https://www.meteorologia.gov.py/nivel-rio/indexconvencional.php" target="_blank" rel="noopener noreferrer">Ver en el sitio oficial</a> · <button class="link" id="rvRetry">Reintentar</button></div>`;
    $("rvRetry").onclick = () => { localStorage.removeItem(LS); loadList(); };
  }
}

function renderList(at, stale) {
  const st = $("rvState");
  const today = new Date().toISOString().slice(0, 10);
  st.dataset.kind = stale ? "warn" : "ok";
  st.textContent = (stale ? "Sin conexión · " : "") + "Oficial DMH · " + new Date(at).toLocaleTimeString("es-PY", { hour: "2-digit", minute: "2-digit", hour12: false });
  const py = R.list.filter(r => !/brasil|argentina|bolivia/i.test(r.name));
  const ext = R.list.filter(r => /brasil|argentina|bolivia/i.test(r.name));
  const card = r => {
    const pos = num(r.min) && num(r.max) && num(r.level) ? Math.max(0, Math.min(100, ((r.level - r.min) / (r.max - r.min)) * 100)) : null;
    const old = r.date && (Date.parse(today) - Date.parse(r.date)) / 864e5 > 2;
    const rv = riverOf(r.name);
    return `<button class="rv-card${R.sel && R.sel.code === r.code ? " active" : ""}" data-code="${esc(r.code)}">
      <span class="rv-name"><b>${esc(r.name)}</b><small>${rv ? "Río " + rv[0] : ""}${old ? ' · <em class="old">dato del ' + esc(r.date) + "</em>" : ""}</small></span>
      <span class="rv-level">${num(r.level) ? r.level.toFixed(2) + " m" : "s/d"}</span>
      <span class="rv-chg ${r.dir > 0 ? "up" : r.dir < 0 ? "down" : ""}">${r.dir > 0 ? "▲" : r.dir < 0 ? "▼" : "="} ${num(r.change) ? Math.abs(r.change) + " cm" : ""}</span>
      ${pos != null ? `<span class="rv-range" title="Entre el mínimo (${r.min} m) y el máximo histórico (${r.max} m)"><i style="left:${pos}%"></i></span>` : ""}
    </button>`;
  };
  $("rvList").innerHTML = py.map(card).join("") + (ext.length ? `<details class="rv-ext"><summary>Estaciones aguas arriba (Brasil/Argentina) · ${ext.length}</summary>${ext.map(card).join("")}</details>` : "");
  if (!R.sel) { const a = R.list.find(r => /asunci/i.test(r.name)) || R.list[0]; if (a) select(a.code); }
  upstream();
}

// ⬆️ Lo que viene río arriba: subida de los últimos 14 días en estaciones de arriba + demora histórica hasta Asunción
// (data/rio-lag.json, calculado con ~10 años de alturas oficiales de la DMH por scripts/rio-lag.mjs). No es un pronóstico oficial.
async function upstream() {
  const list = $("rvList"); if (!list || R.upBusy) return; R.upBusy = true;
  try {
    const lag = await fetch("/data/rio-lag.json?v=1").then(r => r.json());
    const sts = lag.stations.filter(s => s.use).sort((a, b) => b.lagDays - a.lagDays);
    const rows = (await Promise.all(sts.map(async s => {
      const ser = await getText(`${BASE}vermas_convencional.php?code=${encodeURIComponent(s.code)}&page=1`).then(parseSeries).catch(() => null);
      if (!ser || ser.length < 2) return null;
      const a = ser[0], b = ser[ser.length - 1], days = (Date.parse(b.date) - Date.parse(a.date)) / 864e5;
      return days >= 10 ? { s, chg: b.v - a.v, days, last: b.date } : null;
    }))).filter(Boolean);
    if (!rows.length) return;
    const line = ({ s, chg, days }) => {
      const cm = Math.round(chg * 100), up = chg >= lag.riseM;
      return `<li class="${up ? "rv-up-warn" : ""}"><b>${esc(s.name)}</b>: ${cm > 0 ? "subió" : cm < 0 ? "bajó" : "sin cambio"} ${cm ? Math.abs(cm) + " cm" : ""} en ${Math.round(days)} días.
        ${up ? ` En el historial, subidas así llegaron a Asunción en <b>${s.lagDays <= 1 ? (s.lagDays ? "1 día" : "pocos días") : "unos " + s.lagDays + " días"}</b> y fueron seguidas por subida en Asunción el <b>${s.followedPct}%</b> de las veces (${s.rises} casos desde ${esc(s.from.slice(0, 4))}).` : ` <span class="muted">Llega a Asunción en ~${s.lagDays} día${s.lagDays === 1 ? "" : "s"}.</span>`}</li>`;
    };
    const anyUp = rows.some(r => r.chg >= lag.riseM);
    const box = document.createElement("details"); box.className = "rv-upstream"; box.open = anyUp;
    box.innerHTML = `<summary>${anyUp ? "⬆️" : "〰️"} Lo que viene río arriba hacia Asunción</summary><ul>${rows.map(line).join("")}</ul>
      <p class="muted small">Estimación con ${esc(lag.source)} de ~10 años (demora de mayor coincidencia entre cada estación y Asunción). No es un pronóstico oficial: ante una alerta, seguí a la DMH.</p>`;
    list.querySelector(".rv-upstream")?.remove(); list.prepend(box);
  } catch (e) { console.warn("Río arriba:", e); } finally { R.upBusy = false; }
}

async function select(code) {
  const r = R.list.find(x => x.code === code);
  if (!r) return;
  R.sel = r;
  document.querySelectorAll(".rv-card").forEach(b => b.classList.toggle("active", b.dataset.code === code));
  const box = $("rvDetail");
  box.innerHTML = `<div class="pp-wait"><span class="spinner"></span> Cargando historial de ${esc(r.name)}…</div>`;
  const pages = await Promise.all([1, 2, 3, 4].map(p => getText(`${BASE}vermas_convencional.php?code=${encodeURIComponent(code)}&page=${p}`).then(parseSeries).catch(() => null)));
  if (R.sel !== r) return;
  const map = new Map();
  pages.flat().filter(Boolean).forEach(p => map.set(p.date, p.v));
  const series = [...map.entries()].map(([date, v]) => ({ date, v })).sort((a, b) => a.date.localeCompare(b.date));
  const rv = riverOf(r.name);
  let flood = null;
  if (rv) flood = await loadFlood(rv[1], rv[2]).catch(() => null);
  if (R.sel !== r) return;
  renderDetail(r, series, flood, rv);
}

async function loadFlood(lat, lon) {
  const url = "https://flood-api.open-meteo.com/v1/flood?" + new URLSearchParams({ latitude: lat, longitude: lon, daily: "river_discharge,river_discharge_median,river_discharge_p25,river_discharge_p75", past_days: "30", forecast_days: "30" });
  const c = new AbortController(); const t = setTimeout(() => c.abort(), 15000);
  try {
    const res = await fetch(url, { signal: c.signal });
    const j = await res.json();
    if (!res.ok || !j.daily) throw new Error(j.reason || "HTTP " + res.status);
    return j.daily;
  } finally { clearTimeout(t); }
}

function lineChart(points, opts) {
  // points: [{x:number(ms), y}] ; opts: {min,max,lines:[{y,label,cls}], fmt}
  const W = 700, H = 200, L = 42, Rr = 10, T = 14, B = 26;
  const xs = points.map(p => p.x), ys = points.map(p => p.y).concat((opts.lines || []).map(l => l.y)).filter(num);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pad = (y1 - y0) * 0.08 || 1;
  const X = v => L + ((v - x0) / (x1 - x0 || 1)) * (W - L - Rr), Y = v => T + (1 - (v - (y0 - pad)) / (y1 - y0 + 2 * pad)) * (H - T - B);
  let g = "";
  for (let k = 0; k <= 4; k++) { const v = y0 - pad + ((y1 - y0 + 2 * pad) * k) / 4; g += `<line x1="${L}" x2="${W - Rr}" y1="${Y(v)}" y2="${Y(v)}" class="g-line"/><text x="${L - 5}" y="${Y(v) + 4}" text-anchor="end" class="g-lab">${opts.fmt(v)}</text>`; }
  const step = (x1 - x0) / 5;
  for (let k = 0; k <= 5; k++) { const v = x0 + step * k; g += `<text x="${X(v)}" y="${H - 7}" text-anchor="middle" class="g-lab">${new Date(v).toLocaleDateString("es-PY", { day: "numeric", month: "short", timeZone: "UTC" })}</text>`; }
  (opts.lines || []).forEach(l => { if (num(l.y)) g += `<line x1="${L}" x2="${W - Rr}" y1="${Y(l.y)}" y2="${Y(l.y)}" class="${l.cls}"/><text x="${W - Rr - 4}" y="${Y(l.y) - 4}" text-anchor="end" class="g-lab ${l.cls}-t">${l.label}</text>`; });
  if (opts.band) g += `<path d="${opts.band.map((p, i) => `${i ? "L" : "M"}${X(p.x)},${Y(p.hi)}`).join("")}${opts.band.slice().reverse().map(p => `L${X(p.x)},${Y(p.lo)}`).join("")}Z" class="rv-band"/>`;
  if (opts.split) g += `<line x1="${X(opts.split)}" x2="${X(opts.split)}" y1="${T}" y2="${H - B}" class="g-now"/><text x="${X(opts.split) + 4}" y="${T + 10}" class="g-lab">hoy</text>`;
  const d = points.map((p, i) => `${i ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" class="rv-chart" role="img">${g}<path d="${d}" class="rv-line c-line" fill="none" pathLength="1"/></svg>`;
}

function renderDetail(r, series, flood, rv) {
  let html = `<div class="rv-head"><div><b>${esc(r.name)}</b>${rv ? ` · Río ${rv[0]}` : ""}<small>Fuente oficial: DMH/DINAC · lectura del ${esc(r.date || "")}</small></div><div class="rv-big">${num(r.level) ? r.level.toFixed(2) : "--"}<small> m</small></div></div>`;
  if (series.length > 1) {
    const first = series[0], last = series[series.length - 1];
    const d7 = series[Math.max(0, series.length - 8)];
    const t7 = last.v - d7.v;
    html += `<div class="rv-trend"><span>Últimos 7 días: <b class="${t7 > 0 ? "up" : t7 < 0 ? "down" : ""}">${t7 > 0 ? "+" : ""}${(t7 * 100).toFixed(0)} cm</b></span><span>${series.length} días: <b>${((last.v - first.v) * 100).toFixed(0)} cm</b></span>${num(r.max) ? `<span>Falta para el récord máximo: <b>${(r.max - last.v).toFixed(2)} m</b></span>` : ""}</div>`;
    html += lineChart(series.map(p => ({ x: Date.parse(p.date), y: p.v })), {
      fmt: v => v.toFixed(1) + " m",
      lines: [{ y: r.max, label: `máx. histórico ${r.max} m (${r.maxDate})`, cls: "rv-max" }, { y: r.min, label: `mín. histórico ${r.min} m`, cls: "rv-min" }].filter(l => Math.abs(l.y - last.v) < 6)
    });
  } else html += `<div class="al-empty">La DMH no devolvió historial para esta estación ahora.</div>`;
  if (flood && flood.time) {
    const pts = flood.time.map((t, i) => ({ x: Date.parse(t), y: flood.river_discharge[i] })).filter(p => num(p.y));
    const band = flood.time.map((t, i) => ({ x: Date.parse(t), lo: flood.river_discharge_p25[i], hi: flood.river_discharge_p75[i] })).filter(p => num(p.lo) && num(p.hi));
    const today = Date.parse(new Date().toISOString().slice(0, 10));
    const now = pts.reduce((a, p) => (Math.abs(p.x - today) < Math.abs(a.x - today) ? p : a), pts[0]);
    const end = pts[pts.length - 1];
    const tr = (end.y - now.y) / now.y * 100;
    html += `<div class="rv-sub"><b>Tendencia modelada del caudal · 30 días</b> <span class="al-tag auto">MODELO GloFAS</span>
      <p>Caudal estimado hoy ${Math.round(now.y).toLocaleString("es-PY")} m³/s → en 30 días ${Math.round(end.y).toLocaleString("es-PY")} m³/s (<b class="${tr > 0 ? "up" : "down"}">${tr > 0 ? "+" : ""}${tr.toFixed(0)}%</b>). Franja: rango probable (25–75%) del conjunto de pronósticos.</p></div>`;
    html += lineChart(pts, { fmt: v => Math.round(v / 100) / 10 + "k", band, split: today });
    html += `<small class="muted">GloFAS es un modelo hidrológico global (Copernicus) en grilla de ~5 km: muestra la tendencia del caudal, no la altura en la regla ni avisos oficiales.</small>`;
  }
  $("rvDetail").innerHTML = html;
}

function init() {
  if (!$("rios")) return;
  $("rvList").addEventListener("click", e => { const b = e.target.closest(".rv-card"); if (b) select(b.dataset.code); });
  whenVisible($("rios"), loadList, "400px");
}

try { init(); } catch (e) { console.error("Río PY desactivado:", e); }
