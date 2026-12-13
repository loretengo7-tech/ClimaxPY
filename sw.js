// CLIMA PY — Service Worker v3.
// Red primero para la app (HTML/JS/CSS): una versión nueva publicada en Netlify llega siempre.
// La caché solo se usa sin conexión. Las APIs meteorológicas NUNCA se guardan aquí.
const CACHE = "clima-py-v5";
const CORE = ["/", "/index.html", "/css/app.css?v=4", "/js/app.js?v=4", "/js/api.js", "/js/weather.js", "/js/charts.js", "/js/map.js", "/js/space.js", "/js/fx.js", "/js/loader.js", "/js/alerts.js?v=1", "/css/alerts.css?v=1", "/manifest.webmanifest", "/icon.svg"];

self.addEventListener("install", e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {}));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // APIs, mapas y CDN: directo a la red
  e.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then(hit => hit || (req.mode === "navigate" ? caches.match("/index.html") : Response.error())))
  );
});
