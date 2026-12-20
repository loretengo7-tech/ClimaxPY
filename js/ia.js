// CLIMA PY · "Pronóstico IA" (experimental).
// Aplica la corrección aprendida por scripts/ia-train.mjs (años de pronósticos vs. mediciones reales de NOAA)
// al pronóstico actual de Open-Meteo, y la ajusta con la medición más reciente de una estación DMH cercana.
// Muestra siempre lado a lado el modelo original y la IA, y cuánto mejoró la IA en una prueba con datos que no vio.
// Si algo falla, la sección lo dice y el resto de la app sigue igual.
import { dayFeats, predict, featInfo, allVars, addModelVars, fillModels } from "./stormfeats.js?v=6";
const MODEL_URL = "https://raw.githubusercontent.com/loretengo7-tech/ClimaxPY/ia/ia-model.json";
const STORM_URL = "https://raw.githubusercontent.com/loretengo7-tech/ClimaxPY/ia/storm-model.json";
const VER_URL = "https://raw.githubusercontent.com/loretengo7-tech/ClimaxPY/hist/verificacion.json";
const LOC = 3 * 3600e3;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = v => typeof v === "number" && isFinite(v);
const DAY = 86400e3;
const km = (a, b, c, d) => { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
const hm = t => new Date(t).toLocaleTimeString("es-PY", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Asuncion" });
const dayName = t => new Date(t).toLocaleDateString("es-PY", { weekday: "short", timeZone: "America/Asuncion" });
const I = { model: null, storm: undefined, ver: undefined, place: null, busy: false };

// Mismas variables que en el entrenamiento (scripts/ia-train.mjs → feats)
function feats(fc, t) {
  const h = new Date(t).getUTCHours() / 24 * 2 * Math.PI;
  const d = ((t - Date.UTC(new Date(t).getUTCFullYear(), 0, 1)) / DAY) / 365.25 * 2 * Math.PI;
  return [1, fc, Math.sin(h), Math.cos(h), Math.sin(2 * h), Math.cos(2 * h), Math.sin(d), Math.cos(d), fc * Math.sin(h) / 30, fc * Math.cos(h) / 30];
}
const dot = (w, x) => w.reduce((s, v, i) => s + v * x[i], 0);

async function getJSON(url, ms = 15000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}

// Estaciones con historial cercanas (hasta 3, ≤250 km) que mejoraron en la prueba para esa anticipación.
function nearSt(p, L) {
  return I.model.stations.map(s => ({ s, d: km(p.lat, p.lon, s.lat, s.lon), m: s.leads[L] }))
    .filter(x => x.m && x.m.use && x.d <= 250).sort((a, b) => a.d - b.d).slice(0, 3);
}
function correct(p, f, t, L) {
  const near = nearSt(p, L);
  if (near.length) {
    let sw = 0, sd = 0;
    for (const x of near) { const w = 1 / (x.d + 20) ** 2; sw += w; sd += w * (dot(x.m.w, feats(f, t)) - f); }
    return f + sd / sw;
  }
  const g = I.model.global[L];
  return g && g.use ? dot(g.w, feats(f, t)) : null;
}

async function liveOffset(p, hourly) {
  // Medición actual de la estación DMH más cercana (≤25 km, <90 min): cuánto se equivoca ahora la IA.
  try {
    const d = await getJSON("/proxy/dmh/emas", 20000); let best = null;
    for (const e of Object.values(d.estaciones || {})) {
      const m = e.metadatos || {}, o = e.ultima_observacion || {};
      const t = Date.parse((o.fecha && o.fecha.utc || "").replace("+0000", "Z")), T = o.temperatura_aire && o.temperatura_aire.valor;
      if (!t || Date.now() - t > 90 * 6e4 || !num(T) || T < -15 || T > 50 || !num(m.latitud)) continue;
      const dk = km(p.lat, p.lon, m.latitud, m.longitud);
      if (dk <= 25 && (!best || dk < best.d)) best = { name: m.ciudad || m.nombre || "Estación DMH", d: dk, t, T };
    }
    if (!best) return null;
    const hh = Math.floor(best.t / 3600e3) * 3600e3, i = hourly.findIndex(x => x.t === hh);
    if (i < 0 || !num(hourly[i].ia)) return null;
    const off = best.T - hourly[i].ia;
    return Math.abs(off) > 8 ? null : { ...best, off }; // diferencias enormes: probablemente error de la estación
  } catch (_) { return null; }
}

function rainP(sum, L) {
  const r = I.model.rain && I.model.rain[L]; if (!r || !r.use) return null;
  let i = 0; while (i + 1 < r.bins.length && sum >= r.bins[i + 1]) i++;
  return r.p[i];
}

// ⛈️ Probabilidad de tormenta para mañana y pasado (modelo entrenado con tormentas reportadas en Paraguay)
async function stormHtml(p, H) {
  try {
    if (I.storm === undefined) I.storm = await getJSON(STORM_URL + "?t=" + Math.floor(Date.now() / 36e5)).catch(() => null);
    if (I.ver === undefined) I.ver = await getJSON(VER_URL + "?t=" + Math.floor(Date.now() / 36e5)).catch(() => null);
    const S = I.storm; if (!S || !S.leads) return "";
    const byT = new Map(H.time.map((s, k) => [Date.parse(s + ":00Z"), Object.fromEntries((S.vars || []).map(v => [v, H[v] ? H[v][k] : null]))]));
    if (S.mvars && S.mvars.length) await addModelVars(getJSON, `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&forecast_days=4&past_days=1&timezone=GMT`, S, [byT]);
    const AV = allVars(S);
    const todayStart = Math.floor((Date.now() - LOC) / DAY) * DAY + LOC, rows = [];
    for (const L of [1, 2]) {
      const m = S.leads[L]; if (!m || !m.use) continue;
      const start = todayStart + L * DAY, hs = [];
      for (let k = 0; k < 24; k++) { const h = byT.get(start + k * 3600e3); hs.push(h ? Object.fromEntries(AV.map(v => [v, h[v]])) : null); }
      const f = dayFeats(fillModels(hs, S, m), p.lat, start, AV); if (!f) continue;
      const thr = thrFor(m, start), pr = predict(m, f.x), warn = pr >= thr; if (L === 1) I.fx = f.x;
      rows.push(`<div class="ia-st ${warn ? "ia-warn" : ""}"><small>${L === 1 ? "Mañana" : "Pasado mañana"} (${new Date(start + 12 * 3600e3).toLocaleDateString("es-PY", { weekday: "long", day: "numeric", timeZone: "America/Asuncion" })})</small><b>${Math.round(pr * 100)}%</b><span>${warn ? "⚠️ Aviso IA de tormenta" : pr >= thr * 0.6 ? "Posible" : "Poco probable"}</span></div>`);
    }
    if (!rows.length) return `<div class="muted small">⛈️ La IA de tormentas todavía no superó su prueba de precisión, así que no la mostramos.</div>`;
    const t = (S.leads[1] || S.leads[2]).test, v = I.ver && I.ver.leads && I.ver.leads[1];
    return `<div class="ia-sub">⛈️ Probabilidad de tormenta (día con rayos/truenos)</div><div class="ia-storm">${rows.join("")}</div>
      <div class="ia-proof">📊 <b>Prueba</b> (${esc(t.from)} a ${esc(t.to)}, ${t.n.toLocaleString("es-PY")} días-estación ${S.leads[1] && S.leads[1].testScope === "solo estaciones de Paraguay" ? "en Paraguay " : ""}que la IA no vio): avisó con 24 h el <b>${Math.round(t.pod * 100)}%</b> de los días con tormenta; <b>${Math.round(t.far * 100)}%</b> de sus avisos fueron falsas alarmas. Puntaje Brier ${t.brierIA} (promedio histórico: ${t.brierClim}; regla simple inestabilidad×lluvia: ${t.brierProxy}).${S.leads[1].history ? ` Además aprendió de <b>${S.leads[1].history.days.toLocaleString("es-PY")}</b> días históricos (${esc(S.leads[1].history.from.slice(0, 4))}–${esc(S.leads[1].history.to.slice(0, 4))}, reanálisis ERA5 + tormentas observadas).` : ""}
      ${v && v.days ? `<br>📒 <b>Registro en vivo</b> desde ${esc(v.from)}: ${v.days} días-aeropuerto, ${v.hits} tormentas avisadas, ${v.misses} sin aviso, ${v.falseAlarms} falsas alarmas.` : `<br>📒 El registro en vivo de aciertos empezó ahora: cada día se guarda el pronóstico y se compara con lo que reportan los aeropuertos.`}</div>${whyHtml(S)}`;
  } catch (_) { return ""; }
}

async function run() {
  const p = I.place, box = $("iaBody"); if (!p || !box || I.busy) return;
  I.busy = true; $("iaPlace").textContent = p.name || "tu zona";
  box.innerHTML = `<div class="muted small">La IA está calculando…</div>`;
  try {
    if (!I.model) I.model = await getJSON(MODEL_URL + "?t=" + Math.floor(Date.now() / 36e5));
    if (!I.model.stations || !I.model.stations.length) throw new Error("modelo vacío");
    if (I.storm === undefined) I.storm = await getJSON(STORM_URL + "?t=" + Math.floor(Date.now() / 36e5)).catch(() => null);
    const hv = ["temperature_2m", "precipitation", ...((I.storm && I.storm.vars) || [])].filter((v, i, a) => a.indexOf(v) === i);
    const fc = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&hourly=${hv.join(",")}&forecast_days=4&past_days=1&timezone=GMT`);
    const now = Date.now(), H = fc.hourly;
    let hourly = H.time.map((s, i) => ({ t: Date.parse(s + ":00Z"), f: H.temperature_2m[i], pr: H.precipitation[i] })).filter(x => num(x.f));
    hourly.forEach(x => { const L = Math.max(0, Math.min(2, Math.floor((x.t - now) / DAY))); x.L = L; x.ia = correct(p, x.f, x.t, L); });
    if (!hourly.some(x => num(x.ia))) throw new Error("sin corrección aplicable");
    const live = await liveOffset(p, hourly);
    if (live) hourly.forEach(x => { if (num(x.ia) && x.t >= now - 3600e3) x.ia += live.off * Math.exp(-Math.max(0, x.t - now) / (3 * 3600e3)); });
    const fut = hourly.filter(x => x.t >= now - 3600e3);
    const next24 = fut.filter(x => x.t < now + DAY && num(x.ia));
    const mx = a => Math.max(...a), mn = a => Math.min(...a);
    const strip = fut.filter((x, i) => i % 3 === 0 && x.t < now + 36 * 3600e3 && num(x.ia)).map(x =>
      `<div class="ia-h"><small>${hm(x.t)}</small><b>${Math.round(x.ia)}°</b><span class="muted" title="Modelo sin corregir">${Math.round(x.f)}°</span></div>`).join("");
    // Lluvia en bloques de 6 h (horas UTC 0/6/12/18, como en el entrenamiento)
    const blocks = [];
    for (const x of fut) {
      const end = x.t + 6 * 3600e3;
      if (new Date(end).getUTCHours() % 6 || end > now + 48 * 3600e3) continue;
      const w = hourly.filter(y => y.t > x.t && y.t <= end + 0), s = w.reduce((a, y) => a + (y.pr || 0), 0);
      const pr = rainP(s, x.L); if (pr !== null) blocks.push({ a: x.t, b: end, p: pr, s });
    }
    const rain = blocks.length ? `<div class="ia-sub">🌧️ Probabilidad de lluvia (≥0,5 mm) según la IA</div><div class="ia-rain">${blocks.slice(0, 8).map(b =>
      `<div class="ia-rb"><small>${dayName(b.a + 3600e3)} ${hm(b.a + 3600e3).slice(0, 2)}–${hm(b.b).slice(0, 2)} h</small><b>${Math.round(b.p * 100)}%</b><i style="height:${Math.round(b.p * 100)}%"></i></div>`).join("")}</div>` :
      `<div class="muted small">La IA de lluvia todavía no superó la prueba de precisión, así que no la mostramos.</div>`;
    // Precisión en la prueba
    const ns = nearSt(p, 0)[0], m = ns ? ns.m : I.model.global[0];
    const proof = m ? `<div class="ia-proof">📊 <b>Prueba honesta</b> (${esc(m.testFrom)} a ${esc(m.testTo)}, datos que la IA no vio al entrenar${ns ? `, estación ${esc(ns.s.name)} a ${Math.round(ns.d)} km` : ", todas las estaciones"}):<br>error promedio de temperatura del modelo <b>${m.maeRaw} °C</b> → con IA <b>${m.maeIA} °C</b> (${m.nTest.toLocaleString("es-PY")} comparaciones, mismo día).</div>` : "";
    box.innerHTML = `<div class="ia-sum"><div><small>Próximas 24 h · IA</small><b>${Math.round(mx(next24.map(x => x.ia)))}° / ${Math.round(mn(next24.map(x => x.ia)))}°</b></div><div class="muted"><small>Modelo sin corregir</small><b>${Math.round(mx(next24.map(x => x.f)))}° / ${Math.round(mn(next24.map(x => x.f)))}°</b></div></div>
      <div class="ia-sub">🌡️ Temperatura cada 3 h <span class="muted small">(grande: IA · chico: modelo)</span></div><div class="ia-strip">${strip}</div>
      ${await stormHtml(p, fc.hourly)}${rain}${proof}
      <small class="muted">${live ? `Ajustada ahora con la medición de ${esc(live.name)} (${live.T.toFixed(1)} °C, ${hm(live.t)}). ` : ""}Entrenada con ${I.model.stations.length} estaciones de NOAA y pronósticos archivados de Open-Meteo desde ${esc(I.model.trainFrom.slice(0, 4))}; se reentrena cada semana (última: ${new Date(I.model.updated).toLocaleDateString("es-PY")}). Es una corrección estadística experimental, no un pronóstico oficial: ante alertas, seguí a la DMH.</small>`;
  } catch (e) {
    box.innerHTML = `<div class="muted small">El Pronóstico IA no está disponible ahora (${esc(e.message || "error")}). El resto de la app funciona normal.</div>`;
  }
  I.busy = false;
}

function init() {
  if (!$("iaBody")) return;
  try { I.place = JSON.parse(localStorage.getItem("climapy:place") || "null"); } catch (_) {}
  if (!I.place) I.place = { name: "Asunción", lat: -25.2867, lon: -57.647 };
  document.addEventListener("climapy:place", e => { if (e.detail && num(e.detail.lat)) { I.place = e.detail; I.busy = false; run(); } });
  run();
  setInterval(() => { if (!document.hidden) { I.busy = false; run(); } }, 30 * 6e4);
}
try { init(); } catch (_) {}

// Umbral de aviso: por temporada (cálida oct–mar / fría abr–sep) si el entrenamiento lo adoptó tras analizar sus errores.
function thrFor(m, t) { if (!m.thrSeason) return m.threshold; const mo = new Date(t).getUTCMonth(); return m.thrSeason[mo >= 9 || mo <= 2 ? "calido" : "frio"] ?? m.threshold; }
const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fmt = v => Math.abs(v) >= 100 ? Math.round(v).toLocaleString("es-PY") : (+v.toFixed(1)).toLocaleString("es-PY");
// "Cómo piensa la IA": qué aprendió, cómo viene mañana frente a un día típico de tormenta, señales de tormentas pasadas y dónde se equivoca.
function whyHtml(S) {
  const m = S.leads[1]; if (!m || !m.importance) return "";
  const F = featInfo(S.vars), imp = m.importance.filter(g => g.share >= 0.02).slice(0, 5);
  const bars = imp.map(g => `<div class="ia-bar"><span>${esc(g.n)}</span><i style="width:${Math.round(g.share * 100)}%"></i><b>${Math.round(g.share * 100)}%</b></div>`).join("");
  let today = "";
  if (I.fx && m.profile) today = m.profile.filter(p => ({ cape: "cape", pr: "precipitation", gust: "wind_gusts_10m", rh: "relative_humidity_2m" })[p.k] && (S.vars || []).includes(({ cape: "cape", pr: "precipitation", gust: "wind_gusts_10m", rh: "relative_humidity_2m" })[p.k])).map(p => { const j = F.findIndex(f => f.k === p.k); if (j < 0 || j >= I.fx.length) return ""; const v = F[j].inv(I.fx[j]);
    return `<tr><td>${esc(p.n)}</td><td><b>${fmt(v)}</b> ${esc(p.u)}</td><td>${fmt(p.storm)} ${esc(p.u)}</td><td>${fmt(p.calm)} ${esc(p.u)}</td></tr>`; }).join("");
  const rules = (m.rules || []).map(r => `<li>Si ${r.if.map(c => `${esc(c[0].charAt(0).toLowerCase() + c[0].slice(1))} ${c[1]} ${fmt(c[2])} ${esc(c[3])}`).join(" y ")}: hubo tormenta el <b>${Math.round(r.stormRate * 100)}%</b> de ${r.days.toLocaleString("es-PY")} días${r.testRate !== null ? ` (en la prueba: ${Math.round(r.testRate * 100)}%)` : ""}. Normalmente: ${Math.round(m.baseRate * 100)}%.</li>`).join("");
  const bm = ((m.errors && m.errors.byMonth) || []).filter(r => r.n >= 20);
  const fa = bm.filter(r => r.falseAlarms).sort((a, b) => b.falseAlarms / b.n - a.falseAlarms / a.n).slice(0, 2).map(r => MES[r.m - 1]);
  const mi = bm.filter(r => r.misses).sort((a, b) => b.misses / b.n - a.misses / a.n).slice(0, 2).map(r => MES[r.m - 1]);
  const h = m.history ? `${m.history.days.toLocaleString("es-PY")} días históricos (${esc(m.history.from.slice(0, 4))}–${esc(m.history.to.slice(0, 4))}) + ` : "";
  return `<details class="ia-why"><summary>🔍 Cómo piensa la IA</summary>
    <p class="muted small">Aprendió de ${h}${m.nDays.toLocaleString("es-PY")} días-estación con pronósticos reales. Esto es lo que más mira (cuánto empeora si le sacamos cada dato):</p>${bars}
    ${today ? `<p class="muted small">Mañana en tu zona, comparado con un día típico:</p><table class="ia-tbl"><tr><th></th><th>Mañana</th><th>Con tormenta</th><th>Sin tormenta</th></tr>${today}</table>` : ""}
    ${rules ? `<p class="muted small">Señales que precedieron tormentas en el pasado:</p><ul class="small">${rules}</ul>` : ""}
    ${fa.length || mi.length ? `<p class="muted small">Dónde se equivoca más (prueba): ${fa.length ? `falsas alarmas en ${fa.join(" y ")}` : ""}${fa.length && mi.length ? "; " : ""}${mi.length ? `tormentas sin aviso en ${mi.join(" y ")}` : ""}.${m.thrSeason ? " Por eso usa un umbral distinto en la temporada cálida y en la fría." : ""}</p>` : ""}
    <p class="muted small">Son estadísticas de pruebas, no una garantía. Ante una alerta oficial, seguí a la DMH.</p></details>`;
}
