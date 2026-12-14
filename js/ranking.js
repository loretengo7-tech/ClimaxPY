// RANKING PÚBLICO DE ACIERTOS
// Lee calibration.json, que genera cada hora el GitHub Action (scripts/calibrate.mjs) comparando lo que
// pronosticó cada modelo con la temperatura real medida en aeropuertos de Paraguay y la región (METAR).
// Todo es verificable: el código del cálculo y los datos están públicos en el repositorio.

import { whenVisible } from "./loader.js";

import { $, esc, setState, CAL_URL } from "./xutil.js";
const NAMES = { ecmwf: "ECMWF IFS (Europa)", gfs: "NOAA GFS (EE. UU.)", icon: "DWD ICON (Alemania)", aifs: "ECMWF AIFS · IA", gem: "GEM (Canadá)", graphcast: "GraphCast · IA", promedio: "Promedio de modelos" };

async function load() {
  setState("rkState", "loading", "Leyendo verificación…");
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 12000);
    const r = await fetch(CAL_URL, { signal: ctrl.signal, cache: "no-cache" }).finally(() => clearTimeout(t));
    if (!r.ok) throw new Error("HTTP " + r.status);
    render(await r.json());
  } catch (e) {
    setState("rkState", "error", "Sin datos");
    $("rkBox").innerHTML = `<div class="al-empty">No se pudo leer la verificación (${esc(e.message)}). <button class="link" id="rkRetry">Reintentar</button></div>`;
    $("rkRetry").onclick = load;
  }
}

// Verificación de alertas (scripts/verify-alerts.mjs)
async function loadAlerts() {
  const box = $("rkAlerts");
  try {
    const r = await fetch(CAL_URL.replace("calibration.json", "alerts-verify.json"), { cache: "no-cache" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const v = await r.json(), s = v.storm || {}, rn = v.rain || {};
    const done = (s.hits || 0) + (s.false || 0), doneR = (rn.hits || 0) + (rn.false || 0);
    const line = (name, x, n) => n < 5
      ? `<li><b>${name}:</b> todavía pocas alertas terminadas para medir (${n}). Hacen falta al menos 5.</li>`
      : `<li><b>${name}:</b> ${x.hitRate}% de las alertas se cumplieron (${x.hits} de ${n}) · ${x.false} falsas alarmas${x.medianLeadH != null ? ` · anticipación típica ${x.medianLeadH} h` : ""}</li>`;
    box.innerHTML = `<b>¿Acertaron nuestras alertas? · últimos ${v.days} días</b><ul class="sl-tips">
      ${line("Tormentas", s, done)}${line("Lluvia", rn, doneR)}
      ${s.observed ? `<li><b>Tormentas observadas en aeropuertos:</b> ${s.observed} · avisadas antes: ${s.detected}%</li>` : ""}
      <li class="muted">${v.pending || 0} alertas en curso, se evalúan cuando termina su horario.</li></ul>
      <small class="muted">${esc(v.method)} Actualizado ${new Date(v.updated).toLocaleString("es-PY", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.</small>`;
  } catch (e) {
    box.innerHTML = `<b>¿Acertaron nuestras alertas?</b><div class="al-empty">La verificación de alertas empieza a publicarse con la próxima actualización horaria.</div>`;
  }
}

// Error por zona: qué tan bien acierta el pronóstico (promedio de modelos) en cada estación, explicado simple.
function zones(c) {
  const box = $("rkZones"); if (!box) return;
  const rows = Object.entries(c.stations || {}).map(([sid, ms]) => ({ sid, m: ms.promedio || ms.ecmwf_ifs025, w: (c.where || {})[sid] || [] }))
    .filter(r => r.m && r.m.n >= 24).sort((a, b) => a.m.mae - b.m.mae);
  if (!rows.length) { box.innerHTML = `<b>¿Qué tan bien acertamos en cada zona?</b><div class="al-empty">Todavía faltan datos: cada estación necesita al menos 24 comparaciones (un día) para mostrar su error.</div>`; return; }
  const word = e => e <= 1.5 ? "🟢 muy bien" : e <= 2.5 ? "🟡 bien" : "🟠 regular";
  box.innerHTML = `<b>¿Qué tan bien acertamos en cada zona?</b>
    <p class="muted small">Ejemplo: «±1,8 °C» quiere decir que, en promedio, la temperatura real terminó 1,8 grados arriba o abajo de lo que se pronosticó. «Calienta de más» = el pronóstico suele dar más calor del que hace.</p>
    <div class="ag-tablebox"><table class="ag-table"><thead><tr><th>Estación</th><th>Error típico</th><th>Tendencia</th><th>Casos</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td>${esc(r.w[3] || r.sid)} <small class="muted">${esc(r.w[2] || "")}</small></td><td>±${r.m.mae.toFixed(1)} °C ${word(r.m.mae)}</td><td>${r.m.bias > 0.3 ? "calienta de más" : r.m.bias < -0.3 ? "enfría de más" : "parejo"}</td><td>${r.m.n}</td></tr>`).join("")}
    </tbody></table></div>`;
}

function render(c) {
  loadAlerts(); zones(c);
  const ageH = (Date.now() - Date.parse(c.updated)) / 36e5;
  if (ageH > 4) setTimeout(() => $("rkBox").insertAdjacentHTML("afterbegin", `<div class="stale-note">⚠️ La verificación no se actualiza desde hace ${Math.round(ageH)} h. Los números pueden estar atrasados.</div>`), 0);
  const rows = Object.entries(c.models || {}).filter(([, m]) => m.n >= 10).sort((a, b) => a[1].mae - b[1].mae);
  const upd = new Date(c.updated).toLocaleString("es-PY", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  setState("rkState", rows.length ? "ok" : "warn", `${(c.pairs || 0).toLocaleString("es-PY")} comparaciones · ${upd}`);
  if (!rows.length) {
    $("rkBox").innerHTML = `<div class="al-empty">La verificación arrancó hace poco y todavía está juntando datos (${c.pairs || 0} comparaciones). El ranking aparece solo cuando cada modelo tiene al menos 10 comparaciones con la realidad; se actualiza cada hora.</div>`;
    return;
  }
  const best = rows[0][1].mae;
  const leadCell = (m, L) => (m.lead && m.lead[L] && m.lead[L].n >= 5 ? m.lead[L].mae.toFixed(1) + "°" : "–");
  $("rkBox").innerHTML = `
    <div class="rk-list">${rows.map(([id, m], i) => `
      <div class="rk-row${id === "promedio" ? " rk-avg" : ""}">
        <span class="rk-pos">${i + 1}</span>
        <span class="rk-name"><b>${esc(NAMES[id] || id)}</b><small>${m.hit2}% de aciertos (error ≤ 2 °C) · tiende a ${m.bias > 0.2 ? "calentar " + m.bias.toFixed(1) + "° de más" : m.bias < -0.2 ? "enfriar " + (-m.bias).toFixed(1) + "° de más" : "no tener sesgo"} · ${m.n.toLocaleString("es-PY")} casos</small></span>
        <span class="rk-bar"><i style="width:${Math.max(8, Math.round(100 * best / m.mae))}%"></i></span>
        <span class="rk-mae">${m.mae.toFixed(2)}°</span>
      </div>`).join("")}</div>
    <div class="ag-tablebox"><table class="ag-table"><thead><tr><th>Modelo</th><th>a 6 h</th><th>a 12 h</th><th>a 24 h</th></tr></thead><tbody>
      ${rows.map(([id, m]) => `<tr><td>${esc(NAMES[id] || id)}</td><td>${leadCell(m, 6)}</td><td>${leadCell(m, 12)}</td><td>${leadCell(m, 24)}</td></tr>`).join("")}
    </tbody></table></div>
    <small class="ag-note">Error medio (°C) entre lo pronosticado y lo medido en ${Object.keys(c.stations || {}).length} estaciones (aeropuertos de Paraguay y alrededores), últimos ${c.days} días. Menor es mejor. Datos y método públicos: <a href="https://github.com/loretengo7-tech/climaxpy/tree/data" target="_blank" rel="noopener noreferrer">repositorio</a>.</small>`;
}

function init() {
  if (!$("ranking")) return;
  whenVisible($("ranking"), load);
}
try { init(); } catch (e) { console.warn("CLIMA PY · ranking", e); }
