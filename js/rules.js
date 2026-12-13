// REGLAS DE AVISO AUTOMÁTICO — compartidas por la app (js/alerts.js) y el bot de Telegram (scripts/telegram.mjs).
// Sin DOM. Criterios propios de CLIMA PY, publicados en pantalla; NO son umbrales oficiales.
// Datos: Open-Meteo, variables horarias temperature_2m, apparent_temperature, precipitation,
// precipitation_probability, weather_code, wind_gusts_10m, cape, lifted_index (unixtime).
//
// Anticipación: se analizan las próximas 72 h para avisar con tiempo, no cuando la tormenta ya llegó.
// Inestabilidad (CAPE = energía disponible para tormentas, J/kg; LI = índice de elevación):
//   CAPE ≥ 1000 y LI ≤ −2 → atmósfera inestable · CAPE ≥ 2500 y LI ≤ −5 → muy inestable (tormentas fuertes posibles).
// Son escalas de uso general en meteorología operativa. Nunca se estiman tornados ni granizo.

export const HORIZON_H = 72;
export const CRITERIA = [
  { id: "severe", name: "Tormentas fuertes", test: "Nivel 2: atmósfera muy inestable (CAPE ≥ 2500 J/kg y LI ≤ −5) con tormenta o probabilidad de lluvia ≥ 40 % en la misma hora." },
  { id: "storm", name: "Tormentas", test: "Nivel 1: el modelo pronostica tormenta (código WMO 95–99), o atmósfera inestable (CAPE ≥ 1000 y LI ≤ −2) con probabilidad de lluvia ≥ 50 %." },
  { id: "rain", name: "Lluvia intensa", test: "Nivel 1: ≥ 20 mm en una hora o ≥ 50 mm en 24 h. Nivel 2: ≥ 40 mm/h o ≥ 80 mm/24 h." },
  { id: "wind", name: "Vientos fuertes", test: "Nivel 1: ráfagas ≥ 60 km/h. Nivel 2: ráfagas ≥ 90 km/h." },
  { id: "heat", name: "Calor extremo", test: "Nivel 1: máxima ≥ 39 °C o sensación ≥ 42 °C. Nivel 2: máxima ≥ 42 °C." },
  { id: "cold", name: "Frío / heladas", test: "Nivel 1: mínima ≤ 3 °C. Nivel 2: mínima ≤ 0 °C (posible helada)." }
];

export const ADVICE = {
  severe: ["Prepará ahora: cargá el celular, guardá agua y linterna.", "Entrá a un lugar seguro antes de que empiece; no esperes a ver el cielo negro.", "Alejate de árboles, carteles y cables. Asegurá techos livianos."],
  storm: ["Evitá espacios abiertos, árboles aislados y estructuras metálicas.", "Desconectá artefactos eléctricos sensibles.", "Asegurá objetos sueltos en patios y balcones."],
  rain: ["No cruces calles ni arroyos inundados, ni a pie ni en vehículo.", "Mantené limpias canaletas y desagües.", "Alejate de cauces de arroyos durante y después de la lluvia."],
  wind: ["Alejate de árboles, carteles y cables eléctricos.", "Asegurá techos livianos y objetos que puedan volar.", "Manejá con precaución, especialmente en rutas abiertas."],
  heat: ["Tomá agua con frecuencia aunque no tengas sed.", "Evitá el sol entre las 10 y las 17 h.", "Prestá atención a niños, personas mayores y mascotas."],
  cold: ["Abrigate en capas y protegé a personas mayores y niños.", "No uses braseros ni estufas a combustión en ambientes cerrados.", "Protegé cultivos y animales si se prevé helada."]
};

const num = v => typeof v === "number" && isFinite(v);

function fmt(t, tz, opts) { return new Intl.DateTimeFormat("es-PY", { timeZone: tz, hour12: false, ...opts }).format(t * 1000); }
function when(a, b, tz, now) {
  const day = t => fmt(t, tz, { year: "numeric", month: "2-digit", day: "2-digit" });
  const d0 = day(now), d1 = day(now + 86400), da = day(a);
  const dn = da === d0 ? "Hoy" : da === d1 ? "Mañana" : fmt(a, tz, { weekday: "long" }).replace(/^./, c => c.toUpperCase());
  const ha = fmt(a, tz, { hour: "2-digit" }), hb = fmt(b, tz, { hour: "2-digit" });
  const same = day(b - 1) === da;
  return same ? `${dn} entre las ${ha} y las ${hb} h` : `${dn} desde las ${ha} h hasta ${fmt(b - 1, tz, { weekday: "long" })} ${hb} h`;
}

// Devuelve [{ id, level, title, detail, message, from, to, hoursAway }] (from/to en ms).
export function evaluate(d, nowSec = Date.now() / 1000, place = "") {
  const h = d.hourly, tz = d.timezone || "America/Asuncion", out = [];
  if (!h || !Array.isArray(h.time)) return out;
  const end = nowSec + HORIZON_H * 3600, idx = [];
  for (let i = 0; i < h.time.length; i++) if (h.time[i] >= nowSec - 3600 && h.time[i] <= end) idx.push(i);
  if (!idx.length) return out;
  const g = (k, i) => (h[k] ? h[k][i] : null);
  const span = arr => [Math.min(...arr.map(i => h.time[i])), Math.max(...arr.map(i => h.time[i])) + 3600];
  // Episodios: horas separadas por más de 3 h son eventos distintos (no se unen en una ventana enorme).
  const episodes = arr => { const eps = []; let cur = []; arr.forEach(i => { if (cur.length && h.time[i] - h.time[cur[cur.length - 1]] > 3 * 3600) { eps.push(cur); cur = []; } cur.push(i); }); if (cur.length) eps.push(cur); return eps; };
  const firstEp = arr => { const eps = episodes(arr); return { win: span(eps[0]), more: eps.slice(1, 3).map(span) }; };
  const inWin = (a, b) => idx.filter(i => h.time[i] >= a && h.time[i] < b);
  const extras = (a, b) => {
    const w = inWin(a - 3 * 3600, b + 3 * 3600), parts = [];
    const gu = Math.max(0, ...w.map(i => g("wind_gusts_10m", i)).filter(num));
    let rs = 0; w.forEach(i => { if (num(g("precipitation", i))) rs += g("precipitation", i); });
    const pp = Math.max(0, ...w.map(i => g("precipitation_probability", i)).filter(num));
    if (rs >= 1) parts.push(`lluvia de hasta ${Math.round(rs)} mm`);
    if (gu >= 40) parts.push(`ráfagas de hasta ${Math.round(gu)} km/h`);
    if (pp >= 30) parts.push(`probabilidad de lluvia ${Math.round(pp)} %`);
    return parts;
  };
  const push = (id, level, title, detail, a, b, what, more = []) => {
    const ex = extras(a, b);
    const away = Math.max(0, Math.round((a - nowSec) / 3600));
    const message = `${place ? place + ": " : ""}${when(a, b, tz, nowSec)} — ${what}${ex.length ? ", con " + ex.join(", ") : ""}.` + (away >= 2 ? ` Faltan unas ${away} h: hay tiempo para prepararse.` : " Puede empezar en cualquier momento.") + (more.length ? " También " + more.map(([x, y]) => when(x, y, tz, nowSec).replace(/^./, c => c.toLowerCase())).join(" y ") + "." : "");
    out.push({ id, level, title, detail, message, from: a * 1000, to: b * 1000, hoursAway: away });
  };

  // Tormentas (código WMO) e inestabilidad (CAPE/LI)
  const severe = idx.filter(i => num(g("cape", i)) && g("cape", i) >= 2500 && num(g("lifted_index", i)) && g("lifted_index", i) <= -5 && (g("weather_code", i) >= 95 || g("precipitation_probability", i) >= 40));
  const storm = idx.filter(i => g("weather_code", i) >= 95 || (num(g("cape", i)) && g("cape", i) >= 1000 && num(g("lifted_index", i)) && g("lifted_index", i) <= -2 && g("precipitation_probability", i) >= 50));
  if (severe.length) {
    const { win: [a, b], more } = firstEp(severe), cape = Math.max(...severe.map(i => g("cape", i)));
    push("severe", 2, "Tormentas fuertes posibles", `Atmósfera muy inestable (CAPE hasta ${Math.round(cape)} J/kg). ${severe.length} h con condiciones para tormentas fuertes.`, a, b, "posibles tormentas fuertes con rayos", more);
  } else if (storm.length) {
    const { win: [a, b], more } = firstEp(storm);
    push("storm", 1, "Posibles tormentas", `${storm.length} h con tormenta pronosticada o atmósfera inestable.`, a, b, "posibles tormentas con rayos", more);
  }

  const rainH = idx.filter(i => num(g("precipitation", i)) && g("precipitation", i) >= 20);
  let best24 = 0, at24 = idx[0];
  for (const i of idx) { let s = 0; for (let k = i; k < i + 24 && k < h.time.length; k++) s += g("precipitation", k) || 0; if (s > best24) { best24 = s; at24 = i; } }
  const maxH = Math.max(0, ...idx.map(i => g("precipitation", i) || 0));
  if (rainH.length || best24 >= 50) {
    const lvl = maxH >= 40 || best24 >= 80 ? 2 : 1;
    const { win: [a, b], more } = rainH.length ? firstEp(rainH) : { win: [h.time[at24], h.time[at24] + 86400], more: [] };
    push("rain", lvl, lvl === 2 ? "Lluvia muy intensa" : "Lluvia intensa", `Máximo horario ${maxH.toFixed(1)} mm · acumulado 24 h hasta ${best24.toFixed(0)} mm.`, a, b, lvl === 2 ? "lluvia muy intensa, con riesgo de calles anegadas" : "lluvia intensa", more);
  }

  const gust = idx.filter(i => num(g("wind_gusts_10m", i)) && g("wind_gusts_10m", i) >= 60);
  if (gust.length) {
    const mx = Math.max(...gust.map(i => g("wind_gusts_10m", i))), { win: [a, b], more } = firstEp(gust);
    push("wind", mx >= 90 ? 2 : 1, mx >= 90 ? "Ráfagas muy fuertes" : "Ráfagas fuertes", `Ráfagas de hasta ${Math.round(mx)} km/h.`, a, b, `viento con ráfagas de hasta ${Math.round(mx)} km/h`, more);
  }

  const T = idx.map(i => g("temperature_2m", i)).filter(num), AP = idx.map(i => g("apparent_temperature", i)).filter(num);
  if (T.length) {
    const tmax = Math.max(...T), app = AP.length ? Math.max(...AP) : tmax;
    if (tmax >= 39 || app >= 42) {
      const hot = idx.filter(i => g("temperature_2m", i) >= 37), [a, b] = span(hot.length ? hot : idx);
      push("heat", tmax >= 42 ? 2 : 1, tmax >= 42 ? "Calor extremo" : "Calor intenso", `Máxima prevista ${Math.round(tmax)} °C · sensación hasta ${Math.round(app)} °C.`, a, b, `calor de hasta ${Math.round(tmax)} °C (sensación ${Math.round(app)} °C)`);
    }
    const tmin = Math.min(...T);
    if (tmin <= 3) {
      const cold = idx.filter(i => g("temperature_2m", i) <= 5), [a, b] = span(cold.length ? cold : idx);
      push("cold", tmin <= 0 ? 2 : 1, tmin <= 0 ? "Posible helada" : "Frío intenso", `Mínima prevista ${Math.round(tmin)} °C.`, a, b, tmin <= 0 ? `helada, mínima de ${Math.round(tmin)} °C` : `frío intenso, mínima de ${Math.round(tmin)} °C`);
    }
  }
  return out.sort((x, y) => y.level - x.level || x.from - y.from);
}

export const HOURLY_VARS = "temperature_2m,apparent_temperature,precipitation,precipitation_probability,weather_code,wind_gusts_10m,cape,lifted_index";
