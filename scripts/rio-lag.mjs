// Río PY · "Lo que viene río arriba": cuánto tarda en llegar a Asunción una subida medida río arriba.
// Fuente: alturas diarias oficiales de la DMH/DINAC (vermas_convencional.php, 15 días por página).
// Método: para cada estación de arriba se compara su subida en 14 días con la subida de Asunción L días después
// (L = 0…60) y se queda con la demora de mayor correlación. También cuenta cuántas subidas fuertes (≥ 30 cm en 14 días)
// fueron seguidas por una subida en Asunción. No es un pronóstico oficial.
// Uso: node scripts/rio-lag.mjs [cache.json] [páginas=245 (~10 años)]  → escribe data/rio-lag.json
import fs from "fs";
const CACHE = process.argv[2] || "rio-hist.json", PAGES = +process.argv[3] || 245, W = 14, RISE = 0.3, TGT = "2000086218";
const ST = { "2000082003": "Cáceres (Brasil)", "2000082001": "Puerto Ladário (Brasil)", "2000082002": "Puerto Murtinho (Brasil)", "2000086033": "Bahía Negra", "2000086010": "Fuerte Olimpo", "2000086088": "Vallemi", "2000086134": "Concepción", "2000086183": "Rosario", [TGT]: "Asunción" };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function page(code, p) {
  for (let i = 0; i < 5; i++) {
    try {
      const r = await fetch(`https://www.meteorologia.gov.py/nivel-rio/vermas_convencional.php?code=${code}&page=${p}`, { signal: AbortSignal.timeout(30000) });
      if (r.status >= 500) throw new Error("HTTP " + r.status);
      const m = /php_vars\s*=\s*(\{.*?\});/s.exec(await r.text()); return m ? JSON.parse(m[1]) : null;
    } catch (e) { await sleep(5000 * (i + 1)); }
  }
  return null;
}
const H = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE)) : {};
for (const code of Object.keys(ST)) {
  const S = H[code] ||= {}, have = Object.keys(S).length; let empty = 0;
  for (let p = 1; p <= (have > 500 ? 8 : PAGES) && empty < 3; p++) { // con caché solo se actualizan los últimos ~4 meses
    const j = await page(code, p); let got = 0;
    if (j) j.categories.forEach((c, i) => { const v = parseFloat(j.data[i]); if (isFinite(v)) { const [d, m, y] = c.split("-"); S[`${y}-${m}-${d}`] = v; got++; } });
    empty = got ? 0 : empty + 1; await sleep(1200);
  }
  console.log(ST[code], Object.keys(S).length, "días"); fs.writeFileSync(CACHE, JSON.stringify(H));
}
const DAY = 864e5, ser = c => new Map(Object.entries(H[c] || {}).map(([k, v]) => [Math.round(Date.parse(k) / DAY), v]));
const d = (m, t) => m.has(t) && m.has(t - W) ? m.get(t) - m.get(t - W) : null, tgt = ser(TGT), out = [];
for (const [code, name] of Object.entries(ST)) {
  if (code === TGT) continue; const u = ser(code); let best = null;
  for (let L = 0; L <= 60; L++) {
    const xs = [], ys = []; for (const t of u.keys()) { const a = d(u, t), b = d(tgt, t + L); if (a !== null && b !== null) { xs.push(a); ys.push(b); } }
    if (xs.length < 365) continue;
    const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n; let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
    const r = sxy / Math.sqrt(sxx * syy); if (!best || r > best.r) best = { L, r, slope: sxy / sxx, n };
  }
  if (!best) continue;
  let rises = 0, followed = 0; for (const t of u.keys()) { const a = d(u, t), b = d(tgt, t + best.L); if (a !== null && b !== null && a >= RISE) { rises++; if (b > 0) followed++; } }
  const days = [...u.keys()].sort((a, b) => a - b), from = new Date(days[0] * DAY).toISOString().slice(0, 10);
  const e = { code, name, lagDays: best.L, r: +best.r.toFixed(2), cmPerM: Math.round(best.slope * 100), rises, followedPct: rises ? Math.round(followed / rises * 100) : null, from, days: best.n };
  e.use = e.r >= 0.5 && e.followedPct >= 85 && rises >= 50; out.push(e); console.log(JSON.stringify(e));
}
fs.mkdirSync("data", { recursive: true });
fs.writeFileSync("data/rio-lag.json", JSON.stringify({ updated: new Date().toISOString(), target: "Asunción", windowDays: W, riseM: RISE, source: "DMH/DINAC · alturas diarias oficiales", stations: out }, null, 1));
