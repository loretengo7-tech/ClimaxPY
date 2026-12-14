// Empaqueta el sitio estático en un único Worker de Cloudflare (copia de respaldo, gratis).
// Uso: node cloudflare/build-worker.mjs <carpeta-del-sitio> <salida.js>
// El Worker sirve los archivos, aplica las cabeceras de _headers y reemplaza los "rewrites" de Netlify
// (_redirects) con un proxy mínimo, solo GET, solo a 3 fuentes oficiales sin CORS.
import fs from "node:fs";
import path from "node:path";

const [, , dir, out] = process.argv;
const TYPES = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json", webmanifest: "application/manifest+json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", txt: "text/plain; charset=utf-8", ico: "image/x-icon" };
const files = {};
const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
  const p = path.join(d, e.name);
  if (e.isDirectory()) return walk(p);
  const rel = "/" + path.relative(dir, p).split(path.sep).join("/");
  if (["/_headers", "/_redirects", "/netlify.toml"].includes(rel) || rel.startsWith("/functions/")) return;
  files[rel] = [TYPES[path.extname(p).slice(1)] || "application/octet-stream", fs.readFileSync(p).toString("base64")];
});
walk(dir);

// _headers → [{pattern, headers}]
const rules = []; let cur = null;
for (const line of fs.readFileSync(path.join(dir, "_headers"), "utf8").split("\n")) {
  if (!line.trim() || line.trim().startsWith("#")) continue;
  if (!/^\s/.test(line)) { cur = { pattern: line.trim(), headers: [] }; rules.push(cur); }
  else if (cur) { const i = line.indexOf(":"); cur.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]); }
}

const src = `// GENERADO por cloudflare/build-worker.mjs — no editar a mano.
const FILES = ${JSON.stringify(files)};
const RULES = ${JSON.stringify(rules)};
const PROXY = [
  [/^\\/proxy\\/metar$/, () => "https://aviationweather.gov/api/data/metar"],
  [/^\\/proxy\\/dmh\\/avisos$/, () => "https://www.meteorologia.gov.py/avisos/"],
  [/^\\/proxy\\/dmh\\/emas$/, () => "https://www.meteorologia.gov.py/emas/data.json"],
  [/^\\/proxy\\/dmh\\/nivel-rio\\/([\\w.\\-\\/]*)$/, m => "https://www.meteorologia.gov.py/nivel-rio/" + m[1]]
];
const B = {};
const bytes = k => B[k] || (B[k] = Uint8Array.from(atob(FILES[k][1]), c => c.charCodeAt(0)));
const match = (pat, p) => pat === p || (pat.endsWith("*") && p.startsWith(pat.slice(0, -1)));
export default {
  async fetch(req) {
    const url = new URL(req.url); let p = decodeURIComponent(url.pathname);
    if (p.startsWith("/proxy/")) {
      if (req.method !== "GET") return new Response("Método no permitido", { status: 405 });
      for (const [re, to] of PROXY) {
        const m = p.match(re); if (!m || p.includes("..")) continue;
        const r = await fetch(to(m) + url.search, { headers: { "User-Agent": "CLIMA-PY (app meteorológica comunitaria)" }, cf: { cacheTtl: 120, cacheEverything: true } });
        const h = new Headers(r.headers); h.delete("set-cookie"); h.set("Cache-Control", "public, max-age=120");
        return new Response(r.body, { status: r.status, headers: h });
      }
      return new Response("No encontrado", { status: 404 });
    }
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("Método no permitido", { status: 405 });
    let key = p.endsWith("/") ? p + "index.html" : p;
    if (!FILES[key] && FILES[key + ".html"]) key += ".html";
    if (!FILES[key]) return new Response("No encontrado", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    const h = new Headers({ "Content-Type": FILES[key][0] });
    for (const r of RULES) if (match(r.pattern, p) || match(r.pattern, key)) for (const [k, v] of r.headers) h.set(k, k.toLowerCase() === "content-security-policy" && h.has(k) ? h.get(k) + "; " + v : v);
    return new Response(req.method === "HEAD" ? null : bytes(key), { headers: h });
  }
};
`;
fs.writeFileSync(out, src);
console.log(Object.keys(files).length + " archivos · " + (src.length / 1024).toFixed(0) + " KB");
