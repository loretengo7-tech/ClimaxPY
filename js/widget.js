// WIDGET INSERTABLE — /widget.html?lat=-25.29&lon=-57.65&name=Asunción&theme=dark
// Muestra el tiempo actual, 3 días y el aviso automático más importante (reglas de js/rules.js).
import { evaluate, HOURLY_VARS } from "./rules.js";
import { wmo } from "./weather.js";
const q = new URLSearchParams(location.search);
const lat = +q.get("lat"), lon = +q.get("lon"), name = (q.get("name") || "").slice(0, 40);
const $ = id => document.getElementById(id);
if (q.get("theme") === "light") document.body.classList.add("light");

async function run() {
  if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) { $("wDesc").textContent = "Faltan coordenadas"; return; }
  $("wPlace").textContent = name || "CLIMA PY";
  $("w").href = "https://climaxpy.netlify.app/";
  const url = "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
    latitude: lat.toFixed(3), longitude: lon.toFixed(3), current: "temperature_2m,apparent_temperature,weather_code,is_day",
    hourly: HOURLY_VARS, daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    forecast_days: "4", timezone: "auto", timeformat: "unixtime"
  });
  try {
    const r = await fetch(url); if (!r.ok) throw new Error(r.status === 429 ? "Límite de consultas" : "HTTP " + r.status);
    const d = await r.json(), c = d.current, w = wmo(c.weather_code, c.is_day);
    $("wTemp").textContent = Math.round(c.temperature_2m) + "°";
    $("wDesc").textContent = w.text;
    $("wFeels").textContent = "Sensación " + Math.round(c.apparent_temperature) + "°";
    $("wTime").textContent = new Intl.DateTimeFormat("es-PY", { timeZone: d.timezone, hour: "2-digit", minute: "2-digit", hour12: false }).format(c.time * 1000) + " h";
    $("wDays").innerHTML = d.daily.time.slice(0, 3).map((t, i) => `<div><small>${i === 0 ? "Hoy" : new Intl.DateTimeFormat("es-PY", { timeZone: d.timezone, weekday: "short" }).format(t * 1000)}</small><b>${Math.round(d.daily.temperature_2m_max[i])}° / ${Math.round(d.daily.temperature_2m_min[i])}°</b><small>💧 ${d.daily.precipitation_probability_max[i] ?? "–"}%</small></div>`).join("");
    const a = evaluate(d, Date.now() / 1000)[0];
    if (a) { const el = $("wAlert"); el.hidden = false; el.className = "w-alert l" + a.level; el.textContent = "⚠ " + a.title + " · " + a.message.split(" — ")[0]; }
  } catch (e) { $("wDesc").textContent = "Sin datos ahora"; $("wFeels").textContent = e.message; }
}
run();
setInterval(run, 30 * 60e3);
