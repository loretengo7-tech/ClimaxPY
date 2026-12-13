// CLIMA PY — capa de datos. Sin backend: todo se consulta desde el navegador.
// Documentación: https://open-meteo.com/en/docs · https://open-meteo.com/en/docs/geocoding-api

export class HttpError extends Error {
  constructor(message, status, retryable) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.retryable = retryable;
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const inflight = new Map();

/**
 * fetch con timeout, reintentos controlados, validación HTTP/JSON y cancelación externa.
 * No usa AbortSignal.any/AbortSignal.timeout (no existen en Safari 14–15).
 */
export async function fetchJSON(url, { timeout = 12000, retries = 2, signal, validate } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal && signal.aborted) throw abortError();
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeout);
    const onAbort = () => ctrl.abort();
    if (signal) signal.addEventListener("abort", onAbort);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
      let body = null;
      try { body = await res.json(); } catch (_) { /* cuerpo no JSON */ }
      if (!res.ok) {
        const reason = body && body.reason ? body.reason : "HTTP " + res.status;
        // 4xx (salvo 408) no se reintenta: parámetros inválidos o límite diario.
        throw new HttpError(reason, res.status, res.status >= 500 || res.status === 408);
      }
      if (!body) throw new HttpError("Respuesta vacía o no válida", res.status, true);
      if (body.error) throw new HttpError(body.reason || "Error del proveedor", res.status, false);
      if (validate) validate(body);
      return body;
    } catch (err) {
      if (signal && signal.aborted) throw abortError();
      if (timedOut) err = new HttpError("La consulta tardó demasiado (" + Math.round(timeout / 1000) + " s)", 0, true);
      else if (err.name === "TypeError") err = new HttpError("Sin conexión con el servidor", 0, true);
      lastError = err;
      if (!err.retryable || attempt === retries) throw err;
      await sleep(700 * Math.pow(2, attempt));
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
    }
  }
  throw lastError;
}

function abortError() {
  const e = new Error("Consulta cancelada");
  e.name = "AbortError";
  return e;
}

/** Evita solicitudes duplicadas idénticas que estén en curso. */
function dedupe(key, factory) {
  if (inflight.has(key)) return inflight.get(key);
  const p = factory().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

const round4 = n => Math.round(n * 1e4) / 1e4;

// ---------- Validación de esquemas ----------
function assertSeries(block, keys, label) {
  if (!block || !Array.isArray(block.time) || !block.time.length) throw new HttpError(label + ": sin serie temporal", 200, false);
  for (const k of keys) {
    if (!Array.isArray(block[k]) || block[k].length !== block.time.length) throw new HttpError(label + ": falta la variable " + k, 200, false);
  }
}

// ---------- Pronóstico principal ----------
const CURRENT = "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m";
const HOURLY = "temperature_2m,precipitation_probability,precipitation,weather_code,is_day";
const DAILY = "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,uv_index_max,sunrise,sunset,wind_speed_10m_max";

export function forecastUrl(lat, lon) {
  return "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
    latitude: round4(lat), longitude: round4(lon),
    current: CURRENT, hourly: HOURLY, daily: DAILY,
    timezone: "auto", forecast_days: "7", timeformat: "unixtime"
  });
}

export function getForecast(lat, lon, signal) {
  const url = forecastUrl(lat, lon);
  return dedupe(url, () => fetchJSON(url, {
    signal, timeout: 12000, retries: 2,
    validate(d) {
      if (!d.current || typeof d.current.temperature_2m !== "number") throw new HttpError("Datos actuales incompletos", 200, false);
      assertSeries(d.hourly, HOURLY.split(","), "Pronóstico horario");
      assertSeries(d.daily, DAILY.split(","), "Pronóstico diario");
    }
  }));
}

// ---------- Modelos numéricos (consultas independientes) ----------
// Nombres válidos según https://open-meteo.com/en/docs (parámetro "models").
export const MODELS = [
  { id: "ecmwf", api: "ecmwf_ifs025", name: "ECMWF IFS", org: "Centro Europeo · 0,25°", color: "#7ce0bd" },
  { id: "gfs", api: "gfs_seamless", name: "NOAA GFS", org: "EE. UU. · 0,11–0,25°", color: "#79aaff" },
  { id: "icon", api: "icon_seamless", name: "DWD ICON", org: "Alemania · 13 km", color: "#f7c879" },
  // Modelos de inteligencia artificial y Canadá (identificadores verificados en el código fuente de Open-Meteo)
  { id: "aifs", api: "ecmwf_aifs025_single", name: "ECMWF AIFS", org: "Europa · IA · 0,25°", color: "#a48bff" },
  // GraphCast (gfs_graphcast025): se probó el 13/12/2026 y Open-Meteo devolvía solo valores vacíos para Paraguay.
  // Volver a agregarlo cuando el log del GitHub Action deje de decir "modelos sin datos: graphcast".
  { id: "gem", api: "gem_seamless", name: "GEM", org: "Canadá · 15–25 km", color: "#8ae4e9" }
];

export function getModel(lat, lon, model, signal) {
  const url = "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
    latitude: round4(lat), longitude: round4(lon),
    hourly: "temperature_2m,precipitation", models: model,
    timezone: "auto", forecast_days: "3", timeformat: "unixtime"
  });
  return dedupe(url, () => fetchJSON(url, {
    signal, timeout: 15000, retries: 1,
    validate(d) {
      assertSeries(d.hourly, ["temperature_2m"], model);
      if (!d.hourly.temperature_2m.some(v => typeof v === "number")) throw new HttpError("El modelo no tiene datos para este punto", 200, false);
    }
  }));
}

// ---------- Búsqueda de localidades ----------
export async function searchPlaces(query, signal) {
  const url = "https://geocoding-api.open-meteo.com/v1/search?" + new URLSearchParams({ name: query, count: "20", language: "es", format: "json" });
  const j = await fetchJSON(url, { signal, timeout: 9000, retries: 1 });
  return (j.results || []).filter(x => x.country_code === "PY").slice(0, 8);
}

// ---------- Caché local (último pronóstico válido por localidad) ----------
const LS = "climapy:fc:";
export function saveCached(key, data) {
  try { localStorage.setItem(LS + key, JSON.stringify({ at: Date.now(), data })); } catch (_) {}
}
export function loadCached(key, maxAgeMs = 6 * 3600e3) {
  try {
    const raw = localStorage.getItem(LS + key);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return Date.now() - v.at < maxAgeMs ? v : null;
  } catch (_) { return null; }
}
