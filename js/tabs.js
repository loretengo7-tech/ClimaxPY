// PÁGINAS — la app sigue siendo una sola página (funciona sin conexión y no recarga), pero las secciones se
// agrupan en 5 pestañas. Cada sección conserva su link (#rayos, #rios…): abrirlo muestra su pestaña y baja hasta ella.
// Las secciones ocultas no cargan datos hasta que se muestran (usan whenVisible).
const TABS = {
  inicio: [["ahora", "Ahora"], ["llueve", "¿Llueve? 🌧️"], ["ia", "IA 🤖"], ["horas", "Por hora"], ["dias", "7 días"], ["probabilidad", "Lluvia %"]],
  alertas: [["alertas", "Alertas"], ["rayos", "Rayos"], ["rios", "Ríos"], ["emergencia", "Emergencia"]],
  mapas: [["mapa", "Radar y mapa"], ["estaciones", "Estaciones DMH"], ["espacio", "Satélite 3D"]],
  ayuda: [["ayuda", "Red Solidaria"], ["animales", "Animales 🐾"], ["reportes", "Reportes"], ["salud", "Salud"], ["escuelas", "Escuelas"], ["campo", "Campo"], ["aire", "Aire"]],
  mas: [["apoyar", "Apoyar 💙"], ["ranking", "Aciertos"], ["precision", "CLIMA PY+"], ["modelos", "Modelos"], ["fuentes", "Fuentes"], ["compartir", "Compartir"], ["widget", "Widget"], ["envivo", "En vivo"]],
};
const TAB_OF = {};
for (const [t, list] of Object.entries(TABS)) for (const [id] of list) TAB_OF[id] = t;
let current = null;

function build() {
  const main = document.querySelector("main");
  for (const [t, list] of Object.entries(TABS)) {
    const secs = list.map(([id]) => document.getElementById(id)).filter(Boolean);
    secs.forEach(s => s.dataset.tab = t);
    if (!secs.length) continue;
    const bar = document.createElement("nav");
    bar.className = "tab-chips"; bar.dataset.tab = t; bar.setAttribute("aria-label", "Secciones de esta página");
    bar.innerHTML = list.filter(([id]) => document.getElementById(id)).map(([id, n]) => `<a href="#${id}">${n}</a>`).join("");
    secs[0].before(bar);
    // Ordenar las secciones de la página igual que sus accesos rápidos.
    let prev = bar; for (const sec of secs) { prev.after(sec); prev = sec; }
  }
  // Lo que no está asignado (si se agrega una sección nueva y se olvida acá) va a "Más": nunca queda inaccesible.
  main.querySelectorAll(":scope > section").forEach(s => { if (!s.dataset.tab) s.dataset.tab = "mas"; });
}

function show(tab, target) {
  if (!TABS[tab]) tab = "inicio";
  if (tab !== current) {
    current = tab;
    document.body.dataset.page = tab;
    document.querySelectorAll("main [data-tab]").forEach(el => { el.hidden = el.dataset.tab !== tab; });
    document.querySelectorAll(".tabs a").forEach(a => {
      const on = a.dataset.tab === tab;
      a.classList.toggle("active", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    // Mapas y globo calculan su tamaño al mostrarse.
    requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  }
  const el = target && target !== tab && document.getElementById(target);
  if (el) requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
  else window.scrollTo(0, 0);
}

function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (!h || h === "top") return show("inicio");
  if (TABS[h]) return show(h, TAB_OF[h] === h ? null : h);
  if (TAB_OF[h]) return show(TAB_OF[h], h);
  // Un ancla dentro de una sección (ej. #ntToggle)
  const el = document.getElementById(h), sec = el && el.closest("section[data-tab]");
  if (sec) show(sec.dataset.tab, h);
}

export function goTab(tab) { if (location.hash !== "#" + tab) location.hash = "#" + tab; else route(); }

try {
  build();
  route();
  window.addEventListener("hashchange", route);
  // Tocar la pestaña en la que ya estás vuelve arriba.
  document.querySelectorAll(".tabs a").forEach(a => a.addEventListener("click", e => {
    if (a.dataset.tab === current && location.hash === a.getAttribute("href")) { e.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); }
  }));
} catch (e) {
  // Si algo falla, se ve todo como antes (una sola página larga).
  console.warn("CLIMA PY · pestañas", e);
  document.querySelectorAll("main [hidden][data-tab]").forEach(el => { el.hidden = false; });
}
