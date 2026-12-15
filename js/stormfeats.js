// CLIMA PY · variables de tormenta de un día (00–24 h de Paraguay) a partir de 24 horas de pronóstico.
// Compartido por el entrenamiento (scripts/ia-train.mjs), el registro diario (scripts/historial.mjs) y la app (js/ia.js),
// para que los tres calculen exactamente lo mismo.
const num = v => typeof v === "number" && isFinite(v);
const DAY = 86400e3;
export function dayFeats(hs, lat, dayStart, vars) {
  if (hs.filter(Boolean).length < 20) return null;
  const v = k => hs.filter(h => h && num(h[k])).map(h => h[k]);
  const cape = v("cape"), pr = v("precipitation"); if (cape.length < 20 || pr.length < 20) return null;
  const capeMax = Math.max(...cape), prSum = pr.reduce((a, b) => a + b, 0), prMax = Math.max(...pr);
  const li = v("lifted_index"), g = v("wind_gusts_10m"), rh = v("relative_humidity_2m");
  const d = ((dayStart - Date.UTC(new Date(dayStart).getUTCFullYear(), 0, 1)) / DAY) / 365.25 * 2 * Math.PI;
  const out = {
    x: [Math.log1p(capeMax) / 8, Math.log1p(prSum) / 3, Math.log1p(prMax) / 3, Math.log1p(capeMax * prSum) / 10,
        li.length > 18 ? Math.min(...li) / 10 : 0, g.length > 18 ? Math.max(...g) / 60 : 0, rh.length > 18 ? rh.reduce((a, b) => a + b, 0) / rh.length / 100 : 0,
        Math.sin(d), Math.cos(d), (lat + 23.5) / 4],
    proxy: Math.log1p(capeMax * prSum), capeMax, prSum
  };
  // Variables extra (solo si el modelo se entrenó con ellas): inhibición convectiva (CIN) y agua precipitable.
  if (vars && vars.includes("convective_inhibition")) { const c = v("convective_inhibition"); if (c.length < 18) return null; out.x.push(Math.log1p(Math.min(...c.map(Math.abs))) / 6); }
  if (vars && vars.includes("total_column_integrated_water_vapour")) { const w = v("total_column_integrated_water_vapour"); if (w.length < 18) return null; out.x.push(Math.max(...w) / 60); }
  return out;
}
export function plog(w, x) { return 1 / (1 + Math.exp(-(w[0] + x.reduce((s, v, j) => s + v * w[j + 1], 0)))); }

// Árboles de decisión potenciados (gradient boosting): cada árbol {f, t, l, r} con hojas numéricas o subárboles.
function tree(n, x) { while (typeof n === "object") n = x[n.f] <= n.t ? n.l : n.r; return n; }
export function predict(m, x) {
  if (m.type === "gbm") { let z = m.f0; for (const tr of m.trees) z += m.lr * tree(tr, x); return 1 / (1 + Math.exp(-z)); }
  return plog(m.w, x);
}

// Nombre y unidad de cada variable del vector x (mismo orden que dayFeats), con la inversa para mostrar valores reales.
export function featInfo(vars) {
  const F = [
    { k: "cape", n: "Energía para tormentas (CAPE máx.)", u: "J/kg", inv: x => Math.expm1(x * 8) },
    { k: "pr", n: "Lluvia pronosticada del día", u: "mm", inv: x => Math.expm1(x * 3) },
    { k: "prmax", n: "Lluvia máxima en una hora", u: "mm", inv: x => Math.expm1(x * 3) },
    { k: "capepr", n: "Energía × lluvia (combinado)", u: "", inv: x => Math.expm1(x * 10) },
    { k: "li", n: "Índice de levantamiento (mín.)", u: "", inv: x => x * 10 },
    { k: "gust", n: "Ráfaga máxima", u: "km/h", inv: x => x * 60 },
    { k: "rh", n: "Humedad media", u: "%", inv: x => x * 100 },
    { k: "sin", n: "Época del año", u: "", inv: x => x },
    { k: "cos", n: "Época del año", u: "", inv: x => x },
    { k: "lat", n: "Ubicación (norte/sur)", u: "", inv: x => x }
  ];
  if (vars && vars.includes("convective_inhibition")) F.push({ k: "cin", n: "Inhibición convectiva (CIN)", u: "J/kg", inv: x => Math.expm1(x * 6) });
  if (vars && vars.includes("total_column_integrated_water_vapour")) F.push({ k: "pw", n: "Agua precipitable", u: "mm", inv: x => x * 60 });
  return F;
}
