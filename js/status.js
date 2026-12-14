// ESTADO DE LAS FUENTES — comprueba en vivo cada fuente que usa CLIMA PY: si responde, cuánto tarda y qué tan nuevo es su dato.
// Guarda en este dispositivo desde cuándo falla cada una. No es un monitoreo oficial de esos servicios.
import { whenVisible } from "./loader.js";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const RAW = "https://raw.githubusercontent.com/loretengo7-tech/climaxpy/";
const LS = "climapy:status:fail";
const SOURCES = [
  { id: "om", name: "Pronóstico (Open-Meteo)", url: "https://api.open-meteo.com/v1/forecast?latitude=-25.3&longitude=-57.6&current=temperature_2m", age: j => Date.parse(j.current.time + "Z") },
  { id: "emas", name: "Estaciones automáticas DMH", url: "/proxy/dmh/emas", age: j => Math.max(...Object.values(j.estaciones || {}).map(e => Date.parse(((e.ultima_observacion || {}).fecha || {}).utc?.replace("+0000", "Z")) || 0)) },
  { id: "dmh", name: "Avisos oficiales DMH", url: "/proxy/dmh/avisos", text: true },
  { id: "metar", name: "Aeropuertos (METAR)", url: "/proxy/metar?bbox=-28.5,-63,-19,-53.5&format=json&hours=3", age: j => Math.max(...j.map(m => (m.obsTime || 0) * 1000)) },
  { id: "glm", name: "Rayos (satélite GOES-19)", url: RAW + "rayos/lightning.json", age: j => Date.parse(j.updated), staleMin: 60 },
  { id: "cal", name: "Calibración y ranking", url: RAW + "data/calibration.json", age: j => Date.parse(j.updated), staleMin: 240 },
  { id: "ver", name: "Verificación de alertas", url: RAW + "data/alerts-verify.json", age: j => Date.parse(j.updated), staleMin: 240 },
  { id: "push", name: "Servidor de alarmas push", url: "https://climapy-push.animestudio-ai.workers.dev/", text: true, anyStatus: true },
];

function since(t) { const m = Math.round((Date.now() - t) / 6e4); return m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} días`; }

async function check(s) {
  const t0 = performance.now(), ctrl = new AbortController(), tm = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(s.url, { signal: ctrl.signal, cache: "no-store" });
    if (!r.ok && !s.anyStatus) throw new Error("HTTP " + r.status);
    const ms = Math.round(performance.now() - t0);
    let age = null;
    if (!s.text && s.age) { const j = await r.json(); const a = s.age(j); if (a > 0) age = a; }
    const stale = age && s.staleMin && Date.now() - age > s.staleMin * 6e4;
    return { ok: true, ms, age, stale };
  } catch (e) { return { ok: false, err: e.name === "AbortError" ? "no respondió en 15 s" : e.message }; }
  finally { clearTimeout(tm); }
}

async function run() {
  const box = $("ssBox"), st = $("ssState");
  st.dataset.kind = "wait"; st.textContent = "Comprobando…";
  box.innerHTML = SOURCES.map(s => `<div class="ss-row" id="ss-${s.id}"><span class="ss-dot" data-k="wait"></span><b>${esc(s.name)}</b><small class="muted">comprobando…</small></div>`).join("");
  let fails = {}; try { fails = JSON.parse(localStorage.getItem(LS) || "{}"); } catch (_) {}
  const res = await Promise.all(SOURCES.map(async s => {
    const r = await check(s), row = $("ss-" + s.id);
    if (r.ok) delete fails[s.id]; else fails[s.id] ||= Date.now();
    const k = !r.ok ? "bad" : r.stale ? "warn" : "ok";
    row.querySelector(".ss-dot").dataset.k = k;
    row.querySelector("small").textContent = !r.ok ? `Falla: ${r.err}${fails[s.id] ? ` · sin respuesta desde hace ${since(fails[s.id])} (visto desde este equipo)` : ""}`
      : `Responde en ${r.ms} ms${r.age ? ` · dato de hace ${since(r.age)}` : ""}${r.stale ? " · atrasado" : ""}`;
    return k;
  }));
  localStorage.setItem(LS, JSON.stringify(fails));
  const bad = res.filter(k => k !== "ok").length;
  st.dataset.kind = bad ? "warn" : "ok"; st.textContent = bad ? `${bad} con problemas` : "Todo funcionando";
}

function init() {
  if (!$("fuentes")) return;
  $("ssReload").addEventListener("click", run);
  whenVisible($("fuentes"), run);
}
try { init(); } catch (e) { console.warn("CLIMA PY · estado", e); }
