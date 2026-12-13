// PROBABILIDAD DE LLUVIA POR ENSAMBLES
// Fuente: Open-Meteo Ensemble API (https://open-meteo.com/en/docs/ensemble-api)
//  · ECMWF IFS 0.25° ENS (51 escenarios) + NOAA GEFS 0.25° (31 escenarios) = ~82 corridas.
// Cada escenario es una corrida completa del modelo con condiciones iniciales levemente distintas.
// Probabilidad = porcentaje de escenarios que superan el umbral. No es un pronóstico oficial.
import { $, num, esc, getJSON, dayKey, dayName, fmtAt, pct, onPlace, setState } from "./xutil.js";
import { whenVisible } from "./loader.js";

const E = { place: null, key: "", started: false };
const TH = [1, 10, 25, 50];

async function load() {
  const p = E.place; if (!p) return;
  const key = p.lat.toFixed(2) + "," + p.lon.toFixed(2);
  if (key === E.key && $("enDays").dataset.ok) return;
  E.key = key;
  $("enPlace").textContent = p.name;
  setState("enState", "loading", "Consultando 82 escenarios…");
  const url = "https://ensemble-api.open-meteo.com/v1/ensemble?" + new URLSearchParams({
    latitude: p.lat, longitude: p.lon, hourly: "precipitation,temperature_2m",
    models: "ecmwf_ifs025,gfs025", forecast_days: "7", timeformat: "unixtime", timezone: "auto"
  });
  try {
    const r = await getJSON(url, { cacheKey: "climapy:ens:" + key, maxAge: 3 * 3600e3 });
    if (E.key !== key) return;
    render(r.data, r);
  } catch (e) {
    setState("enState", "error", "Sin datos");
    $("enDays").innerHTML = `<div class="al-empty">No se pudo consultar los ensambles (${esc(e.message)}). <button class="link" id="enRetry">Reintentar</button></div>`;
    $("enRetry").onclick = () => { E.key = ""; load(); };
  }
}

function render(d, meta) {
  const h = d.hourly, off = d.utc_offset_seconds || 0;
  const pk = Object.keys(h).filter(k => k.startsWith("precipitation"));
  const tk = Object.keys(h).filter(k => k.startsWith("temperature_2m"));
  if (!pk.length || !h.time) throw new Error("Formato inesperado");
  const days = {};
  h.time.forEach((t, i) => {
    const k = dayKey(t, off);
    const D = days[k] || (days[k] = { rain: pk.map(() => 0), rainN: pk.map(() => 0), tmax: tk.map(() => -99), tmin: tk.map(() => 99), n: 0 });
    D.n++;
    pk.forEach((m, j) => { const v = h[m][i]; if (num(v)) { D.rain[j] += v; D.rainN[j]++; } });
    tk.forEach((m, j) => { const v = h[m][i]; if (num(v)) { D.tmax[j] = Math.max(D.tmax[j], v); D.tmin[j] = Math.min(D.tmin[j], v); } });
  });
  const today = dayKey(Date.now() / 1000, off);
  const rows = Object.entries(days).filter(([k, D]) => k >= today && D.n >= 12).slice(0, 7).map(([k, D]) => {
    const valid = D.rain.filter((_, j) => D.rainN[j] >= D.n * 0.8);
    const n = valid.length;
    const prob = TH.map(x => n ? Math.round(100 * valid.filter(v => v >= x).length / n) : null);
    const tx = D.tmax.filter(v => v > -99), tn = D.tmin.filter(v => v < 99);
    return { k, n, prob, p50: pct(valid, .5), p90: pct(valid, .9), tx10: pct(tx, .1), tx50: pct(tx, .5), tx90: pct(tx, .9), tn50: pct(tn, .5) };
  });
  if (!rows.length) throw new Error("Sin días completos");
  const n = Math.max(...rows.map(r => r.n));
  setState("enState", meta.stale ? "warn" : "ok", (meta.stale ? "Guardado " : "") + n + " escenarios · " + fmtAt(meta.at));
  const bar = v => `<span class="en-bar"><i style="width:${v}%"></i></span>`;
  const word = v => v >= 80 ? "Muy probable" : v >= 60 ? "Probable" : v >= 30 ? "Posible" : v >= 10 ? "Poco probable" : "Muy poco probable";
  $("enDays").dataset.ok = "1";
  $("enDays").innerHTML = rows.map(r => `
    <div class="en-day">
      <div class="en-h"><b>${esc(dayName(r.k))}</b><span class="en-word l${r.prob[0] >= 60 ? 2 : r.prob[0] >= 30 ? 1 : 0}">${word(r.prob[0])}</span></div>
      <div class="en-p"><span>Lluvia (≥1 mm)</span>${bar(r.prob[0])}<b>${r.prob[0]}%</b></div>
      <div class="en-p"><span>≥10 mm</span>${bar(r.prob[1])}<b>${r.prob[1]}%</b></div>
      <div class="en-p"><span>≥25 mm</span>${bar(r.prob[2])}<b>${r.prob[2]}%</b></div>
      <div class="en-p"><span>≥50 mm</span>${bar(r.prob[3])}<b>${r.prob[3]}%</b></div>
      <small>Si llueve: ${r.p50 != null ? r.p50.toFixed(0) : "–"} mm típico · hasta ${r.p90 != null ? r.p90.toFixed(0) : "–"} mm (escenario húmedo, 9 de cada 10 quedan por debajo)</small>
      <small>Máxima ${r.tx50 != null ? r.tx50.toFixed(0) : "–"}° (entre ${r.tx10 != null ? r.tx10.toFixed(0) : "–"}° y ${r.tx90 != null ? r.tx90.toFixed(0) : "–"}°) · mínima ${r.tn50 != null ? r.tn50.toFixed(0) : "–"}°</small>
    </div>`).join("");
}

function init() {
  if (!$("enDays")) return;
  onPlace(p => { E.place = p; if (E.started) load(); });
  whenVisible($("probabilidad"), () => { E.started = true; load(); });
}
try { init(); } catch (e) { console.warn("CLIMA PY · ensembles", e); }
