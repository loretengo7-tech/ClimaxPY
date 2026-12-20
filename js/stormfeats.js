// CLIMA PY · variables de tormenta de un día (00–24 h de Paraguay) a partir de 24 horas de pronóstico.
// Compartido por el entrenamiento (scripts/ia-train.mjs), el registro diario (scripts/historial.mjs) y la app (js/ia.js),
// para que los tres calculen exactamente lo mismo.
const num = v => typeof v === "number" && isFinite(v);
const DAY = 86400e3;
// Viento en 850 y 500 hPa para la cizalladura; otros modelos del tiempo cuyo pronóstico se compara con el principal.
export const SHEAR = ["wind_speed_850hPa", "wind_direction_850hPa", "wind_speed_500hPa", "wind_direction_500hPa"];
// GFS e ICON se probaron (dic. 2026): ICON casi sin datos en el archivo y GFS empeoró la prueba en ambos plazos; quedan apagados.
export const MODELS = [];
export const MODEL_NAME = { gfs_seamless: "GFS (EE. UU.)", icon_seamless: "ICON (Alemania)" };
// Todas las variables que usa un modelo de tormentas: las del modelo principal + las de otros modelos ("cape@gfs_seamless").
export const allVars = S => (S.vars || []).concat(S.mvars || []);
// Suma a cada mapa hora → {variable: valor} las variables de otros modelos (S.mvars, p. ej. "cape@gfs_seamless").
// url: pedido de Open-Meteo sin &hourly ni &models (puede ser de varios lugares: entonces byTs trae un mapa por lugar).
export async function addModelVars(getJSON, url, S, byTs) {
  const byM = {}; for (const mv of S.mvars || []) { const [v, m] = mv.split("@"); (byM[m] = byM[m] || []).push(v); }
  for (const [m, vs] of Object.entries(byM)) {
    try {
      const r = await getJSON(`${url}&models=${m}&hourly=${vs.join(",")}`), arr = Array.isArray(r) ? r : [r];
      arr.forEach((loc, i) => { const h = loc.hourly, M = byTs[i]; if (!h || !M) return; h.time.forEach((s, k) => { const o = M.get(Date.parse(s + ":00Z")); if (o) for (const v of vs) o[v + "@" + m] = h[v] ? h[v][k] : null; }); });
    } catch (_) { /* sin ese modelo: sus pistas quedan vacías y ese día no se calcula */ }
  }
}
// Si el modelo de ese plazo no usa otros modelos (noModels), sus pistas faltantes se rellenan con 0 para poder calcular igual.
export function fillModels(hs, S, m) { if (!m || !m.noModels) return hs; return hs.map(h => { if (!h) return h; const o = { ...h }; for (const v of S.mvars || []) if (typeof o[v] !== "number") o[v] = 0; return o; }); }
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
  // Pistas nuevas (v4), solo si el modelo se entrenó con ellas, siempre en este orden.
  if (vars && SHEAR.every(k => vars.includes(k))) { // cizalladura 850→500 hPa: diferencia vectorial del viento (km/h)
    let mx = -1;
    for (const h of hs) { if (!h || !SHEAR.every(k => num(h[k]))) continue;
      const uv = (sp, dir) => [-sp * Math.sin(dir * Math.PI / 180), -sp * Math.cos(dir * Math.PI / 180)];
      const a = uv(h.wind_speed_850hPa, h.wind_direction_850hPa), b = uv(h.wind_speed_500hPa, h.wind_direction_500hPa);
      mx = Math.max(mx, Math.hypot(b[0] - a[0], b[1] - a[1])); }
    if (mx < 0) return null; out.x.push(mx / 100);
  }
  if (vars && vars.includes("relative_humidity_700hPa")) { const r = v("relative_humidity_700hPa"); if (r.length < 18) return null; out.x.push(r.reduce((a, b) => a + b, 0) / r.length / 100); }
  for (const m of MODELS) if (vars && vars.includes("cape@" + m) && vars.includes("precipitation@" + m)) {
    const c = v("cape@" + m), q = v("precipitation@" + m); if (c.length < 18 || q.length < 18) return null;
    out.x.push(Math.log1p(Math.max(...c)) / 8, Math.log1p(q.reduce((a, b) => a + b, 0)) / 3);
  }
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
  if (vars && SHEAR.every(k => vars.includes(k))) F.push({ k: "shear", n: "Cizalladura del viento en altura", u: "km/h", inv: x => x * 100 });
  if (vars && vars.includes("relative_humidity_700hPa")) F.push({ k: "rh700", n: "Humedad en altura (700 hPa)", u: "%", inv: x => x * 100 });
  for (const m of MODELS) if (vars && vars.includes("cape@" + m) && vars.includes("precipitation@" + m)) F.push(
    { k: "cape_" + m, n: "Energía para tormentas según " + MODEL_NAME[m], u: "J/kg", inv: x => Math.expm1(x * 8) },
    { k: "pr_" + m, n: "Lluvia del día según " + MODEL_NAME[m], u: "mm", inv: x => Math.expm1(x * 3) });
  return F;
}
