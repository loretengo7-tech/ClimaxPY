// DIRECTORIO VERIFICADO DE CENTROS DE AYUDA
// Solo se listan contactos publicados por la propia institución, con fuente y fecha de verificación.
// Para sumar un centro: pedir que lo publique en su web oficial y abrir un "issue" en GitHub (botón en la app).
// NUNCA agregar números sacados de redes de terceros, grupos o directorios no oficiales.

export const CHECKED = "2026-12-13";

// kinds: tipos de ayuda (coinciden con las opciones del formulario Red Solidaria)
// modes: "necesito" (la persona pide ayuda) y/o "ofrezco" (la persona dona)
export const CENTERS = [
  {
    id: "cruzroja",
    name: "Cruz Roja Paraguaya · Sede nacional",
    area: "Todo el país (sede en Asunción)",
    modes: ["ofrezco"],
    kinds: ["Agua", "Alimentos", "Ropa / abrigo", "Medicamentos", "Otro"],
    whatsapp: "595985512658",
    phones: [
      { n: "0985493664", label: "Sede · Brasil 216 c/ José Berges · 08:00 a 16:00" },
      { n: "021204616", label: "Manuel Gondra y Andrés Barbero · 06:00 a 18:00" }
    ],
    url: "https://www.cruzroja.org.py/dona/",
    note: "Recibe donaciones de artículos nuevos y de segunda mano en su sede.",
    source: "cruzroja.org.py (inicio, Contactanos y Doná)"
  },
  {
    id: "sen",
    name: "Secretaría de Emergencia Nacional (SEN)",
    area: "Todo el país · emergencias y asistencia a afectados",
    modes: ["necesito"],
    kinds: ["Agua", "Alimentos", "Ropa / abrigo", "Medicamentos", "Transporte", "Alojamiento / evacuación", "Mano de obra / limpieza", "Otro"],
    whatsapp: null, // no encontramos un WhatsApp publicado por la SEN: solo llamada
    phones: [{ n: "0986111001", label: "Línea de emergencias 24 h" }],
    url: "https://sen.gov.py/",
    note: "Para pedir asistencia por inundaciones, temporales o incendios. No pudimos confirmar si atiende por WhatsApp.",
    source: "sen.gov.py y cuenta oficial @senparaguay (según buscador; su web no abrió desde nuestro verificador)"
  }
];

export const EMERGENCY = [
  { n: "911", label: "Policía / emergencias" },
  { n: "132", label: "Bomberos" },
  { n: "141", label: "Emergencias médicas (SEME)" }
];

export const SUGGEST_URL = "https://github.com/loretengo7-tech/ClimaxPY/issues/new";

/** Solo dígitos; WhatsApp exige formato internacional sin "+". */
export function waNumber(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0")) d = "595" + d.slice(1);
  return /^595\d{8,10}$/.test(d) ? d : null;
}

export function telNumber(raw) {
  const d = String(raw || "").replace(/[^\d+]/g, "");
  return /^\+?\d{3,15}$/.test(d) ? d : null;
}

export function centersFor(modo, tipo) {
  return CENTERS.filter(c => c.modes.includes(modo) && c.kinds.includes(tipo));
}

// Rescate de animales: contacto que recibe los avisos de "perdido / encontrado / herido" por WhatsApp.
// Vacío hasta que el responsable confirme sus datos (no se publica ningún contacto sin verificar).
// Formato: { name: "Nombre", wa: "5959XXXXXXXX", checked: "AAAA-MM-DD", note: "zona que cubre" }
export const ANIMAL_RESCUE = { name: "Dame Una Pata Paraguay", wa: "595971111939", checked: "2026-12-14", note: "Asunción y Gran Asunción. Ayudan cuando pueden: no siempre hay recursos" };

// Donaciones DIRECTAS a Dame Una Pata Paraguay (asociación sin fines de lucro), datos que la organización envió el 2026-12-14.
// El dinero va directo a ellos: CLIMA PY no intermedia.
export const ANIMAL_DONATE = {
  org: "Dame Una Pata Paraguay", ig: "dameunapatapy", checked: "2026-12-14", wa: "595971111939",
  // Fotos autorizadas por la organización (2026-12-14).
  photos: [
    { src: "/img/dup/1.jpg?v=2", alt: "Rescatado, bañado y listo para un hogar" },
    { src: "/img/dup/2.jpg?v=2", alt: "Gatito rescatado buscando familia" },
    { src: "/img/dup/3.jpg?v=2", alt: "Recién rescatado: así llegan muchos" },
    { src: "/img/dup/4.jpg?v=2", alt: "En tratamiento por una herida en la pata" }
  ],
  items: [
    ["Alias (RUC)", "80107842-3"],
    ["Caja de ahorros · Banco Itaú", "720805874"],
    ["Giros Tigo", "0983 996 112"],
    ["Billetera Personal", "0971 111 939"]
  ]
};

// WhatsApp para confirmar donaciones al proyecto (null = la persona elige el contacto al compartir).
export const DONATE_WA = null;

// Donaciones al proyecto (alias SIPAP del responsable de CLIMA PY).
export const DONATE_ALIAS = "7536053";
