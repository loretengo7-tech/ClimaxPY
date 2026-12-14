// IMAGEN DEL DÍA PARA COMPARTIR — se dibuja en el propio teléfono (canvas) con el pronóstico real de Open-Meteo
// para la localidad elegida y, si hay, el aviso oficial o automático más importante. Sin servidores.
const $ = id => document.getElementById(id);
const SH = { place: null, alert: null, url: null };
const WMO = c => c >= 95 ? ["⛈️", "Tormentas"] : c >= 80 ? ["🌦️", "Chaparrones"] : c >= 61 ? ["🌧️", "Lluvia"] : c >= 51 ? ["🌦️", "Llovizna"] : c >= 45 ? ["🌫️", "Niebla"] : c >= 3 ? ["☁️", "Nublado"] : c >= 1 ? ["⛅", "Parcialmente nublado"] : ["☀️", "Despejado"];
const DAY = d => new Date(d + "T12:00:00").toLocaleDateString("es-PY", { weekday: "short", day: "numeric" });

async function forecast(p) {
  const u = "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({ latitude: p.lat, longitude: p.lon, timezone: "America/Asuncion", forecast_days: "4",
    current: "temperature_2m,weather_code", daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_gusts_10m_max" });
  const r = await fetch(u); if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

function wrap(ctx, text, x, y, maxW, lh, maxLines = 3) {
  const words = String(text).split(" "); let line = "", n = 0;
  for (const w of words) {
    if (ctx.measureText(line + w).width > maxW && line) { ctx.fillText(line.trim(), x, y); y += lh; line = ""; if (++n >= maxLines - 1) { line = words.slice(words.indexOf(w)).join(" "); break; } }
    line += w + " ";
  }
  let t = line.trim(); while (ctx.measureText(t).width > maxW && t.length > 3) t = t.slice(0, -2); if (t !== line.trim()) t += "…";
  ctx.fillText(t, x, y); return y + lh;
}

async function draw() {
  const p = SH.place; if (!p) throw new Error("Elegí una localidad arriba");
  const d = await forecast(p), c = $("shCanvas"), ctx = c.getContext("2d"), W = 1080, H = 1350;
  c.width = W; c.height = H;
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#0b2545"); g.addColorStop(1, "#13315c");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#fff"; ctx.textBaseline = "top";
  ctx.font = "700 44px system-ui, sans-serif"; ctx.fillText("CLIMA PY", 70, 60);
  ctx.font = "400 34px system-ui, sans-serif"; ctx.fillStyle = "#b8c7e0";
  ctx.fillText(new Date().toLocaleDateString("es-PY", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Asuncion" }), 70, 118);
  ctx.fillStyle = "#fff"; ctx.font = "800 72px system-ui, sans-serif"; wrap(ctx, p.name, 70, 190, 940, 80, 1);
  const [ic, txt] = WMO(d.daily.weather_code[0]);
  ctx.font = "160px system-ui, sans-serif"; ctx.fillText(ic, 70, 290);
  ctx.font = "800 180px system-ui, sans-serif"; ctx.fillText(Math.round(d.current.temperature_2m) + "°", 330, 280);
  ctx.font = "500 44px system-ui, sans-serif"; ctx.fillText(txt, 70, 490);
  ctx.fillStyle = "#b8c7e0"; ctx.font = "400 40px system-ui, sans-serif";
  ctx.fillText(`Máx ${Math.round(d.daily.temperature_2m_max[0])}° · Mín ${Math.round(d.daily.temperature_2m_min[0])}° · Lluvia ${d.daily.precipitation_probability_max[0] ?? "–"}%`, 70, 555);
  for (let i = 1; i < 4; i++) {
    const x = 70 + (i - 1) * 320, y = 650;
    ctx.fillStyle = "rgba(255,255,255,.08)"; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, 300, 250, 28) : ctx.rect(x, y, 300, 250); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = "600 36px system-ui, sans-serif"; ctx.fillText(DAY(d.daily.time[i]), x + 28, y + 24);
    ctx.font = "80px system-ui, sans-serif"; ctx.fillText(WMO(d.daily.weather_code[i])[0], x + 28, y + 78);
    ctx.font = "700 40px system-ui, sans-serif"; ctx.fillText(`${Math.round(d.daily.temperature_2m_max[i])}° / ${Math.round(d.daily.temperature_2m_min[i])}°`, x + 28, y + 180);
  }
  let y = 950;
  if (SH.alert) {
    ctx.fillStyle = SH.alert.official ? "#c0392b" : "#e67e22"; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(70, y, 940, 230, 28) : ctx.rect(70, y, 940, 230); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = "700 38px system-ui, sans-serif"; ctx.fillText(SH.alert.official ? "⚠️ AVISO OFICIAL DMH" : "⚠️ Aviso automático (estimación, no oficial)", 100, y + 26);
    ctx.font = "400 34px system-ui, sans-serif"; wrap(ctx, SH.alert.text, 100, y + 82, 880, 44, 3);
  } else {
    ctx.fillStyle = "#b8c7e0"; ctx.font = "400 36px system-ui, sans-serif"; ctx.fillText("Sin avisos importantes para hoy en esta zona.", 70, y + 40);
  }
  ctx.fillStyle = "#b8c7e0"; ctx.font = "400 30px system-ui, sans-serif";
  ctx.fillText("Pronóstico: Open-Meteo (modelos globales). Avisos oficiales: DMH.", 70, 1220);
  ctx.fillStyle = "#fff"; ctx.font = "700 36px system-ui, sans-serif"; ctx.fillText("climaxpy.pages.dev", 70, 1268);
  const blob = await new Promise(r => c.toBlob(r, "image/png"));
  if (SH.url) URL.revokeObjectURL(SH.url);
  SH.url = URL.createObjectURL(blob);
  return blob;
}

async function make(shareIt) {
  const st = $("shState"); st.textContent = "Preparando imagen…";
  try {
    const blob = await draw();
    $("shCanvas").hidden = false;
    const file = new File([blob], "clima-py-hoy.png", { type: "image/png" });
    if (shareIt && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "CLIMA PY", text: "El clima de hoy · climaxpy.pages.dev" }).catch(() => {});
      st.textContent = "Listo.";
    } else {
      const a = document.createElement("a"); a.href = SH.url; a.download = "clima-py-hoy.png"; document.body.appendChild(a); a.click(); a.remove();
      st.textContent = shareIt ? "Tu navegador no permite compartir imágenes directo: la descargamos para que la subas a WhatsApp o Facebook." : "Imagen descargada.";
    }
  } catch (e) { st.textContent = "No se pudo crear la imagen (" + e.message + ")."; }
}

function init() {
  if (!$("compartir")) return;
  try { SH.place = JSON.parse(localStorage.getItem("climapy:place") || "null"); } catch (_) {}
  document.addEventListener("climapy:place", e => { SH.place = e.detail; });
  document.addEventListener("climapy:alerts", e => {
    for (const a of e.detail) {
      const official = String(a.key).startsWith("off:");
      if (!SH.alert || (official && !SH.alert.official) || (official === SH.alert.official && a.level > SH.alert.level)) SH.alert = { official, level: a.level, text: official ? a.body : a.message };
    }
  });
  $("shShare").addEventListener("click", () => make(true));
  $("shDown").addEventListener("click", () => make(false));
}
try { init(); } catch (e) { console.warn("CLIMA PY · compartir", e); }
