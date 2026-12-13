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

function render(c) {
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
