// Prueba diaria de la página PUBLICADA (no de una copia local). Si algo falla, el workflow abre un aviso (issue) en GitHub.
import { chromium } from "playwright";
const URL = process.env.SITE || "https://climaxpy.pages.dev";
const fails = [], ok = [];
const check = (name, cond, extra = "") => (cond ? ok : fails).push(name + (extra ? " — " + extra : ""));
const b = await chromium.launch();
const p = await b.newPage();
const errors = []; p.on("pageerror", e => errors.push(e.message));
const r = await p.goto(URL, { waitUntil: "domcontentloaded", timeout: 60000 });
check("La página responde 200", r && r.status() === 200, r && String(r.status()));
await p.waitForTimeout(12000);
const temp = await p.textContent("#temp").catch(() => "");
check("Muestra temperatura actual", /\d/.test(temp || ""), JSON.stringify(temp));
for (const id of ["alertas", "estaciones", "ranking", "fuentes", "ayuda", "mapa"]) check("Existe la sección #" + id, await p.$("#" + id) !== null);
for (const [n, path] of [["Proxy METAR", "/proxy/metar?bbox=-28.5,-63,-19,-53.5&format=json&hours=3"], ["Proxy estaciones DMH", "/proxy/dmh/emas"], ["Proxy avisos DMH", "/proxy/dmh/avisos"], ["Service worker", "/sw.js"]]) {
  const s = await p.request.get(URL + path, { timeout: 30000 }).then(x => x.status()).catch(e => e.message);
  check(n, s === 200 || s === 204, String(s));
}
check("Sin errores de JavaScript", !errors.length, errors.slice(0, 3).join(" | "));
await b.close();
console.log("OK:\n- " + ok.join("\n- "));
if (fails.length) { console.log("FALLAS:\n- " + fails.join("\n- ")); (await import("node:fs")).writeFileSync("smoke-fails.txt", fails.join("\n")); process.exit(1); }
