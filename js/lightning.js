// RAYOS EN TIEMPO REAL — GOES-19 GLM (Geostationary Lightning Mapper), NOAA/NESDIS/STAR.
// Imagen "Flash Extent Density" del sector Sudamérica Sur, cada 5 minutos, con CORS habilitado:
//   https://cdn.star.nesdis.noaa.gov/GOES19/GLM/SECTOR/ssa/EXTENT3/
// Detección cerca de tu localidad: se ubica tu punto en la imagen con la proyección geoestacionaria
// del satélite (GOES-East, 75,2° O). Calibración: ajuste del borde de la Tierra en la imagen de 900×540
// (error medio 0,2 px) y verificación con Asunción, Ciudad del Este, Buenos Aires y Río de Janeiro.
// Cada píxel ≈ 9–10 km sobre Paraguay: la distancia es aproximada (±10 km). Los colores verde→rojo→magenta
// son rayos detectados por el satélite; el resto de la imagen es la foto en color natural de fondo.
import { $, esc, onPlace, setState } from "./xutil.js";
import { whenVisible, loadImage } from "./loader.js";

const BASE = "https://cdn.star.nesdis.noaa.gov/GOES19/GLM/SECTOR/ssa/EXTENT3/";
const CAL = { cx: 238.696, cy: -165.107, r: 674.488, W: 900, H: 540 };
const R = { place: null, frames: [], i: 0, timer: null, started: false, token: 0 };

function stamp(d) {
  const y = d.getUTCFullYear(), doy = Math.floor((Date.UTC(y, d.getUTCMonth(), d.getUTCDate()) - Date.UTC(y, 0, 0)) / 864e5), p = n => String(n).padStart(2, "0");
  return `${y}${String(doy).padStart(3, "0")}${p(d.getUTCHours())}${p(d.getUTCMinutes())}`;
}

// Proyección geoestacionaria GOES-R (PUG vol. 4, sección 7.1.2.8)
export function toPixel(lat, lon) {
  const req = 6378.137, rpol = 6356.7523, H = 42164.16, l0 = -75.2 * Math.PI / 180, e2 = 0.00669438;
  const p = lat * Math.PI / 180, l = lon * Math.PI / 180;
  const pc = Math.atan((rpol * rpol) / (req * req) * Math.tan(p));
  const rc = rpol / Math.sqrt(1 - e2 * Math.cos(pc) ** 2);
  const sx = H - rc * Math.cos(pc) * Math.cos(l - l0), sy = -rc * Math.cos(pc) * Math.sin(l - l0), sz = rc * Math.sin(pc);
  const x = Math.asin(-sy / Math.hypot(sx, sy, sz)), y = Math.atan(sz / sx), k = CAL.r / Math.asin(req / H);
  return [CAL.cx + x * k, CAL.cy - y * k];
}
const isFlash = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx >= 170 && mx - mn >= 110 && !(b > r && b > g); };

function analyze(img, place) {
  const c = document.createElement("canvas"); c.width = CAL.W; c.height = CAL.H;
  const ctx = c.getContext("2d", { willReadFrequently: true }); ctx.drawImage(img, 0, 0, CAL.W, CAL.H);
  const [px, py] = toPixel(place.lat, place.lon);
  const [, py2] = toPixel(place.lat - 1, place.lon), [px3] = toPixel(place.lat, place.lon + 1);
  const kmY = 111.2 / Math.abs(py2 - py), kmX = 111.2 * Math.cos(place.lat * Math.PI / 180) / Math.abs(px3 - px);
  const rad = 300, rx = Math.ceil(rad / kmX), ry = Math.ceil(rad / kmY);
  const x0 = Math.max(0, Math.floor(px - rx)), y0 = Math.max(0, Math.floor(py - ry));
  const d = ctx.getImageData(x0, y0, Math.min(CAL.W - x0, 2 * rx), Math.min(CAL.H - y0, 2 * ry));
  let best = Infinity, n50 = 0, bearing = null;
  for (let y = 0; y < d.height; y++) for (let x = 0; x < d.width; x++) {
    const o = (y * d.width + x) * 4;
    if (!isFlash(d.data[o], d.data[o + 1], d.data[o + 2])) continue;
    const dx = (x0 + x - px) * kmX, dy = (y0 + y - py) * kmY, km = Math.hypot(dx, dy);
    if (km < 50) n50++;
    if (km < best) { best = km; bearing = Math.atan2(dx, -dy) * 180 / Math.PI; }
  }
  return { km: isFinite(best) ? best : null, n50, bearing, px, py };
}
const dir = b => ["norte", "noreste", "este", "sureste", "sur", "suroeste", "oeste", "noroeste"][Math.round(((b + 360) % 360) / 45) % 8];

async function load() {
  const token = ++R.token, p = R.place; if (!p) return;
  setState("rxState", "loading", "Buscando imágenes GLM…");
  // Las imágenes salen cada 5 min con un desfase fijo (hoy :x1 y :x6). Se busca la más reciente probando
  // cada minuto entre 8 y 52 min atrás: NOAA las publica con ~20–25 min de demora (miniaturas de 450 px, sin CORS: solo para saber si existen).
  const now = Math.floor(Date.now() / 60e3) * 60e3, url = (d, sz) => `${BASE}${stamp(d)}_GOES19-GLM-ssa-EXTENT3-${sz}.jpg`;
  let latest = null;
  for (let k = 8; k < 53 && !latest; k += 5) {
    const tries = await Promise.all([0, 1, 2, 3, 4].map(j => { const d = new Date(now - (k + j) * 60e3); return loadImage(url(d, "450x270"), 12000, false).then(() => d).catch(() => null); }));
    latest = tries.find(Boolean) || null;
  }
  if (token !== R.token) return;
  // La miniatura a veces se publica antes que la imagen grande: usamos el cuadro anterior (5 min) para no pedir uno inexistente.
  if (latest) latest = new Date(latest - 300e3);
  const c = latest ? Array.from({ length: 7 }, (_, k) => { const d = new Date(latest - k * 300e3); return { d, url: url(d, "900x540") }; }) : [];
  const res = await Promise.all(c.map(x => loadImage(x.url, 20000, true).then(img => ({ ...x, img })).catch(() => null)));
  if (token !== R.token) return;
  R.frames = res.filter(Boolean).slice(0, 7).reverse();
  if (!R.frames.length) { setState("rxState", "error", "NOAA no respondió"); $("rxInfo").innerHTML = '<div class="al-empty">No se pudieron leer las imágenes de rayos. Probá más tarde.</div>'; return; }
  let a = [];
  try { a = R.frames.map(f => ({ t: f.d, ...analyze(f.img, p) })); }
  catch (e) { a = []; }
  render(a, p);
  draw(R.frames.length - 1);
  play();
}

function render(a, p) {
  const last = a[a.length - 1], first = a[0];
  const ago = Math.round((Date.now() - R.frames[R.frames.length - 1].d) / 60000);
  setState("rxState", "ok", `${R.frames.length} imágenes · última hace ${ago} min`);
  if (!last) { $("rxInfo").innerHTML = '<div class="al-empty">Imágenes cargadas, pero no se pudo analizar la distancia en este navegador.</div>'; return; }
  let cls = "ok", head, sub = "";
  if (last.km == null) { head = `Sin rayos a menos de 300 km de ${esc(p.name)}`; sub = "En la última imagen del satélite."; }
  else {
    const km = Math.round(last.km / 5) * 5;
    cls = last.km < 25 ? "l3" : last.km < 60 ? "l2" : last.km < 150 ? "l1" : "ok";
    head = last.km < 15 ? `⚡ Rayos sobre ${esc(p.name)} o muy cerca` : `⚡ Rayos a ~${km} km al ${dir(last.bearing)} de ${esc(p.name)}`;
    if (first && first.km != null && a.length >= 3) {
      const dk = last.km - first.km, mins = Math.round((a[a.length - 1].t - a[0].t) / 60000) || 1;
      if (dk < -15) sub = `Se acercan: ${Math.round(-dk)} km en ${mins} min.` + (last.km > 20 ? ` Si mantienen rumbo y velocidad, podrían llegar en ~${Math.max(5, Math.round(last.km / (-dk / mins) / 5) * 5)} min.` : "");
      else if (dk > 15) sub = `Se alejan: ${Math.round(dk)} km más lejos que hace ${mins} min.`;
      else sub = `Distancia estable en los últimos ${mins} min.`;
    }
    if (last.km < 60) sub += " Buscá refugio bajo techo: un rayo puede caer a más de 15 km de la tormenta.";
  }
  $("rxInfo").innerHTML = `<div class="rx-now ${cls}"><b>${head}</b><small>${sub}</small></div>`;
  if (last.km != null && last.km < 25) document.dispatchEvent(new CustomEvent("climapy:alerts", { detail: [{ key: "rx:" + p.name + Math.floor(Date.now() / 1800e3), title: "Rayos cerca", level: 2, body: `Rayos detectados por satélite a ~${Math.round(last.km)} km de ${p.name}.`, message: `${p.name}: el satélite detecta rayos a unos ${Math.round(last.km)} km. Entrá bajo techo ahora y alejate de árboles y estructuras metálicas.` }] }));
}

function draw(i) {
  const f = R.frames[i]; if (!f || !R.place) return;
  R.i = i;
  const cv = $("rxCanvas"), ctx = cv.getContext("2d");
  const [px, py] = toPixel(R.place.lat, R.place.lon);
  const zoom = $("rxZoom").checked, sw = zoom ? 220 : CAL.W, sh = zoom ? 160 : CAL.H;
  const sx = zoom ? Math.min(CAL.W - sw, Math.max(0, px - sw / 2)) : 0, sy = zoom ? Math.min(CAL.H - 20 - sh, Math.max(0, py - sh / 2)) : 0;
  cv.width = zoom ? 880 : CAL.W; cv.height = zoom ? 640 : CAL.H;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(f.img, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  const s = cv.width / sw, mx = (px - sx) * s, my = (py - sy) * s;
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(mx, my, 9, 0, 7); ctx.stroke();
  ctx.fillStyle = "#73d8ed"; ctx.beginPath(); ctx.arc(mx, my, 4, 0, 7); ctx.fill();
  ctx.font = "bold 22px system-ui"; ctx.fillStyle = "#fff"; ctx.strokeStyle = "#000"; ctx.lineWidth = 4;
  ctx.strokeText(R.place.name, mx + 14, my + 7); ctx.fillText(R.place.name, mx + 14, my + 7);
  $("rxTime").textContent = new Intl.DateTimeFormat("es-PY", { timeZone: "America/Asuncion", hour: "2-digit", minute: "2-digit", hour12: false }).format(f.d) + " h (PY)";
}
function play() { clearInterval(R.timer); if (R.frames.length > 1) R.timer = setInterval(() => { if (!document.hidden) draw((R.i + 1) % R.frames.length); }, 600); }

function init() {
  if (!$("rayos")) return;
  onPlace(p => { R.place = p; $("rxPlace").textContent = p.name; if (R.started) load(); });
  $("rxZoom").addEventListener("change", () => draw(R.i));
  whenVisible($("rayos"), () => { R.started = true; load(); });
  setInterval(() => { if (R.started && !document.hidden) load(); }, 5 * 60e3);
}
try { init(); } catch (e) { console.warn("CLIMA PY · rayos", e); }
