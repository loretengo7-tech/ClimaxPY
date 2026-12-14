# CLIMA PY · Video promocional v2 (borrador para aprobar)

Formato: 1080x1920, unos 62 s, 30 fps. Estilo "revista": papel crema #F2EADB, tinta azul noche #16203A, naranja señal #FF5A1F y verde agua #1F8A82.
Tipografías: Fraunces (títulos serif, con cursiva) y Space Grotesk (textos). Transiciones: barrido de "persiana" vertical y círculo que se abre desde el ícono. Capítulos numerados 01/06 a 06/06.

| Tiempo | Capítulo | En pantalla | Visual |
|---|---|---|---|
| 0–10 s | 01 Gancho | "Cuando la tormenta llega de golpe…" / "se corta la luz, las calles se llenan de agua y muchos animales quedan afuera, bajo la lluvia." | Fondo azul noche con lluvia en líneas diagonales, texto que entra palabra por palabra |
| 10–16 s | 02 Solución | "Avisa antes. Ayuda en el momento." | Barrido a papel crema; el ícono gira y se planta |
| 16–24 s | 03 ¿Llueve ahora? | "¿Llueve ahora en tu zona?" + chips: Estaciones · Rayos · Radar · Vecinos | Captura de la tarjeta de Inicio en un celular |
| 24–34 s | 03 IA | "Pronóstico IA (experimental)" · "Probabilidad de tormenta para mañana y pasado" · "En pruebas: detectó 102 de 125 días con tormenta. También dio 92 falsas alarmas." · "Pruebas, no garantía." | Captura de la sección IA + barra de 102/125 |
| 34–41 s | 04 Alarma | "Suena hasta que la apagás" · nota chica: "con la app abierta" | Captura de "Alarma anticipada", onda de sonido animada |
| 41–47 s | 04 Emergencias | "160 · ANDE: cortes de luz y cables caídos" | Captura de números de emergencia; el 160 se agranda |
| 47–56 s | 05 Refugios | "Una pata para ellos" · "Tu donación va directo a Dame Una Pata Paraguay" · "Subí tu comprobante y ellos lo confirman" | Diseño amarillo y turquesa con las 4 fotos (img/dup) |
| 56–62 s | 06 Cierre | Ícono + "Gratis para todos." + "Instalala desde climaxpy.pages.dev" · chico: "Complementa a la DMH y a las autoridades, no los reemplaza." | Fondo naranja, círculo que se abre desde el ícono |

Música: pista suave libre de derechos (piano o lo-fi tranquilo), bajando el volumen debajo de la voz.

## Datos de la IA (de `storm-model.json`, rama `ia`, actualizado 2026-12-14)
Pronóstico a 1 día, prueba solo con estaciones de Paraguay, del 3/5/2025 al 24/8/2025: 125 días con tormenta, 102 acertados, 23 sin aviso, 92 falsas alarmas.
El modelo se reentrena: si se actualiza antes de renderizar, se vuelven a sacar los números.

## Texto para ElevenLabs (voz en off, unos 140 palabras)
Sugerencia: modelo Multilingual v2 o v3, voz cálida en español latino, estabilidad ~50 %, velocidad normal.
Los "..." y los saltos de línea marcan pausas.

```
Cuando la tormenta llega de golpe... se corta la luz, las calles se llenan de agua...
y muchos perros y gatos quedan afuera, bajo la lluvia.

Por eso existe CLIMA PY. Te avisa antes... y te ayuda en el momento.

¿Llueve ahora en tu zona? La app junta estaciones, rayos, radar y lo que reportan tus vecinos.

Tiene un pronóstico experimental con inteligencia artificial, que aprendió de años de datos y te dice la probabilidad de tormenta para mañana y pasado.
Y te muestra, con honestidad, cómo le fue en las pruebas.

Si hay alerta, la alarma suena hasta que la apagás.

Y si se corta la luz o ves un cable caído, tenés a mano el ciento sesenta de la ANDE y los demás números de emergencia.

También podés ayudar a los animales rescatados: tu donación va directo a Dame Una Pata Paraguay, y podés subir tu comprobante.

CLIMA PY. Gratis para todos. Instalala desde climaxpy punto pages punto dev.
```
