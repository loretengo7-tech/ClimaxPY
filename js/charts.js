// Gráficos SVG livianos (sin bibliotecas). Solo dibujan datos reales: los huecos (null) quedan como huecos.
import { hourLabel, dayLabel, num } from "./weather.js";

function smoothPath(pts) {
  // Curva Catmull-Rom → Bézier; corta el trazo en valores faltantes.
  let d = "", seg = [];
  const flush = () => {
    if (!seg.length) return;
    d += `M${seg[0][0]},${seg[0][1]}`;
    for (let i = 0; i < seg.length - 1; i++) {
      const p0 = seg[i - 1] || seg[i], p1 = seg[i], p2 = seg[i + 1], p3 = seg[i + 2] || p2;
      const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
      const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
      d += `C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    seg = [];
  };
  pts.forEach(p => (p ? seg.push(p) : flush()));
  flush();
  return d;
}

/** Temperatura (línea) + probabilidad de lluvia (barras) por hora. */
export function hourlyChart({ times, temps, probs, step = 58, tz }) {
  const n = times.length, W = n * step, H = 150, top = 30, bottom = 108;
  const valid = temps.filter(num);
  const min = Math.min(...valid) - 1, max = Math.max(...valid) + 1;
  const y = v => bottom - ((v - min) / (max - min || 1)) * (bottom - top - 18);
  const pts = temps.map((v, i) => (num(v) ? [i * step + step / 2, y(v)] : null));
  const line = smoothPath(pts);
  const first = pts.find(Boolean), last = [...pts].reverse().find(Boolean);
  const area = first ? `${line}L${last[0]},${bottom}L${first[0]},${bottom}Z` : "";
  const bars = probs.map((p, i) => {
    if (!num(p) || p <= 0) return "";
    const h = (p / 100) * 34;
    return `<rect x="${i * step + step / 2 - 9}" y="${H - h - 4}" width="18" height="${h}" rx="4" fill="url(#gBar)" opacity="${0.35 + p / 160}"/>`;
  }).join("");
  const labels = temps.map((v, i) => (num(v) ? `<text x="${i * step + step / 2}" y="${y(v) - 11}" class="c-temp">${Math.round(v)}°</text>` : "")).join("");
  const dots = pts.map((p, i) => (p ? `<circle cx="${p[0]}" cy="${p[1]}" r="${i === 0 ? 5 : 3}" class="${i === 0 ? "c-now" : "c-dot"}"/>` : "")).join("");
  return `<svg class="hchart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Gráfico de temperatura y probabilidad de lluvia por hora">
    <defs>
      <linearGradient id="gArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#73d8ed" stop-opacity=".38"/><stop offset="1" stop-color="#73d8ed" stop-opacity="0"/></linearGradient>
      <linearGradient id="gLine" x1="0" x2="1"><stop offset="0" stop-color="#8ae4e9"/><stop offset="1" stop-color="#a48bff"/></linearGradient>
      <linearGradient id="gBar" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#79aaff"/><stop offset="1" stop-color="#3d6fd0"/></linearGradient>
    </defs>
    <path d="${area}" fill="url(#gArea)" class="c-area"/>
    <path d="${line}" fill="none" stroke="url(#gLine)" stroke-width="3" stroke-linecap="round" class="c-line" pathLength="1"/>
    ${bars}${dots}${labels}
  </svg>`;
}

/** Comparación de modelos: una línea por modelo que respondió. */
export function modelsChart(series, tz) {
  // series: [{name,color,times:[s],temps:[]}]
  const W = 720, H = 230, L = 34, R = 10, T = 14, B = 30;
  const all = series.flatMap(s => s.temps.filter(num));
  if (!all.length) return "";
  const t0 = Math.min(...series.map(s => s.times[0])), t1 = Math.max(...series.map(s => s.times[s.times.length - 1]));
  const min = Math.floor(Math.min(...all) - 1), max = Math.ceil(Math.max(...all) + 1);
  const x = t => L + ((t - t0) / (t1 - t0 || 1)) * (W - L - R);
  const y = v => T + (1 - (v - min) / (max - min || 1)) * (H - T - B);
  let grid = "";
  const stepV = Math.max(2, Math.round((max - min) / 4));
  for (let v = Math.ceil(min / stepV) * stepV; v <= max; v += stepV) grid += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="g-line"/><text x="${L - 6}" y="${y(v) + 4}" class="g-lab" text-anchor="end">${v}°</text>`;
  const span = (t1 - t0) / 3600, every = span > 48 ? 12 : 6;
  for (let t = t0; t <= t1; t += 3600) {
    const hh = hourLabel(t, tz);
    if (parseInt(hh, 10) % every !== 0 || hh.slice(-2) !== "00") continue;
    const lab = parseInt(hh, 10) === 0 ? dayLabel(t, tz) : hh;
    grid += `<text x="${x(t)}" y="${H - 8}" class="g-lab${parseInt(hh, 10) === 0 ? " g-day" : ""}" text-anchor="middle">${lab}</text>`;
    if (parseInt(hh, 10) === 0) grid += `<line x1="${x(t)}" x2="${x(t)}" y1="${T}" y2="${H - B}" class="g-line"/>`;
  }
  const now = Date.now() / 1000;
  const nowLine = now > t0 && now < t1 ? `<line x1="${x(now)}" x2="${x(now)}" y1="${T}" y2="${H - B}" class="g-now"/><text x="${x(now) + 4}" y="${T + 10}" class="g-lab">ahora</text>` : "";
  // Consenso: promedio de los modelos disponibles por hora + franja mín–máx (derivado de datos reales).
  let band = "";
  if (series.length >= 2) {
    const map = new Map();
    series.forEach(s => s.times.forEach((t, i) => { if (num(s.temps[i])) { if (!map.has(t)) map.set(t, []); map.get(t).push(s.temps[i]); } }));
    const ts = [...map.keys()].filter(t => map.get(t).length >= 2).sort((a, b) => a - b);
    if (ts.length > 2) {
      const hiP = ts.map(t => [x(t), y(Math.max(...map.get(t)))]), loP = ts.map(t => [x(t), y(Math.min(...map.get(t)))]).reverse();
      band = `<path d="M${hiP.map(p => p.join(",")).join("L")}L${loP.map(p => p.join(",")).join("L")}Z" class="g-band"/>`;
      const mean = ts.map(t => { const v = map.get(t); return [x(t), y(v.reduce((a, b) => a + b, 0) / v.length)]; });
      band += `<path d="${smoothPath(mean)}" class="g-mean" fill="none"/>`;
    }
  }
  const lines = series.map(s => `<path d="${smoothPath(s.times.map((t, i) => (num(s.temps[i]) ? [x(t), y(s.temps[i])] : null)))}" fill="none" stroke="${s.color}" stroke-width="2.6" stroke-linecap="round" class="c-line" pathLength="1"/>`).join("");
  return `<svg class="mchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Temperatura prevista por cada modelo">${grid}${band}${nowLine}${lines}</svg>`;
}
