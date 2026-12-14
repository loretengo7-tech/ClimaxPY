// Rayos observados por el satélite GOES-19 (GLM, NOAA) alrededor de puntos dados, para VERIFICAR alertas.
// Misma calibración geométrica que la app (js/lightning.js). Imágenes de 5 min con ~20–25 min de demora.
import jpeg from "jpeg-js";
const BASE = "https://cdn.star.nesdis.noaa.gov/GOES19/GLM/SECTOR/ssa/EXTENT3/";
const CAL = { cx: 238.696, cy: -165.107, r: 674.488, W: 900, H: 540 };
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
function stamp(d) {
  const y = d.getUTCFullYear(), doy = Math.floor((Date.UTC(y, d.getUTCMonth(), d.getUTCDate()) - Date.UTC(y, 0, 0)) / 864e5), p = n => String(n).padStart(2, "0");
  return `${y}${String(doy).padStart(3, "0")}${p(d.getUTCHours())}${p(d.getUTCMinutes())}`;
}

/** points: [{id, lat, lon}] → { [id]: { [horaISO13]: 1 } } con rayos a ≤ radiusKm en esa hora. */
export async function lightningNear(points, { now = Date.now(), fromMin = 90, toMin = 20, radiusKm = 20 } = {}) {
  const res = {}; let frames = 0;
  const pts = points.map(p => {
    const [x, y] = toPixel(p.lat, p.lon), [x2, y2] = toPixel(p.lat + radiusKm / 111, p.lon);
    return { ...p, x, y, rp: Math.max(1.5, Math.hypot(x2 - x, y2 - y)) };
  });
  // Cuadros a los minutos terminados en 1 y 6
  const times = [];
  for (let m = fromMin; m >= toMin; m--) { const d = new Date(now - m * 60e3); if (d.getUTCMinutes() % 5 === 1) times.push(new Date(Math.floor(d / 60e3) * 60e3)); }
  for (const d of times) {
    let img;
    try {
      const r = await fetch(`${BASE}${stamp(d)}_GOES19-GLM-ssa-EXTENT3-900x540.jpg`, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) continue;
      img = jpeg.decode(Buffer.from(await r.arrayBuffer()), { useTArray: true });
    } catch { continue; }
    if (img.width !== CAL.W) continue;
    frames++;
    const hk = d.toISOString().slice(0, 13);
    for (const p of pts) {
      const R = Math.ceil(p.rp);
      search: for (let yy = Math.floor(p.y) - R; yy <= p.y + R; yy++) for (let xx = Math.floor(p.x) - R; xx <= p.x + R; xx++) {
        if (xx < 0 || yy < 0 || xx >= img.width || yy >= img.height || Math.hypot(xx - p.x, yy - p.y) > p.rp) continue;
        const i = (yy * img.width + xx) * 4;
        if (isFlash(img.data[i], img.data[i + 1], img.data[i + 2])) { (res[p.id] ||= {})[hk] = 1; break search; }
      }
    }
  }
  return { hits: res, frames };
}
