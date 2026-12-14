// Cloudflare Pages Function (Netlify la ignora): proxy mínimo equivalente a los rewrites de _redirects.
// Solo GET y solo a 3 fuentes oficiales sin CORS. No guarda nada ni acepta destinos arbitrarios.
const ROUTES = [
  [/^metar$/, () => "https://aviationweather.gov/api/data/metar"],
  [/^dmh\/avisos$/, () => "https://www.meteorologia.gov.py/avisos/"],
  [/^dmh\/emas$/, () => "https://www.meteorologia.gov.py/emas/data.json"],
  [/^dmh\/nivel-rio\/([\w.\-\/]*)$/, m => "https://www.meteorologia.gov.py/nivel-rio/" + m[1]]
];
export async function onRequest({ request, params }) {
  if (request.method !== "GET") return new Response("Método no permitido", { status: 405 });
  const p = [].concat(params.path || []).join("/");
  if (p.includes("..")) return new Response("No encontrado", { status: 404 });
  for (const [re, to] of ROUTES) {
    const m = p.match(re); if (!m) continue;
    const r = await fetch(to(m) + new URL(request.url).search, { headers: { "User-Agent": "CLIMA-PY (app meteorológica comunitaria)" }, cf: { cacheTtl: 120, cacheEverything: true } });
    const h = new Headers(r.headers); h.delete("set-cookie"); h.set("Cache-Control", "public, max-age=120");
    return new Response(r.body, { status: r.status, headers: h });
  }
  return new Response("No encontrado", { status: 404 });
}
