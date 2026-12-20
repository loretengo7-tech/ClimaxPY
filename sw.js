// CLIMA PY — Service Worker v3.
// Red primero para la app (HTML/JS/CSS): una versión nueva publicada en Netlify llega siempre.
// La caché solo se usa sin conexión. Las APIs meteorológicas NUNCA se guardan aquí.
const CACHE = "clima-py-v43";
const CORE = ["/img/dup/1.jpg?v=2", "/img/dup/2.jpg?v=2", "/img/dup/3.jpg?v=2", "/img/dup/4.jpg?v=2", "/", "/index.html", "/css/app.css?v=4", "/css/alerts.css?v=1", "/css/platform.css?v=3", "/css/extras.css?v=16", "/js/app.js?v=8", "/js/tabs.js", "/js/api.js", "/js/weather.js", "/js/charts.js", "/js/map.js", "/js/space.js", "/js/fx.js", "/js/loader.js", "/js/xutil.js", "/js/rules.js", "/js/centers.js?v=4", "/vendor/leaflet/leaflet.js", "/vendor/leaflet/leaflet.css", "/js/alerts.js?v=4", "/js/precision.js?v=4", "/js/rivers.js?v=1", "/js/help.js?v=9", "/js/reports.js?v=1", "/js/live.js?v=1", "/js/notify.js?v=4", "/js/ensemble.js?v=1", "/js/air.js?v=1", "/js/agro.js?v=1", "/js/emergency.js?v=3", "/js/alarm.js?v=4", "/js/lightning.js?v=2", "/js/ranking.js?v=3", "/js/life.js?v=1", "/js/i18n.js?v=1", "/js/radio.js?v=1", "/js/widgetgen.js?v=1", "/js/stations.js?v=2", "/js/status.js?v=1", "/js/share.js?v=1", "/js/animals.js?v=2", "/js/donate.js?v=8", "/js/rainnow.js?v=1", "/js/ia.js?v=8", "/js/stormfeats.js?v=6", "/manifest.webmanifest", "/icon.svg?v=2", "/icon-192.png?v=2"];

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

// Alarmas push (enviadas por el servidor de Cloudflare). Siempre se muestra una notificación visible.
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "CLIMA PY · alerta", {
    body: d.body || "Hay una alerta nueva. Abrí CLIMA PY.", icon: "/icon-192.png?v=2", badge: "/icon-192.png?v=2",
    tag: d.tag || "climapy", renotify: !d.silent, silent: !!d.silent, requireInteraction: !d.silent && (d.level || 0) >= 2,
    vibrate: d.silent ? undefined : (d.level || 0) >= 2 ? [400, 150, 400, 150, 800] : [200], data: { url: d.url || "/#alertas" }
  }));
});

// Notificaciones: tocar abre la app en Alertas.
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then(cs => cs.length ? cs[0].focus() : self.clients.openWindow((e.notification.data && e.notification.data.url) || "/#alertas")));
});

// Comprobación periódica en segundo plano (solo navegadores que la soportan, p. ej. Chrome Android con la app instalada).
self.addEventListener("periodicsync", e => {
  if (e.tag !== "climapy-alerts") return;
  e.waitUntil((async () => {
    const r = await fetch("https://www.meteorologia.gov.py/wp-json/wp/v2/publish?per_page=10&_fields=id,date_gmt,title");
    const list = await r.json();
    const recent = list.filter(p => /especial|alerta|aviso/i.test(p.title.rendered) && Date.now() - Date.parse(p.date_gmt + "Z") < 3 * 3600e3);
    for (const p of recent) await self.registration.showNotification("⚠️ DMH · oficial", { body: p.title.rendered.replace(/<[^>]+>/g, ""), tag: "dmh-" + p.id, icon: "/icon-192.png?v=2", data: { url: "/#alertas" } });
  })().catch(() => {}));
});
