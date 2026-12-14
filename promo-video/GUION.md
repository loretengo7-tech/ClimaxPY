# CLIMA PY · Video promocional v2 (versión 3D, borrador para aprobar)

Formato: 1080x1920, unos 75 s, 30 fps.
Estilo 3D: escenas hechas con Three.js, con iluminación, sombras suaves y reflejos. Un gatito y un perrito animados en 3D acompañan todo el video: mueven la cola y la cabeza y saltan.
Paleta nueva: noche violeta #1B1440, amarillo sol #FFC94A, turquesa #2EC4B6, celeste #7FD6FF, rosa #FF7AA8 y crema #FFF6E6.
Tipografía: Fredoka (títulos redondeados) y Nunito (textos).
Transiciones: movimientos de cámara 3D (travelling, órbita, zoom a través de la pantalla del celular), en lugar de cortes 2D.
Posprocesado: bloom (brillo suave), viñeta, grano fino, corrección de color y desenfoque de movimiento leve. Al final hago un control de calidad cuadro por cuadro: sin parpadeos, sin cuadros negros, texto dentro del área segura de TikTok/Reels y audio sin saturar (-14 LUFS).

| Tiempo | Escena | En pantalla | Visual 3D |
|---|---|---|---|
| 0–7 s | Tormenta | "Cuando la tormenta llega de golpe…" | Noche con lluvia 3D y relámpagos. El gatito y el perrito, mojados, se refugian bajo un paraguas amarillo |
| 7–13 s | Lo que pasa | "Se corta la luz" · "Las calles se inundan" · "Muchos animales quedan afuera" | Un farol que parpadea y se apaga, charcos que crecen. Los animalitos miran hacia la cámara |
| 13–19 s | La solución | "CLIMA PY: te avisa antes y te ayuda en el momento" | Un relámpago ilumina la escena y aparece el ícono 3D girando. Sale el sol y la lluvia para |
| 19–28 s | ¿Llueve ahora? | "¿Llueve ahora en tu zona?" + 4 fichas 3D: Estaciones · Rayos · Radar · Vecinos | Celular 3D con la captura de Inicio. Las fichas orbitan alrededor y el gatito mira el celular |
| 28–40 s | Pronóstico IA | "Pronóstico IA (experimental)" · "Probabilidad de tormenta para mañana y pasado" · "En pruebas: detectó 102 de 125 días con tormenta" · "También dio 92 falsas alarmas" · "Pruebas, no garantía" | La cámara se acerca a la captura de la IA y aparecen barras 3D con 102/125 |
| 40–47 s | Alarma | "Suena hasta que la apagás" · nota: "con la app abierta" | Celular vibrando con ondas de sonido 3D; el perrito para las orejas |
| 47–54 s | Emergencias | "160 · ANDE: cortes de luz y cables caídos" + "y los demás números de emergencia" | El "160" sale de la captura como número 3D grande |
| 54–66 s | Refugios | "Una pata para ellos" · "Tu donación va directo a Dame Una Pata Paraguay" · "Subís tu comprobante y la organización lo confirma" | Fondo amarillo y turquesa. **Las 4 fotos reales** de img/dup flotan como tarjetas 3D alrededor del celular mientras la voz habla de los rescatados |
| 66–75 s | Cierre | Ícono 3D + "Gratis para todos" + "climaxpy.pages.dev" · chico: "Complementa a la DMH y a las autoridades, no los reemplaza" | Día soleado con confeti. El gatito y el perrito saltan contentos |

Música: pista suave libre de derechos (piano o lo-fi tranquilo), que arranca tensa en la tormenta y se aclara con la solución. Se agacha debajo de la voz (ducking).

## Datos de la IA (de `storm-model.json`, rama `ia`, actualizado 2026-12-14)
Pronóstico a 1 día, prueba solo con estaciones de Paraguay, del 3/5/2025 al 24/8/2025: 125 días con tormenta, 102 detectados, 23 sin aviso y 92 falsas alarmas. Antes de renderizar vuelvo a sacar los números.

## Texto para ElevenLabs (unas 190 palabras, ~72 s)
Sugerencia: Multilingual v2 o v3, voz cálida en español latino, estabilidad ~50 %, velocidad 1.0.
Los "..." y los saltos de línea marcan pausas. Si dura más de 75 s, subí la velocidad a 1.05.

```
Cuando la tormenta llega de golpe... todo cambia en minutos.

Se corta la luz. Las calles se llenan de agua.
Hay familias que pierden sus cosas...
y muchos perros y gatos quedan afuera, solos, bajo la lluvia.

Por eso existe CLIMA PY.
Te avisa antes... y te ayuda en el momento.

¿Llueve ahora en tu zona?
La app junta estaciones, rayos, radar... y lo que reportan tus vecinos.

Tiene un pronóstico experimental con inteligencia artificial, que aprendió de años de datos,
y te dice la probabilidad de tormenta para mañana y pasado.
Y te muestra, con honestidad, cómo le fue en las pruebas: aciertos... y también errores.

Si hay una alerta, la alarma suena hasta que la apagás.

Si se corta la luz o ves un cable caído, tenés a mano el ciento sesenta de la ANDE,
y los demás números de emergencia.

Y si querés dar una mano... podés ayudar a los animales rescatados.
Tu donación va directo a Dame Una Pata Paraguay,
y subís tu comprobante para que la organización lo confirme.

CLIMA PY. Gratis para todos.
Instalala desde climaxpy punto pages punto dev.
```
