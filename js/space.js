// Vista espacial: globo 3D (globe.gl) + animación satelital real NOAA GOES-19.
// Fuentes reales:
//   · NOAA/NESDIS STAR — GOES-19 ABI, sector "ssa" (Sudamérica Sur). https://www.star.nesdis.noaa.gov/GOES/
//   · NASA GIBS — GOES-East ABI GeoColor / Banda 13 (equirectangular, CORS). https://nasa-gibs.github.io/gibs-api-docs/
import { loadScript, loadImage, whenVisible } from "./loader.js";

const GLOBE_JS = "https://unpkg.com/globe.gl@2.46.2/dist/globe.gl.min.js";
const IMG = "https://unpkg.com/three-globe@2.45.7/example/img/";
const GIBS = layer => "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?" + new URLSearchParams({
  SERVICE: "WMS", REQUEST: "GetMap", VERSION: "1.1.1", LAYERS: layer, SRS: "EPSG:4326",
  BBOX: "-180,-90,180,90", WIDTH: "2048", HEIGHT: "1024", FORMAT: "image/jpeg", _: String(Math.floor(Date.now() / 600000))
});

const $ = id => document.getElementById(id);
const S = { globe: null, mode: "real", base: null, textures: {}, place: null, points: [], visible: false };

// =============== GLOBO 3D ===============
export function initSpace(getPlace) {
  const host = $("globeViz");
  if (!host) return;
  S.getPlace = getPlace;
  whenVisible(host, () => startGlobe(host), "200px");
  document.querySelectorAll("[data-globe-mode]").forEach(b => b.addEventListener("click", () => setMode(b.dataset.globeMode)));
  $("spaceFocus").addEventListener("click", () => focusPlace(true));
  $("spaceReset").addEventListener("click", () => S.globe && S.globe.pointOfView({ lat: -15, lng: -60, altitude: 2.6 }, 1400));
  initSatellite();
}

function webglOk() {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl") || c.getContext("experimental-webgl")); }
  catch (_) { return false; }
}

async function startGlobe(host) {
  setGlobeStatus("Cargando globo 3D…", "wait");
  if (!webglOk()) { host.innerHTML = fallbackMsg("Este dispositivo no admite WebGL. La animación satelital de abajo sigue disponible."); setGlobeStatus("3D no disponible", "err"); return; }
  try { await loadScript(GLOBE_JS, 20000, "sha384-1uolMBZ25k3zJcNwCLEv49+L+m2dZudqAzsoSAJfQTzDCSBxJzrMuZ2dkp/5JKiT"); }
  catch (e) { host.innerHTML = fallbackMsg("No se pudo descargar el motor 3D. El pronóstico y el satélite siguen funcionando."); setGlobeStatus("3D no disponible", "err"); return; }
  try {
    const g = window.Globe({ animateIn: true })(host)
      .backgroundColor("rgba(0,0,0,0)")
      .showAtmosphere(true).atmosphereColor("#6fd3ff").atmosphereAltitude(0.2)
      .globeImageUrl(IMG + "earth-blue-marble.jpg")
      .bumpImageUrl(IMG + "earth-topology.png")
      .width(host.clientWidth).height(host.clientHeight)
      .ringColor(d => t => d.storm ? `rgba(255,120,120,${1 - t})` : `rgba(115,216,237,${1 - t})`)
      .ringMaxRadius(d => d.storm ? 4 : 2.4).ringPropagationSpeed(d => d.storm ? 2.5 : 1.4).ringRepeatPeriod(d => d.storm ? 700 : 1300)
      .pointAltitude(d => 0.01 + Math.min(d.precip || 0, 20) / 120).pointRadius(0.32)
      .pointColor(d => d.storm ? "#ff7b7b" : d.precip > 0.2 ? "#79aaff" : "#8ae4e9")
      .pointLabel(d => `<div class="glabel"><b>${d.name}</b><br>${d.label}</div>`)
      .labelsData([]).labelText(d => d.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")).labelSize(0.5).labelDotRadius(0.18).labelColor(() => "rgba(235,247,255,.85)").labelResolution(2);
    S.globe = g;
    try { g.renderer().setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); } catch (_) {}
    const c = g.controls();
    c.autoRotate = true; c.autoRotateSpeed = 0.35; c.enableDamping = true; c.dampingFactor = 0.08;
    c.minDistance = 130; c.maxDistance = 600;
    // Bug del zoom: con dos dedos OrbitControls también hacía "pan" y desplazaba el globo fuera del centro
    // (se iba hacia abajo). El globo siempre gira alrededor de su centro.
    c.enablePan = false; c.screenSpacePanning = false;
    c.zoomSpeed = 0.6; c.rotateSpeed = 0.5;
    c.target.set(0, 0, 0);
    c.addEventListener("change", () => { if (c.target.lengthSq() > 0) c.target.set(0, 0, 0); });
    // Celular: con un dedo la página sigue bajando normal (touch-action: pan-y), pero con DOS dedos el gesto
    // es del globo. Sin esto el navegador tomaba el pellizco como desplazamiento y la página "se iba para abajo".
    const box = document.getElementById("globeViz");
    const twoFingers = e => { if (e.touches && e.touches.length > 1 && e.cancelable) e.preventDefault(); };
    box.addEventListener("touchstart", twoFingers, { passive: false });
    box.addEventListener("touchmove", twoFingers, { passive: false });
    g.pointOfView({ lat: -20, lng: -58, altitude: 2.2 }, 0);
    setTimeout(() => focusPlace(false), 900);
    // Ajuste de tamaño y pausa cuando no está en pantalla (ahorro de batería en iPhone).
    if ("ResizeObserver" in window) new ResizeObserver(() => g.width(host.clientWidth).height(host.clientHeight)).observe(host);
    if ("IntersectionObserver" in window) new IntersectionObserver(es => {
      const vis = es[0].isIntersecting;
      if (vis === S.visible) return;
      S.visible = vis;
      vis ? g.resumeAnimation() : g.pauseAnimation();
    }).observe(host);
    host.addEventListener("pointerdown", () => { c.autoRotate = false; }, { passive: true });
    addCloudLayer(g);
    applyPoints();
    setMode(S.mode);
  } catch (e) {
    console.error("Globo 3D:", e);
    host.innerHTML = fallbackMsg("No se pudo iniciar el globo 3D en este dispositivo.");
    setGlobeStatus("3D no disponible", "err");
  }
}

// Capa de nubes ilustrativas: esfera extra que gira. Se construye con las clases de three.js
// que globe.gl ya cargó (no hay THREE global), así que se protege con try/catch.
function addCloudLayer(g) {
  try {
    let mesh = null;
    g.scene().traverse(o => { if (!mesh && o.isMesh && o.geometry && o.geometry.parameters && o.geometry.parameters.radius) mesh = o; });
    if (!mesh) return;
    const r = mesh.geometry.parameters.radius;
    const Geo = mesh.geometry.constructor, Mat = g.globeMaterial().constructor, Mesh = mesh.constructor;
    loadImage(IMG + "clouds.png").then(img => {
      const tex = new (g.globeMaterial().map ? g.globeMaterial().map.constructor : null)(img);
      tex.needsUpdate = true;
      const clouds = new Mesh(new Geo(r * 1.006, 64, 48), new Mat({ map: tex, transparent: true, opacity: 0.0, depthWrite: false }));
      g.scene().add(clouds);
      S.clouds = clouds;
      (function spin() { if (S.clouds) { clouds.rotation.y += 0.00035; } requestAnimationFrame(spin); })();
      setMode(S.mode);
    }).catch(() => {});
  } catch (e) { console.warn("Nubes ilustrativas no disponibles", e); }
}

async function texture(kind) {
  if (S.textures[kind]) return S.textures[kind];
  const p = (async () => {
    if (kind === "sim") return IMG + "earth-blue-marble.jpg";
    const layer = kind === "ir" ? "GOES-East_ABI_Band13_Clean_Infrared" : "GOES-East_ABI_GeoColor";
    const [base, sat] = await Promise.all([loadImage(IMG + "earth-blue-marble.jpg"), loadImage(GIBS(layer), 25000)]);
    // Combina: imagen satelital real donde hay cobertura GOES-East; mapa base donde no.
    const W = 2048, H = 1024, cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    ctx.drawImage(base, 0, 0, W, H);
    if (kind === "ir") { ctx.fillStyle = "rgba(4,12,24,.55)"; ctx.fillRect(0, 0, W, H); }
    const b = ctx.getImageData(0, 0, W, H);
    const s2 = document.createElement("canvas"); s2.width = W; s2.height = H;
    const sctx = s2.getContext("2d"); sctx.drawImage(sat, 0, 0, W, H);
    const s = sctx.getImageData(0, 0, W, H).data, o = b.data;
    for (let i = 0; i < o.length; i += 4) {
      const lum = s[i] + s[i + 1] + s[i + 2];
      if (lum < 24) continue; // fuera del disco del satélite
      if (kind === "ir") {
        const v = lum / 765; // nubes frías = brillantes; topes muy fríos → tormentas
        if (v < 0.35) continue;
        const a = Math.min(1, (v - 0.35) * 2.2);
        const hot = v > 0.82;
        o[i] = o[i] * (1 - a) + (hot ? 255 : 220) * a;
        o[i + 1] = o[i + 1] * (1 - a) + (hot ? 110 : 235) * a;
        o[i + 2] = o[i + 2] * (1 - a) + (hot ? 120 : 255) * a;
      } else { o[i] = s[i]; o[i + 1] = s[i + 1]; o[i + 2] = s[i + 2]; }
    }
    ctx.putImageData(b, 0, 0);
    return cv.toDataURL("image/jpeg", 0.88);
  })();
  S.textures[kind] = p;
  p.catch(() => delete S.textures[kind]);
  return p;
}

async function setMode(mode) {
  S.mode = mode;
  document.querySelectorAll("[data-globe-mode]").forEach(b => b.classList.toggle("active", b.dataset.globeMode === mode));
  const badge = $("globeBadge");
  const labels = {
    real: ["obs", "Observación satelital real · GOES-East GeoColor (NASA GIBS)"],
    ir: ["obs", "Observación real · GOES-East infrarrojo banda 13 · rojo = topes muy fríos (posibles tormentas)"],
    sim: ["sim", "Simulación gráfica · nubes ilustrativas, no son observaciones"]
  };
  badge.className = "src-badge " + labels[mode][0];
  badge.textContent = labels[mode][1];
  if (!S.globe) return;
  if (S.clouds) S.clouds.material.opacity = mode === "sim" ? 0.55 : 0;
  setGlobeStatus(mode === "sim" ? "Simulación activa" : "Descargando imagen satelital…", mode === "sim" ? "sim" : "wait");
  try {
    const url = await texture(mode);
    if (S.mode !== mode) return;
    S.globe.globeImageUrl(url);
    if (mode !== "sim") setGlobeStatus("Imagen real · última disponible", "ok");
  } catch (e) {
    console.warn("GIBS no disponible:", e);
    if (S.mode !== mode) return;
    setGlobeStatus("Satélite no disponible ahora · mostrando simulación", "err");
    badge.className = "src-badge sim";
    badge.textContent = "Simulación gráfica (no se pudo obtener la imagen real)";
    S.globe.globeImageUrl(IMG + "earth-blue-marble.jpg");
    if (S.clouds) S.clouds.material.opacity = 0.55;
  }
}

function setGlobeStatus(text, kind) {
  const el = $("globeStatus");
  el.textContent = text;
  el.dataset.kind = kind;
}

const fallbackMsg = m => `<div class="space-fallback"><div class="sf-planet"></div><p>${m}</p></div>`;

export function setSpacePlace(place) {
  S.place = place;
  $("spacePlace").textContent = place.name;
  $("spaceCoords").textContent = `${place.lat.toFixed(2)}°, ${place.lon.toFixed(2)}°`;
  applyPoints();
  focusPlace(false);
}

/** Condiciones pronosticadas para ciudades de Paraguay (Open-Meteo, pronóstico, no observación). */
export function setSpacePoints(points) {
  S.points = points;
  applyPoints();
}

function applyPoints() {
  if (!S.globe) return;
  S.globe.pointsData(S.points).labelsData(S.points.filter(p => p.major));
  const rings = S.points.filter(p => p.storm);
  if (S.place) rings.push({ lat: S.place.lat, lng: S.place.lon, storm: false });
  S.globe.ringsData(rings);
}

function focusPlace(stop) {
  if (!S.globe || !S.place) return;
  if (stop) S.globe.controls().autoRotate = false;
  S.globe.pointOfView({ lat: S.place.lat, lng: S.place.lon, altitude: 1.35 }, 1600);
}

// =============== SATÉLITE NOAA GOES-19 (animación) ===============
const SAT = { band: "GEOCOLOR", frames: [], i: 0, timer: null, playing: true, token: 0 };
const SAT_BASE = "https://cdn.star.nesdis.noaa.gov/GOES19/ABI/SECTOR/ssa/";

function goesStamp(d) {
  const y = d.getUTCFullYear();
  const doy = Math.floor((Date.UTC(y, d.getUTCMonth(), d.getUTCDate()) - Date.UTC(y, 0, 0)) / 864e5);
  const p = n => String(n).padStart(2, "0");
  return `${y}${String(doy).padStart(3, "0")}${p(d.getUTCHours())}${p(d.getUTCMinutes())}`;
}

function initSatellite() {
  const box = $("satBox");
  document.querySelectorAll("[data-band]").forEach(b => b.addEventListener("click", () => { SAT.band = b.dataset.band; loadFrames(); }));
  $("satPlay").addEventListener("click", () => { SAT.playing = !SAT.playing; syncPlay(); });
  $("satRange").addEventListener("input", e => { SAT.playing = false; syncPlay(); showFrame(+e.target.value); });
  whenVisible(box, loadFrames, "400px");
}

async function loadFrames() {
  const token = ++SAT.token;
  document.querySelectorAll("[data-band]").forEach(b => b.classList.toggle("active", b.dataset.band === SAT.band));
  clearInterval(SAT.timer);
  SAT.frames = [];
  const stat = $("satStatus");
  stat.textContent = "Buscando imágenes recientes…";
  stat.dataset.kind = "wait";
  $("satBox").classList.add("loading");
  // Imágenes cada 10 minutos, publicadas con ~15–30 min de retraso.
  const now = Date.now(), start = Math.floor((now - 12 * 60e3) / 600e3) * 600e3;
  const size = window.innerWidth > 900 ? "1800x1080" : "900x540";
  const cands = [];
  for (let k = 0; k < 22; k++) {
    const d = new Date(start - k * 600e3);
    cands.push({ d, url: `${SAT_BASE}${SAT.band}/${goesStamp(d)}_GOES19-ABI-ssa-${SAT.band}-${size}.jpg` });
  }
  const results = await Promise.all(cands.map(c => loadImage(c.url, 25000, false).then(img => ({ ...c, img })).catch(() => null)));
  if (token !== SAT.token) return;
  SAT.frames = results.filter(Boolean).slice(0, 12).reverse();
  $("satBox").classList.remove("loading");
  if (!SAT.frames.length) {
    try {
      const img = await loadImage(`${SAT_BASE}${SAT.band}/latest.jpg`, 25000, false);
      if (token !== SAT.token) return;
      SAT.frames = [{ d: null, img }];
    } catch (_) {
      stat.textContent = "NOAA no respondió. Probá más tarde o abrí el sitio oficial.";
      stat.dataset.kind = "err";
      return;
    }
  }
  const range = $("satRange");
  range.max = SAT.frames.length - 1;
  stat.textContent = `${SAT.frames.length} imágenes reales · GOES-19 · ${bandName(SAT.band)}`;
  stat.dataset.kind = "ok";
  showFrame(SAT.frames.length - 1);
  SAT.playing = SAT.frames.length > 1;
  syncPlay();
}

function bandName(b) { return b === "GEOCOLOR" ? "color natural" : b === "Sandwich" ? "sándwich (tormentas)" : "infrarrojo"; }

function showFrame(i) {
  const f = SAT.frames[i];
  if (!f) return;
  SAT.i = i;
  const cv = $("satCanvas");
  if (cv.width !== f.img.naturalWidth) { cv.width = f.img.naturalWidth; cv.height = f.img.naturalHeight; }
  cv.getContext("2d").drawImage(f.img, 0, 0);
  $("satRange").value = i;
  $("satTime").textContent = f.d
    ? new Intl.DateTimeFormat("es-PY", { timeZone: "America/Asuncion", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(f.d) + " (hora PY) · " + f.d.toISOString().slice(11, 16) + " UTC"
    : "Última imagen disponible";
}

function syncPlay() {
  clearInterval(SAT.timer);
  $("satPlay").innerHTML = SAT.playing ? '<svg viewBox="0 0 24 24" width="18"><path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor"/></svg>' : '<svg viewBox="0 0 24 24" width="18"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg>';
  $("satPlay").setAttribute("aria-label", SAT.playing ? "Pausar animación" : "Reproducir animación");
  if (SAT.playing && SAT.frames.length > 1) {
    SAT.timer = setInterval(() => {
      if (document.hidden) return;
      showFrame((SAT.i + 1) % SAT.frames.length);
    }, 420);
  }
}
