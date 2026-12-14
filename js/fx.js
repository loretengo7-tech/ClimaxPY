// Efectos visuales: inclinación 3D, aparición al desplazar, contador animado y cielo dinámico.
// Todo respeta prefers-reduced-motion y se desactiva en pantallas táctiles cuando no aporta.
const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

export function initFx() {
  reveal();
  if (!reduce) tilt();
  if (!reduce) sky();
  header();
}

function reveal() {
  const els = document.querySelectorAll(".reveal");
  if (reduce || !("IntersectionObserver" in window)) { els.forEach(e => e.classList.add("in")); return; }
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
  els.forEach(e => io.observe(e));
}

function tilt() {
  document.querySelectorAll(finePointer ? ".tilt" : ".hero-card.tilt").forEach(card => {
    let raf = 0, tx = 0, ty = 0;
    const max = +(card.dataset.tilt || 6);
    const icon = card.querySelector(".hero-icon");
    const apply = () => { raf = 0; card.style.setProperty("--rx", ty.toFixed(2) + "deg"); card.style.setProperty("--ry", tx.toFixed(2) + "deg"); if (icon) icon.style.translate = `${(tx * 2.2).toFixed(1)}px ${(-ty * 2.2).toFixed(1)}px`; };
    card.addEventListener("pointermove", e => {
      const r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
      tx = (px - 0.5) * max * 2; ty = (0.5 - py) * max * 2;
      card.style.setProperty("--mx", (px * 100).toFixed(1) + "%");
      card.style.setProperty("--my", (py * 100).toFixed(1) + "%");
      if (!raf) raf = requestAnimationFrame(apply);
    }, { passive: true });
    card.addEventListener("pointercancel", () => { tx = ty = 0; if (!raf) raf = requestAnimationFrame(apply); });
    card.addEventListener("pointerup", () => { if (!finePointer) { tx = ty = 0; if (!raf) raf = requestAnimationFrame(apply); } });
    card.addEventListener("pointerleave", () => { tx = ty = 0; if (!raf) raf = requestAnimationFrame(apply); });
  });
}

function header() {
  const top = document.querySelector(".topbar");
  let last = 0, ticking = false;
  window.addEventListener("scroll", () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const y = window.scrollY;
      top.classList.toggle("scrolled", y > 10);
      last = y; ticking = false;
      // Navegación activa
      const secs = document.querySelectorAll("main section[id]:not([hidden])");
      let cur = "ahora";
      secs.forEach(s => { if (s.getBoundingClientRect().top < window.innerHeight * 0.4) cur = s.id; });
      document.querySelectorAll(".tab-chips:not([hidden]) a").forEach(a => a.classList.toggle("active", a.getAttribute("href") === "#" + cur));
    });
  }, { passive: true });
}

export function countTo(el, value) {
  if (typeof value !== "number" || !isFinite(value)) { el.textContent = "--°"; return; }
  const target = Math.round(value);
  const from = parseInt(el.textContent, 10);
  if (reduce || isNaN(from) || from === target) { el.textContent = target + "°"; return; }
  const t0 = performance.now(), dur = 900;
  const step = t => {
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    el.textContent = Math.round(from + (target - from) * e) + "°";
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// Cielo ambiental en canvas: estrellas de noche, gotas con lluvia. Decorativo, no representa datos.
function sky() {
  const cv = document.getElementById("skyfx");
  if (!cv || !cv.getContext) return;
  const ctx = cv.getContext("2d");
  let W, H, parts = [], mode = "";
  const dpr = finePointer ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;
  let lastT = 0; const minDt = finePointer ? 0 : 33;
  const size = () => { W = cv.width = innerWidth * dpr; H = cv.height = innerHeight * dpr; };
  size();
  addEventListener("resize", size, { passive: true });
  const build = m => {
    mode = m;
    const n = m === "rain" || m === "storm" ? 90 : m === "night" ? 110 : 26;
    parts = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, s: Math.random(), p: Math.random() * 6.28 }));
  };
  let flash = 0;
  const frame = t => {
    requestAnimationFrame(frame);
    if (document.hidden || t - lastT < minDt) return;
    lastT = t;
    const m = document.body.dataset.sky || "clear";
    if (m !== mode) build(m);
    ctx.clearRect(0, 0, W, H);
    if (m === "rain" || m === "storm") {
      ctx.strokeStyle = "rgba(160,210,255,.28)"; ctx.lineWidth = 1.2 * dpr; ctx.beginPath();
      for (const q of parts) { q.y += (9 + q.s * 9) * dpr; q.x -= 1.5 * dpr; if (q.y > H) { q.y = -20; q.x = Math.random() * W * 1.1; } ctx.moveTo(q.x, q.y); ctx.lineTo(q.x - 3 * dpr, q.y + (12 + q.s * 10) * dpr); }
      ctx.stroke();
      if (m === "storm") { if (Math.random() < 0.004) flash = 1; if (flash > 0) { ctx.fillStyle = `rgba(200,220,255,${flash * 0.18})`; ctx.fillRect(0, 0, W, H); flash -= 0.05; } }
    } else if (m === "night") {
      for (const q of parts) { const a = 0.25 + 0.55 * Math.abs(Math.sin(t / 1400 + q.p)); ctx.fillStyle = `rgba(230,240,255,${a * (0.4 + q.s * 0.6)})`; ctx.fillRect(q.x, q.y * 0.7, (1 + q.s) * dpr, (1 + q.s) * dpr); }
    } else {
      for (const q of parts) { q.x += (0.15 + q.s * 0.3) * dpr; if (q.x > W + 50) q.x = -50; ctx.fillStyle = `rgba(150,230,255,${0.05 + q.s * 0.08})`; ctx.beginPath(); ctx.arc(q.x, q.y, (2 + q.s * 3) * dpr, 0, 6.28); ctx.fill(); }
    }
  };
  requestAnimationFrame(frame);
}
