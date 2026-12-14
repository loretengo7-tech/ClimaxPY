// CLIMA PY · variables de tormenta de un día (00–24 h de Paraguay) a partir de 24 horas de pronóstico.
// Compartido por el entrenamiento (scripts/ia-train.mjs), el registro diario (scripts/historial.mjs) y la app (js/ia.js),
// para que los tres calculen exactamente lo mismo.
const num = v => typeof v === "number" && isFinite(v);
const DAY = 86400e3;
export function dayFeats(hs, lat, dayStart) {
  if (hs.filter(Boolean).length < 20) return null;
  const v = k => hs.filter(h => h && num(h[k])).map(h => h[k]);
  const cape = v("cape"), pr = v("precipitation"); if (cape.length < 20 || pr.length < 20) return null;
  const capeMax = Math.max(...cape), prSum = pr.reduce((a, b) => a + b, 0), prMax = Math.max(...pr);
  const li = v("lifted_index"), g = v("wind_gusts_10m"), rh = v("relative_humidity_2m");
  const d = ((dayStart - Date.UTC(new Date(dayStart).getUTCFullYear(), 0, 1)) / DAY) / 365.25 * 2 * Math.PI;
  return {
    x: [Math.log1p(capeMax) / 8, Math.log1p(prSum) / 3, Math.log1p(prMax) / 3, Math.log1p(capeMax * prSum) / 10,
        li.length > 18 ? Math.min(...li) / 10 : 0, g.length > 18 ? Math.max(...g) / 60 : 0, rh.length > 18 ? rh.reduce((a, b) => a + b, 0) / rh.length / 100 : 0,
        Math.sin(d), Math.cos(d), (lat + 23.5) / 4],
    proxy: Math.log1p(capeMax * prSum), capeMax, prSum
  };
}
export function plog(w, x) { return 1 / (1 + Math.exp(-(w[0] + x.reduce((s, v, j) => s + v * w[j + 1], 0)))); }
