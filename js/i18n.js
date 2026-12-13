// IDIOMA: Español · Guaraní · Jopara
// Traducción INICIAL de menús, títulos y botones principales, hecha sin revisión de hablantes nativos:
// puede tener errores y por eso se invita a corregirla. Los datos (pronósticos, avisos oficiales)
// siguen en el idioma de su fuente. El texto original en español se guarda para volver atrás.
const LS = "climapy:lang";
// [español (clave), guaraní, jopara]
const NAV = {
  "#top": ["Ko'ág̃a", "Ko'ág̃a"], "#alertas": ["Ñemomarandu", "Alerta-kuéra"], "#precision": ["CLIMA PY+", "CLIMA PY+"],
  "#rayos": ["Ára overa", "Rayo-kuéra"], "#probabilidad": ["Ama %", "Ama %"], "#aire": ["Yvytu", "Aire"],
  "#salud": ["Tesãi", "Salud"], "#escuelas": ["Mbo'ehao", "Escuela"], "#campo": ["Kokue", "Kokue"],
  "#emergencia": ["Pytyvõ pya'e", "Emergencia"], "#rios": ["Ysyry", "Río-kuéra"], "#ayuda": ["Pytyvõha", "Pytyvõ"],
  "#reportes": ["Marandu", "Reporte"], "#envivo": ["Ko'ag̃aite", "En vivo"], "#ranking": ["Mávapa ojavy'ive", "Ranking"],
  "#widget": ["Widget", "Widget"], "#espacio": ["Arapy", "Espacio"], "#mapa": ["Mapa", "Mapa"], "#modelos": ["Modelo-kuéra", "Modelo-kuéra"]
};
const H2 = {
  alertas: ["Ñemomarandu", "Alerta-kuéra"], precision: ["CLIMA PY+ · ñande pronóstico", "CLIMA PY+ · ñande pronóstico"],
  rayos: ["Ára overa ko'ag̃aite", "Rayo-kuéra en vivo"], horas: ["Aravo rupi", "Pronóstico aravo rupi"],
  dias: ["7 ára oúva", "Umi 7 día oúva"], probabilidad: ["Oky-piko? · ama ikatuha", "¿Oky-piko? · probabilidad real"],
  aire: ["Yvytu ha tatatĩ", "Aire ha tatatĩ"], salud: ["Tesãi ha ára", "Salud ha clima"],
  escuelas: ["Mbo'ehao: ára ko'ẽrõ g̃uarã", "Escuela: mba'éichapa ko'ẽrõ"], campo: ["Kokue", "Kokue"],
  emergencia: ["Pytyvõ pya'e", "Modo emergencia"], rios: ["Ysyry Paraguái", "Río-kuéra"],
  ayuda: ["Pytyvõha", "Centro de ayuda-kuéra"], reportes: ["Tetãygua marandu", "Reporte ciudadano"],
  envivo: ["Paraguái ko'ag̃aite", "Paraguay en vivo"], ranking: ["Mávapa ojavy'ive?", "Ranking: mávapa oacerta"],
  widget: ["Widget ne web-pe g̃uarã", "Widget nde web-pe g̃uarã"], espacio: ["Arapy guive", "Espacio guive"],
  mapa: ["Paraguái mapa", "Mapa"], modelos: ["Modelo-kuéra", "Modelo-kuéra"]
};
const UI = {
  radio: ["🔊 Ehendu", "🔊 Ehendu"], search: ["Táva, compañía térã tenda…", "Ciudad, compañía térã lugar…"],
  ok: ["Aime porã", "Estoy bien"], okLoc: ["Aime porã + moõpa aime", "Estoy bien + ubicación"],
  note: ["Ñe'ẽ ñembohasa ñepyrũrã: ikatu oguereko jejavy. Emombe'u oréve mba'épa ñamyatyrõ.", "Traducción inicial: ikatu oguereko error. Avisanos mba'épa ñamyatyrõ."]
};
const IDX = { gn: 0, jo: 1 };
const orig = new Map();

function setText(el, val) { if (!el) return; if (!orig.has(el)) orig.set(el, el.textContent); el.textContent = val == null ? orig.get(el) : val; }

export function lang() { return localStorage.getItem(LS) || "es"; }

function apply(l) {
  const i = IDX[l];
  document.documentElement.lang = l === "es" ? "es" : l === "gn" ? "gn" : "es-PY";
  Object.entries(NAV).forEach(([href, v]) => setText(document.querySelector(`.nav a[href="${href}"] span`), i == null ? null : v[i]));
  Object.entries(H2).forEach(([id, v]) => setText(document.querySelector(`#${id} .section-head h2`), i == null ? null : v[i]));
  setText(document.getElementById("radioBtn"), i == null ? null : UI.radio[i]);
  setText(document.getElementById("emOk"), i == null ? null : UI.ok[i]);
  setText(document.getElementById("emOkLoc"), i == null ? null : UI.okLoc[i]);
  const q = document.getElementById("query");
  if (q) { if (!q.dataset.ph) q.dataset.ph = q.placeholder; q.placeholder = i == null ? q.dataset.ph : UI.search[i]; }
  const n = document.getElementById("langNote");
  if (n) { n.hidden = i == null; n.textContent = i == null ? "" : UI.note[i]; }
  document.querySelectorAll("[data-lang]").forEach(b => b.classList.toggle("active", b.dataset.lang === l));
  document.dispatchEvent(new CustomEvent("climapy:lang", { detail: l }));
}

function init() {
  document.querySelectorAll("[data-lang]").forEach(b => b.addEventListener("click", () => { localStorage.setItem(LS, b.dataset.lang); apply(b.dataset.lang); }));
  if (lang() !== "es") apply(lang()); else document.querySelectorAll("[data-lang]").forEach(b => b.classList.toggle("active", b.dataset.lang === "es"));
}
try { init(); } catch (e) { console.warn("CLIMA PY · idioma", e); }
