// CLIMA PY · canal de alertas en Telegram (corre cada hora en GitHub Actions, sin servidor propio).
// Telegram suena en el teléfono aunque la app esté cerrada: es la forma gratuita de avisar con tiempo.
// Publica en el canal: (1) boletines especiales NUEVOS de la DMH (oficiales) y (2) riesgos automáticos de
// nivel "Peligro" para las ciudades principales en las próximas 72 h (mismas reglas que la app: js/rules.js).
// Sin TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID (secretos del repositorio) no hace nada.
// Uso: node scripts/telegram.mjs <carpeta-de-datos>   ·   DRY_RUN=1 solo muestra los mensajes.
import fs from "node:fs";
import path from "node:path";
import { evaluate, HOURLY_VARS } from "../js/rules.js";

const DIR = process.argv[2] || "data";
const TOKEN = process.env.TELEGRAM_BOT_TOKEN, CHAT = process.env.TELEGRAM_CHAT_ID, DRY = !!process.env.DRY_RUN;
const SITE = "https://climaxpy.netlify.app/";
const CITIES = [
  ["Asunción", -25.2867, -57.647], ["Ciudad del Este", -25.5097, -54.6111], ["Encarnación", -27.3306, -55.8667],
  ["Concepción", -23.4064, -57.4344], ["Pedro Juan Caballero", -22.5472, -55.7333], ["Villarrica", -25.7495, -56.4352],
  ["Coronel Oviedo", -25.4475, -56.4402], ["Pilar", -26.8569, -58.3006], ["San Pedro del Ycuamandiyú", -24.0911, -57.0819],
  ["Salto del Guairá", -24.0563, -54.3069], ["Caaguazú", -25.4669, -56.0167], ["Filadelfia", -22.3542, -60.0322],
  ["Mariscal Estigarribia", -22.0333, -60.6167], ["Fuerte Olimpo", -21.0415, -57.8738], ["Ayolas", -27.3986, -56.9028], ["Caazapá", -26.1953, -56.3681]
];
const UA = { "User-Agent": "CLIMA-PY-alerts/1.0 (GitHub Actions)" };
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")); } catch { return d; } };

async function get(url) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(url.split("?")[0] + " → HTTP " + r.status);
  return r.json();
}
async function send(text) {
  if (DRY) { console.log("---\n" + text); return; }
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: CHAT, text, parse_mode: "HTML", disable_web_page_preview: true })
  });
  if (!r.ok) throw new Error("Telegram → HTTP " + r.status + " " + (await r.text()).slice(0, 200));
}
const esc = s => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));

async function main() {
  if (!DRY && (!TOKEN || !CHAT)) { console.log("Telegram no configurado (faltan secretos): no se envía nada."); return; }
  fs.mkdirSync(DIR, { recursive: true });
  const sent = rd("telegram-sent.json", {}), now = Date.now();
  const out = [];

  // 1) Oficial: boletines especiales nuevos de la DMH
  try {
    const pub = await get("https://www.meteorologia.gov.py/wp-json/wp/v2/publish?per_page=10&_fields=id,date,title,link,acf");
    for (const p of pub) {
      const t = (p.title && p.title.rendered || "").replace(/&#8211;/g, "–").replace(/&[a-z#0-9]+;/g, " ");
      const date = Date.parse(p.date + "-03:00");
      if (!/especial|alerta|aviso/i.test(t) || /caacup/i.test(t) || now - date > 24 * 3600e3) continue;
      const key = "dmh:" + p.id;
      if (sent[key]) continue;
      out.push({ key, text: `🔴 <b>AVISO OFICIAL · Dirección de Meteorología (DMH)</b>\n${esc(t)}\n\nDocumento: ${esc((p.acf && p.acf.file) || p.link)}` });
    }
  } catch (e) { console.log("DMH no respondió:", e.message); }

  // 2) Riesgos automáticos de nivel Peligro (una consulta para todas las ciudades)
  try {
    const d = await get("https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
      latitude: CITIES.map(c => c[1]).join(","), longitude: CITIES.map(c => c[2]).join(","),
      hourly: HOURLY_VARS, forecast_days: "4", timezone: "auto", timeformat: "unixtime"
    }));
    const list = Array.isArray(d) ? d : [d];
    const byType = {};
    list.forEach((loc, i) => {
      for (const a of evaluate(loc, now / 1000, CITIES[i][0]).filter(a => a.level >= 2)) {
        const day = new Date(a.from).toISOString().slice(0, 10), key = `auto:${CITIES[i][0]}:${a.id}:${day}`;
        if (sent[key]) continue;
        (byType[a.id + day] = byType[a.id + day] || { a, items: [] }).items.push({ key, msg: a.message });
      }
    });
    for (const { a, items } of Object.values(byType)) {
      out.push({ keys: items.map(x => x.key), text: `⚠️ <b>${esc(a.title)}</b> · alerta anticipada\n\n${items.map(x => "• " + esc(x.msg)).join("\n")}\n\n<i>Estimación automática de CLIMA PY con modelos meteorológicos, no es un aviso oficial. Seguí a la DMH.</i>\n${SITE}#alertas` });
    }
  } catch (e) { console.log("Open-Meteo no respondió:", e.message); }

  let n = 0;
  for (const m of out.slice(0, 8)) {
    try { await send(m.text); (m.keys || [m.key]).forEach(k => (sent[k] = now)); n++; }
    catch (e) { console.log(e.message); }
  }
  for (const k of Object.keys(sent)) if (now - sent[k] > 10 * 864e5) delete sent[k];
  if (!DRY) fs.writeFileSync(path.join(DIR, "telegram-sent.json"), JSON.stringify(sent));
  console.log(`Telegram: ${n} mensaje(s) enviados, ${out.length} pendientes.`);
}
main().catch(e => { console.error(e); process.exit(1); });
