// Carga diferida de bibliotecas externas. Si fallan, la app principal sigue funcionando.
const loaded = new Map();

// integrity (SRI): si el archivo de un CDN fue alterado, el navegador se niega a ejecutarlo.
export function loadScript(src, timeout = 15000, integrity = "") {
  if (loaded.has(src)) return loaded.get(src);
  const p = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    const timer = setTimeout(() => reject(new Error("Tiempo agotado: " + src)), timeout);
    s.src = src;
    s.async = true;
    s.crossOrigin = "anonymous";
    if (integrity) s.integrity = integrity;
    s.onload = () => { clearTimeout(timer); resolve(); };
    s.onerror = () => { clearTimeout(timer); reject(new Error("No se pudo cargar: " + src)); };
    document.head.appendChild(s);
  });
  p.catch(() => loaded.delete(src));
  loaded.set(src, p);
  return p;
}

export function loadStyle(href) {
  if (document.querySelector(`link[href="${href}"]`)) return;
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = href;
  l.crossOrigin = "anonymous";
  document.head.appendChild(l);
}

export function loadImage(src, timeout = 20000, cors = true) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (cors) img.crossOrigin = "anonymous";
    img.decoding = "async";
    const timer = setTimeout(() => { img.src = ""; reject(new Error("Tiempo agotado")); }, timeout);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); reject(new Error("Imagen no disponible")); };
    img.src = src;
  });
}

/** Ejecuta fn una sola vez cuando el elemento se acerca a la pantalla. */
export function whenVisible(el, fn, margin = "300px") {
  if (!("IntersectionObserver" in window)) { fn(); return; }
  const io = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) { io.disconnect(); fn(); }
  }, { rootMargin: margin });
  io.observe(el);
}
