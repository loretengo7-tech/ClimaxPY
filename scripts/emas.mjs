// Estaciones Meteorológicas Automáticas (EMAs) de la DMH/DINAC: ~99 estaciones, ~50 transmitiendo.
// Fuente oficial pública: https://www.meteorologia.gov.py/emas/data.json (la misma que usa su página /emas/).
// Solo se aceptan valores físicamente posibles; una estación con datos viejos (> maxAgeH) se ignora.
const URL_EMAS = "https://www.meteorologia.gov.py/emas/data.json";
const num = v => typeof v === "number" && isFinite(v);

export async function fetchEmas(maxAgeH = 3, now = Date.now()) {
  const r = await fetch(URL_EMAS, { headers: { "User-Agent": "CLIMA-PY/1.0 (verificación)" }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error("EMAs DMH → HTTP " + r.status);
  const d = await r.json();
  const out = [];
  for (const e of Object.values(d.estaciones || {})) {
    const m = e.metadatos || {}, o = e.ultima_observacion || {};
    const t = Date.parse((o.fecha && o.fecha.utc || "").replace("+0000", "Z"));
    const temp = o.temperatura_aire && o.temperatura_aire.valor, rain = o.precipitacion && o.precipitacion.valor;
    if (!t || now - t > maxAgeH * 3600e3 || !num(m.latitud) || !num(m.longitud)) continue;
    if (m.latitud > -18 || m.latitud < -28.5 || m.longitud < -63 || m.longitud > -53.5) continue;
    out.push({
      id: "DMH" + (m.codigo_omm || m.codigo || m.id), name: [m.nombre, m.ciudad].filter(Boolean).join(" · "),
      lat: m.latitud, lon: m.longitud, elev: num(m.altura) ? m.altura : null, t: Math.floor(t / 1000),
      temp: num(temp) && temp > -15 && temp < 50 ? temp : null,
      rain: num(rain) && rain >= 0 && rain < 300 ? rain : null
    });
  }
  return out;
}
