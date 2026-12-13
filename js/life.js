// SALUD Y CLIMA + ESCUELAS (una sola consulta a Open-Meteo para las dos secciones)
// Criterios publicados en pantalla:
//  · Calor y salud: Índice de calor / sensación térmica, escala del Servicio Meteorológico de EE. UU. (NWS):
//    27–32 °C precaución · 32–41 precaución extrema · 41–54 peligro · ≥ 54 peligro extremo.
//  · Radiación UV: escala de la OMS (0–2 baja · 3–5 moderada · 6–7 alta · 8–10 muy alta · 11+ extrema).
//  · Mosquito del dengue (Aedes aegypti): criterio ORIENTATIVO de CLIMA PY basado en su biología
//    (se desarrolla mejor con 25–30 °C y necesita agua acumulada). No es un índice epidemiológico:
//    los casos reales los informa el Ministerio de Salud.
//  · Escuelas: condiciones del tiempo en los turnos de referencia (mañana 7–12 h, tarde 13–18 h).
//    NO es una decisión oficial: suspender clases lo decide el MEC.
import { $, num, esc, getJSON, dayKey, hourOf, dayName, fmtAt, onPlace, setState } from "./xutil.js";
import { whenVisible } from "./loader.js";

const V = { place: null, key: "", started: false };
const HEAT = [[27, "Sin riesgo por calor", 0], [32, "Precaución", 1], [41, "Precaución extrema", 2], [54, "Peligro", 3], [999, "Peligro extremo", 4]];
const heat = v => HEAT.find(h => v < h[0]);
const UV = v => v < 3 ? ["Baja", 0] : v < 6 ? ["Moderada", 1] : v < 8 ? ["Alta", 2] : v < 11 ? ["Muy alta", 3] : ["Extrema", 4];

async function load() {
  const p = V.place; if (!p) return;
  const key = p.lat.toFixed(2) + "," + p.lon.toFixed(2);
  if (key === V.key && $("slBox").dataset.ok) return;
  V.key = key;
  $("slPlace").textContent = p.name; $("esPlace").textContent = p.name;
  setState("slState", "loading", "Consultando…"); setState("esState", "loading", "Consultando…");
  const url = "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
    latitude: p.lat, longitude: p.lon,
    hourly: "temperature_2m,apparent_temperature,precipitation,precipitation_probability,weather_code,wind_gusts_10m,uv_index",
    past_days: "7", forecast_days: "4", timeformat: "unixtime", timezone: "auto"
  });
  try {
    const r = await getJSON(url, { cacheKey: "climapy:life:" + key, maxAge: 60 * 60e3 });
    if (V.key !== key) return;
    health(r.data, r); school(r.data, r);
  } catch (e) {
    ["sl", "es"].forEach(k => setState(k + "State", "error", "Sin datos"));
    $("slBox").innerHTML = $("esBox").innerHTML = `<div class="al-empty">No se pudo consultar el pronóstico (${esc(e.message)}).</div>`;
  }
}

function byDay(d) {
  const h = d.hourly, off = d.utc_offset_seconds || 0, days = {};
  h.time.forEach((t, i) => { const k = dayKey(t, off); (days[k] = days[k] || []).push(i); });
  return days;
}

function health(d, meta) {
  const h = d.hourly, off = d.utc_offset_seconds || 0, days = byDay(d), now = Date.now() / 1000;
  const today = dayKey(now, off);
  const next = Object.keys(days).filter(k => k >= today).slice(0, 3);
  const cards = next.map(k => {
    const ix = days[k];
    const ap = Math.max(...ix.map(i => h.apparent_temperature[i]).filter(num));
    const uv = Math.max(0, ...ix.map(i => h.uv_index[i]).filter(num));
    const tmin = Math.min(...ix.map(i => h.temperature_2m[i]).filter(num));
    const H = heat(ap), U = UV(uv);
    return `<div class="sl-day"><small>${esc(dayName(k))}</small>
      <div class="sl-k l${H[2]}"><span>Calor</span><b>${Math.round(ap)}°</b><em>${H[1]}</em></div>
      <div class="sl-k l${U[1]}"><span>UV</span><b>${uv.toFixed(0)}</b><em>${U[0]}</em></div>
      ${tmin <= 5 ? `<div class="sl-k l2"><span>Frío</span><b>${Math.round(tmin)}°</b><em>Abrigar a mayores y bebés</em></div>` : ""}</div>`;
  }).join("");
  // Mosquito: últimos 7 días (datos ya ocurridos según el modelo) + próximos días
  const past = h.time.map((t, i) => i).filter(i => h.time[i] < now && h.time[i] >= now - 7 * 86400);
  const tMean = past.length ? past.reduce((s, i) => s + (h.temperature_2m[i] || 0), 0) / past.length : null;
  const rain7 = past.reduce((s, i) => s + (num(h.precipitation[i]) ? h.precipitation[i] : 0), 0);
  let mq = ["Bajas", 0, "Temperaturas o lluvias poco favorables para el mosquito esta semana."];
  if (num(tMean) && tMean >= 22 && tMean <= 32 && rain7 >= 10) mq = ["Altas", 3, "Calor y lluvia reciente: es cuando más se reproduce el mosquito. Eliminá recipientes con agua."];
  else if (num(tMean) && tMean >= 20 && rain7 >= 3) mq = ["Moderadas", 2, "Hay condiciones para que el mosquito se reproduzca. Revisá patios y canaletas."];
  const maxAp = Math.max(...next.flatMap(k => days[k].map(i => h.apparent_temperature[i])).filter(num));
  const tips = [];
  if (maxAp >= 32) tips.push("Calor: tomá agua cada hora, evitá el sol de 11 a 17 h, nunca dejes niños ni mascotas en el auto. Ante mareo, confusión o piel caliente y seca, llamá al 141.");
  if (mq[1] >= 2) tips.push("Dengue: tapá tanques, dá vuelta baldes y botellas, cambiá el agua de floreros y bebederos cada 2 días. Ante fiebre alta con dolor de cuerpo, consultá; no te automediques.");
  setState("slState", meta.stale ? "warn" : "ok", (meta.stale ? "Guardado · " : "") + fmtAt(meta.at));
  $("slBox").dataset.ok = "1";
  $("slBox").innerHTML = `<div class="sl-grid">${cards}</div>
    <div class="card panel sl-mq l${mq[1]}"><b>🦟 Condiciones para el mosquito del dengue: ${mq[0]}</b><small>${mq[2]}</small><small class="ag-note">Últimos 7 días: temperatura media ${num(tMean) ? tMean.toFixed(0) + " °C" : "–"}, lluvia ${rain7.toFixed(0)} mm (modelo). Criterio orientativo según la biología del <i>Aedes aegypti</i>, no un índice de casos. Datos oficiales: <a href="https://www.mspbs.gov.py/" target="_blank" rel="noopener noreferrer">Ministerio de Salud</a>.</small></div>
    ${tips.length ? `<ul class="sl-tips">${tips.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}`;
}

function school(d, meta) {
  const h = d.hourly, off = d.utc_offset_seconds || 0, now = Date.now() / 1000;
  // Próximo día hábil (lunes a viernes); si ya pasó el turno tarde de hoy, el siguiente.
  let t = now, k = null;
  for (let i = 0; i < 6; i++) {
    const cand = t + i * 86400, dk = dayKey(cand, off), wd = new Date(dk + "T12:00:00Z").getUTCDay();
    if (wd === 0 || wd === 6) continue;
    if (i === 0 && hourOf(now, off) >= 17) continue;
    k = dk; break;
  }
  if (!k) { $("esBox").innerHTML = '<div class="al-empty">Sin datos para el próximo día hábil.</div>'; return; }
  const shifts = [["Turno mañana", 6, 12], ["Turno tarde", 12, 18]].map(([name, a, b]) => {
    const ix = h.time.map((x, i) => i).filter(i => dayKey(h.time[i], off) === k && hourOf(h.time[i], off) >= a && hourOf(h.time[i], off) < b);
    if (!ix.length) return null;
    const ap = Math.max(...ix.map(i => h.apparent_temperature[i]).filter(num));
    const rmax = Math.max(0, ...ix.map(i => h.precipitation[i]).filter(num));
    const pp = Math.max(0, ...ix.map(i => h.precipitation_probability[i]).filter(num));
    const ts = ix.some(i => h.weather_code[i] >= 95);
    const gu = Math.max(0, ...ix.map(i => h.wind_gusts_10m[i]).filter(num));
    const issues = [];
    let lvl = 0;
    if (ts) { issues.push("posibles tormentas eléctricas"); lvl = Math.max(lvl, 2); }
    if (rmax >= 10) { issues.push(`lluvia fuerte (hasta ${rmax.toFixed(0)} mm/h): calles anegadas`); lvl = Math.max(lvl, 2); }
    else if (pp >= 60) { issues.push(`lluvia probable (${Math.round(pp)} %)`); lvl = Math.max(lvl, 1); }
    if (gu >= 60) { issues.push(`ráfagas de ${Math.round(gu)} km/h`); lvl = Math.max(lvl, 2); }
    if (ap >= 41) { issues.push(`calor peligroso (sensación ${Math.round(ap)} °C)`); lvl = Math.max(lvl, 2); }
    else if (ap >= 35) { issues.push(`mucho calor (sensación ${Math.round(ap)} °C): agua y ventilación en el aula`); lvl = Math.max(lvl, 1); }
    return { name, lvl, issues };
  }).filter(Boolean);
  const word = ["Condiciones normales", "Precaución", "Condiciones adversas"];
  setState("esState", meta.stale ? "warn" : "ok", (meta.stale ? "Guardado · " : "") + fmtAt(meta.at));
  $("esBox").innerHTML = `<h3 class="es-day">${esc(dayName(k))}</h3><div class="es-grid">${shifts.map(s => `
    <div class="card panel es-shift l${s.lvl}"><small>${s.name}</small><b>${word[s.lvl]}</b><p>${s.issues.length ? esc(s.issues.join(" · ")) : "Sin fenómenos que compliquen ir a clases."}</p></div>`).join("")}</div>
    <p class="ag-note"><b>Esto no es una decisión oficial.</b> La suspensión de clases la dispone el Ministerio de Educación (MEC) o cada institución. Seguí sus canales: <a href="https://www.mec.gov.py/" target="_blank" rel="noopener noreferrer">mec.gov.py</a>. Revisá también el calendario escolar vigente.</p>`;
}

function init() {
  if (!$("salud")) return;
  onPlace(p => { V.place = p; if (V.started) load(); });
  whenVisible($("salud"), () => { V.started = true; load(); });
  whenVisible($("escuelas"), () => { V.started = true; load(); });
  setInterval(() => { if (V.started && !document.hidden) { V.key = ""; load(); } }, 30 * 60e3);
}
try { init(); } catch (e) { console.warn("CLIMA PY · salud/escuelas", e); }
