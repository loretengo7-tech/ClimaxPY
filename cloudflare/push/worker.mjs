// CLIMA PY · servidor mínimo de alarmas Web Push (Cloudflare Worker, plan gratis).
// · POST /subscribe y /unsubscribe: guarda/borra la suscripción del navegador en KV (solo la dirección técnica
//   de push y la ciudad más cercana; ningún dato personal, sin cuentas).
// · Cada 5 minutos (cron): revisa boletines especiales de la DMH y alertas automáticas de nivel Peligro
//   (las mismas reglas de la app, js/rules.js) para 16 ciudades, y avisa SOLO lo nuevo.
// · Rayos: lee lightning.json (rama "rayos", generado por GitHub Actions cada ~10 min) y avisa a esa ciudad.
// · Preferencias por suscripción: tipos de alarma y horario de silencio (las oficiales y los rayos suenan siempre).
// Límite honesto: el aviso llega si el teléfono tiene conexión y las notificaciones permitidas; no hay garantía.
import { sendPush } from "./webpush.mjs";
import { evaluate, HOURLY_VARS } from "../../js/rules.js";

const ORIGINS = ["https://climaxpy.pages.dev", "https://climaxpy.netlify.app", "http://localhost:8099"];
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com|push\.api\.chromium\.org)$/;
const SITE = "https://climaxpy.pages.dev";
import { CITIES } from "../../scripts/cities.mjs";
const nearest = (lat, lon) => CITIES.reduce((b, c) => ((c[1] - lat) ** 2 + (c[2] - lon) ** 2 < (b[1] - lat) ** 2 + (b[2] - lon) ** 2 ? c : b))[0];

function cors(req) {
  const o = req.headers.get("Origin");
  return ORIGINS.includes(o) ? { "Access-Control-Allow-Origin": o, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", Vary: "Origin" } : {};
}
const json = (req, obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...cors(req) } });
async function keyOf(endpoint) { return "s:" + [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)))].map(b => b.toString(16).padStart(2, "0")).join(""); }

function validSub(s) {
  try {
    const u = new URL(s.endpoint);
    return u.protocol === "https:" && PUSH_HOSTS.test(u.hostname) && s.endpoint.length < 800 &&
      /^[\w-]{80,100}$/.test(s.keys.p256dh) && /^[\w-]{16,30}$/.test(s.keys.auth);
  } catch { return false; }
}

// ---------- «¿Llueve ahora?» · reportes anónimos de la gente ----------
// Se guarda solo: celda de ~11 km (lat/lon redondeadas a 0,1°), hora y tipo (0 no llueve, 1 llueve, 2 llueve fuerte).
// Sin datos personales: la IP solo se usa, mezclada con un día y resumida (hash), para aceptar 1 reporte cada 10 min.
// Cada reporte vence a los 60 minutos.
const cell = (lat, lon) => `${Math.round(lat * 10)}:${Math.round(lon * 10)}`;
const okCoord = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && lat > -28.5 && lat < -18.5 && lon > -63 && lon < -53.5;
async function rainPost(req, env, b) {
  const lat = +b.lat, lon = +b.lon, r = +b.r;
  if (!okCoord(lat, lon) || ![0, 1, 2].includes(r)) return json(req, { error: "datos inválidos" }, 400);
  const now = Date.now(), day = new Date(now).toISOString().slice(0, 10);
  const ip = req.headers.get("CF-Connecting-IP") || "";
  const h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip + day + "climapy")))].slice(0, 6).map(x => x.toString(16).padStart(2, "0")).join("");
  const key = "r:" + cell(lat, lon);
  let list = []; try { list = JSON.parse((await env.SUBS.get(key)) || "[]"); } catch (_) {}
  list = list.filter(x => now - x.t < 3600e3);
  if (list.some(x => x.h === h && now - x.t < 600e3)) return json(req, { ok: true, repeated: true });
  list.push({ t: now, r, h });
  await env.SUBS.put(key, JSON.stringify(list.slice(-60)), { expirationTtl: 3700 });
  return json(req, { ok: true });
}
async function rainGet(req, env, url) {
  const lat = +url.searchParams.get("lat"), lon = +url.searchParams.get("lon");
  if (!okCoord(lat, lon)) return json(req, { error: "datos inválidos" }, 400);
  const la = Math.round(lat * 10), lo = Math.round(lon * 10), now = Date.now(), out = [];
  const keys = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) keys.push([i, j, `r:${la + i}:${lo + j}`]);
  await Promise.all(keys.map(async ([i, j, k]) => {
    let list = []; try { list = JSON.parse((await env.SUBS.get(k, { cacheTtl: 60 })) || "[]"); } catch (_) {}
    for (const x of list) if (now - x.t < 3600e3) out.push({ m: Math.round((now - x.t) / 6e4), r: x.r, near: i === 0 && j === 0 });
  }));
  out.sort((a, b) => a.m - b.m);
  return json(req, { ok: true, reports: out.slice(0, 100) });
}

// ---------- Comprobantes de donación ----------
// La persona sube la captura de su transferencia (achicada en su celular, sin metadatos). Se guarda en KV 90 días.
// Solo la ve quien recibe esa donación, con su clave privada (secretos del Worker: DON_ADMIN_ANIMALES para Dame Una Pata,
// DON_ADMIN_CLIMAPY para las metas del proyecto). El público solo ve el total CONFIRMADO por quien recibe.
const GOALS = ["precision", "personas", "animales"];
const DON_TTL = 90 * 86400;
const ipHash = async (req, salt) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode((req.headers.get("CF-Connecting-IP") || "") + salt)))].slice(0, 8).map(x => x.toString(16).padStart(2, "0")).join("");
function sameStr(a, b) { if (typeof a !== "string" || typeof b !== "string" || !a || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
function adminGoals(req, env) {
  const tok = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/, "");
  if (sameStr(tok, env.DON_ADMIN_ANIMALES || "")) return { who: "Dame Una Pata Paraguay", goals: ["animales"] };
  if (sameStr(tok, env.DON_ADMIN_CLIMAPY || "")) return { who: "CLIMA PY", goals: ["precision", "personas"] };
  return null;
}
async function donPost(req, env, text) {
  let b; try { b = JSON.parse(text); } catch { return json(req, { error: "json" }, 400); }
  const goal = b.goal, amt = Math.round(+b.amount);
  if (!GOALS.includes(goal) || !(amt >= 1000 && amt <= 100000000)) return json(req, { error: "Revisá la meta y el monto." }, 400);
  if (b.consent !== true) return json(req, { error: "Falta aceptar el envío del comprobante." }, 400);
  if (typeof b.img !== "string" || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(b.img) || b.img.length > 700000) return json(req, { error: "La imagen no es válida." }, 400);
  const fd = String(b.date || ""), fdt = Date.parse(fd + "T12:00:00-03:00");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fd) || !(fdt <= Date.now() + 864e5 && fdt >= Date.now() - 31 * 864e5)) return json(req, { error: "Poné la fecha de la transferencia (de los últimos 30 días)." }, 400);
  const day = new Date().toISOString().slice(0, 10), h = await ipHash(req, day + "don"), lk = "dl:" + h;
  const n = +((await env.SUBS.get(lk)) || 0); if (n >= 5) return json(req, { error: "Llegaste al máximo de 5 comprobantes por día." }, 429);
  const id = Date.now().toString(36) + "-" + crypto.randomUUID().slice(0, 8), key = `d:${goal}:${id}`;
  const name = String(b.name || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 60);
  await env.SUBS.put(key, b.img, { expirationTtl: DON_TTL, metadata: { t: Date.now(), amt, goal, st: "pend", name, fd } });
  await env.SUBS.put(lk, String(n + 1), { expirationTtl: 90000 });
  return json(req, { ok: true, id });
}
async function donList(req, env) {
  const a = adminGoals(req, env); if (!a) return json(req, { error: "clave incorrecta" }, 401);
  const out = [];
  for (const g of a.goals) { let cur; do { const r = await env.SUBS.list({ prefix: `d:${g}:`, cursor: cur }); for (const k of r.keys) if (k.metadata) out.push({ k: k.name, ...k.metadata }); cur = r.list_complete ? null : r.cursor; } while (cur); }
  out.sort((x, y) => y.t - x.t);
  return json(req, { ok: true, who: a.who, items: out });
}
async function donImg(req, env, url) {
  const a = adminGoals(req, env); if (!a) return json(req, { error: "clave incorrecta" }, 401);
  const k = url.searchParams.get("k") || ""; const g = k.split(":")[1];
  if (!/^d:[a-z]+:[\w-]+$/.test(k) || !a.goals.includes(g)) return json(req, { error: "no permitido" }, 403);
  const img = await env.SUBS.get(k); if (!img) return json(req, { error: "no existe" }, 404);
  return json(req, { ok: true, img });
}
async function donTotals(env) {
  const tot = Object.fromEntries(GOALS.map(g => [g, { amt: 0, n: 0 }]));
  for (const g of GOALS) { let cur; do { const r = await env.SUBS.list({ prefix: `d:${g}:`, cursor: cur }); for (const k of r.keys) if (k.metadata && k.metadata.st === "ok") { tot[g].amt += k.metadata.amt; tot[g].n++; } cur = r.list_complete ? null : r.cursor; } while (cur); }
  return tot;
}
async function donState(req, env, b) {
  const a = adminGoals(req, env); if (!a) return json(req, { error: "clave incorrecta" }, 401);
  const k = String(b.k || ""), g = k.split(":")[1];
  if (!/^d:[a-z]+:[\w-]+$/.test(k) || !a.goals.includes(g) || !["ok", "no", "pend"].includes(b.st)) return json(req, { error: "no permitido" }, 403);
  if (b.st === "ok" && b.check !== true) return json(req, { error: "Primero verificá en la captura que la fecha y el monto coinciden." }, 400);
  const r = await env.SUBS.getWithMetadata(k); if (!r.value) return json(req, { error: "no existe" }, 404);
  const left = Math.max(60, Math.round((r.metadata.t / 1000 + DON_TTL) - Date.now() / 1000));
  await env.SUBS.put(k, r.value, { expirationTtl: left, metadata: { ...r.metadata, st: b.st } });
  await env.SUBS.put("dtot", JSON.stringify({ t: Date.now(), tot: await donTotals(env) }));
  return json(req, { ok: true });
}

async function handle(req, env) {
  const url = new URL(req.url);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  if (!ORIGINS.includes(req.headers.get("Origin") || "")) return json(req, { error: "origen no permitido" }, 403);
  if (req.method === "GET" && url.pathname === "/lluvia") return rainGet(req, env, url);
  if (req.method === "GET" && url.pathname === "/donaciones/total") { const d = JSON.parse((await env.SUBS.get("dtot", { cacheTtl: 60 })) || '{"tot":{}}'); return json(req, { ok: true, tot: d.tot }); }
  if (req.method === "GET" && url.pathname === "/donaciones") return donList(req, env);
  if (req.method === "GET" && url.pathname === "/donacion/img") return donImg(req, env, url);
  if (req.method === "POST" && url.pathname === "/donacion") { const t = await req.text(); if (t.length > 720000) return json(req, { error: "La imagen es muy pesada." }, 413); return donPost(req, env, t); }
  if (req.method !== "POST") return json(req, { error: "método" }, 405);
  const text = await req.text();
  if (text.length > 2000) return json(req, { error: "muy grande" }, 413);
  let b; try { b = JSON.parse(text); } catch { return json(req, { error: "json" }, 400); }
  if (url.pathname === "/subscribe") {
    const s = b.sub;
    if (!s || !s.keys || !validSub(s)) return json(req, { error: "suscripción inválida" }, 400);
    const city = CITIES.some(c => c[0] === b.city) ? b.city : nearest(+b.lat || -25.29, +b.lon || -57.65);
    const t = "o" + String(b.types || "srwhcl").replace(/[^srwhcl]/g, "").slice(0, 6);
    const q = /^([01]?\d|2[0-3])-([01]?\d|2[0-3])$/.test(b.quiet || "") ? b.quiet : "";
    await env.SUBS.put(await keyOf(s.endpoint), "1", { metadata: { e: s.endpoint, p: s.keys.p256dh, a: s.keys.auth, c: city, t, q } });
    return json(req, { ok: true, city });
  }
  if (url.pathname === "/lluvia") return rainPost(req, env, b);
  if (url.pathname === "/donacion/estado") return donState(req, env, b);
  if (url.pathname === "/unsubscribe") {
    if (typeof b.endpoint === "string") await env.SUBS.delete(await keyOf(b.endpoint));
    return json(req, { ok: true });
  }
  if (url.pathname === "/test") { // aviso de prueba solo a esa suscripción, para comprobar que llega
    const s = b.sub; if (!s || !s.keys || !validSub(s)) return json(req, { error: "suscripción inválida" }, 400);
    const st = await sendPush(s, { title: "🔔 CLIMA PY · prueba", body: "Las alarmas funcionan en este dispositivo. Así te vamos a avisar.", tag: "test", url: SITE + "/#alertas" }, JSON.parse(env.VAPID_JWK), SITE);
    return json(req, { ok: st < 300, status: st });
  }
  return json(req, { error: "no encontrado" }, 404);
}

const LIGHTNING_URL = "https://raw.githubusercontent.com/loretengo7-tech/climaxpy/rayos/lightning.json";
// Horario de silencio "23-6" (hora de Paraguay, UTC−3)
function quiet(q, now) {
  const m = /^(\d+)-(\d+)$/.exec(q || ""); if (!m) return false;
  const h = (new Date(now).getUTCHours() + 21) % 24, a = +m[1], b = +m[2];
  return a <= b ? h >= a && h < b : h >= a || h < b;
}

async function get(url) {
  const r = await fetch(url, { headers: { "User-Agent": "CLIMA-PY-push/1.0" } });
  if (!r.ok) throw new Error(url.split("?")[0] + " " + r.status);
  return r.json();
}

async function check(env) {
  const now = Date.now();
  const sent = JSON.parse((await env.SUBS.get("sent")) || "{}");
  const out = []; // {key, cities|null(=todos), data}
  try {
    const pub = await get("https://www.meteorologia.gov.py/wp-json/wp/v2/publish?per_page=10&_fields=id,date,title,link");
    for (const p of pub) {
      const t = (p.title && p.title.rendered || "").replace(/&#8211;/g, "–").replace(/&[a-z#0-9]+;/g, " ").trim();
      if (!/especial|alerta|aviso/i.test(t) || /caacup/i.test(t) || now - Date.parse(p.date + "-03:00") > 12 * 3600e3) continue;
      const key = "dmh:" + p.id;
      if (!sent[key]) out.push({ key, cities: null, type: "o", urgent: true, data: { title: "🔴 AVISO OFICIAL · DMH", body: t, tag: key, url: p.link || SITE + "/#alertas", level: 3 } });
    }
  } catch (e) { console.log("DMH:", e.message); }
  try {
    const d = await get("https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
      latitude: CITIES.map(c => c[1]).join(","), longitude: CITIES.map(c => c[2]).join(","),
      hourly: HOURLY_VARS, forecast_days: "4", timezone: "auto", timeformat: "unixtime"
    }));
    (Array.isArray(d) ? d : [d]).forEach((loc, i) => {
      for (const a of evaluate(loc, now / 1000, CITIES[i][0]).filter(a => a.level >= 2)) {
        const key = `auto:${CITIES[i][0]}:${a.id}:${new Date(a.from).toISOString().slice(0, 10)}`;
        const type = { severe: "s", storm: "s", rain: "r", wind: "w", heat: "h", cold: "c" }[a.id] || "s";
        if (!sent[key]) out.push({ key, cities: [CITIES[i][0]], type, urgent: false, data: { title: "⚠️ " + a.title + " · " + CITIES[i][0], body: a.message + " (Estimación de CLIMA PY, no es aviso oficial.)", tag: key, url: SITE + "/#alertas", level: 2 } });
      }
    });
  } catch (e) { console.log("Open-Meteo:", e.message); }
  try {
    const lx = await get(LIGHTNING_URL + "?t=" + Math.floor(now / 60e3));
    if (now - Date.parse(lx.updated) < 40 * 60e3) for (const [city, hk] of Object.entries(lx.cities || {})) {
      const key = `rx:${city}:${hk}`;
      if (!sent[key] && now - Date.parse(hk + ":00Z") < 2 * 3600e3) out.push({ key, cities: [city], type: "l", urgent: true, data: { title: "⚡ Rayos cerca de " + city, body: `El satélite GOES-19 detectó rayos a menos de ${lx.radiusKm} km de ${city} (imagen con ~20–25 min de demora). Si estás afuera, buscá refugio en un edificio o auto cerrado y esperá 30 min desde el último trueno.`, tag: "rx:" + city, url: SITE + "/#rayos", level: 3 } });
    }
  } catch (e) { console.log("Rayos:", e.message); }
  if (!out.length) return { sent: 0 };

  const subs = []; let cursor;
  do { const l = await env.SUBS.list({ prefix: "s:", cursor }); subs.push(...l.keys); cursor = l.list_complete ? null : l.cursor; } while (cursor);
  const jwk = JSON.parse(env.VAPID_JWK); let n = 0;
  for (const k of subs) {
    const m = k.metadata; if (!m) continue;
    const types = m.t || "osrwhcl";
    for (const o of out.filter(o => (!o.cities || o.cities.includes(m.c)) && types.includes(o.type))) {
      const data = !o.urgent && quiet(m.q, now) ? { ...o.data, silent: true, body: o.data.body + " (Llegó en silencio por tu horario de descanso.)" } : o.data;
      const st = await sendPush({ endpoint: m.e, keys: { p256dh: m.p, auth: m.a } }, data, jwk, SITE).catch(() => 0);
      if (st === 404 || st === 410) { await env.SUBS.delete(k.name); break; }
      if (st >= 200 && st < 300) n++;
    }
  }
  for (const o of out) sent[o.key] = now;
  for (const k of Object.keys(sent)) if (now - sent[k] > 10 * 864e5) delete sent[k];
  await env.SUBS.put("sent", JSON.stringify(sent));
  return { sent: n, events: out.length, subs: subs.length };
}

// Respaldo del horario de GitHub (que a veces no se activa): una vez por hora lanza la calibración.
// Solo si existe el secreto GH_TOKEN (clave de GitHub con permiso únicamente de "Actions" sobre ClimaxPY).
async function kickCalibration(env, wf = "calibracion.yml") {
  const r = await fetch("https://api.github.com/repos/loretengo7-tech/ClimaxPY/actions/workflows/" + wf + "/dispatches", {
    method: "POST",
    headers: { Authorization: "Bearer " + env.GH_TOKEN, Accept: "application/vnd.github+json", "User-Agent": "CLIMA-PY-worker", "X-GitHub-Api-Version": "2022-11-28" },
    body: JSON.stringify({ ref: "claude/clima-py-v9" })
  });
  console.log(wf + " → GitHub:", r.status);
}

export default {
  fetch: (req, env) => handle(req, env).catch(e => json(req, { error: "error interno" }, 500)),
  scheduled: (ev, env, ctx) => {
    ctx.waitUntil(check(env).then(r => console.log(JSON.stringify(r))));
    const min = new Date(ev.scheduledTime).getUTCMinutes();
    if (env.GH_TOKEN && min === 20) ctx.waitUntil(kickCalibration(env).catch(e => console.log("GitHub:", e.message)));
    if (env.GH_TOKEN && min % 10 === 5) ctx.waitUntil(kickCalibration(env, "rayos.yml").catch(e => console.log("GitHub:", e.message)));
  }
};
