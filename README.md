# CLIMA PY — v3 (estática, lista para Netlify)

Aplicación meteorológica para Paraguay. 100 % frontend: sin backend, sin base de datos, sin claves.

## Estructura
```
index.html            Estructura de la página
css/app.css           Diseño (glass, 3D, animaciones, responsive, barra inferior móvil)
js/app.js             Controlador: localidad, pronóstico, modelos, búsqueda, GPS, estados
js/api.js             Capa de datos: fetch con timeout, reintentos, validación, deduplicación, caché
js/weather.js         Códigos WMO, íconos SVG animados, formato de horas en la zona de la localidad
js/charts.js          Gráficos SVG (24 h y comparación de modelos), sin bibliotecas
js/space.js           Globo 3D (globe.gl) + animación satelital GOES-19
js/map.js             Mapa Leaflet + radar RainViewer
js/fx.js              Inclinación 3D, apariciones, contador animado, cielo dinámico
js/loader.js          Carga diferida de bibliotecas e imágenes
sw.js                 Service Worker (red primero; nunca guarda respuestas de APIs)
_headers              Seguridad + CSP (sin scripts inline)
netlify.toml          Publica la carpeta tal cual (sin build)
```

## Publicar en Netlify
**Opción A — arrastrar y soltar:** entrá a https://app.netlify.com/drop y soltá la carpeta `clima-py-netlify` completa (la carpeta, no el zip).

**Opción B — sitio existente:** Netlify → tu sitio → *Deploys* → arrastrá la carpeta en “Need to update your site?”.

Después de publicar, en el iPhone abrí el sitio una vez: el Service Worker nuevo (`clima-py-v3`) reemplaza y borra la caché vieja automáticamente. Si tenías la app instalada en la pantalla de inicio y seguís viendo la versión anterior, cerrala del todo y volvé a abrirla (o borrá los datos del sitio en Ajustes › Safari › Avanzado › Datos de sitios web).

## Fuentes de datos
| Uso | Servicio | Tipo | Documentación |
|---|---|---|---|
| Pronóstico actual, 24 h, 7 días | Open-Meteo Forecast API | Pronóstico | https://open-meteo.com/en/docs |
| ECMWF IFS 0.25°, GFS, ICON | Open-Meteo (`models=ecmwf_ifs025`, `gfs_seamless`, `icon_seamless`) | Modelos | https://open-meteo.com/en/docs |
| Búsqueda de localidades | Open-Meteo Geocoding | — | https://open-meteo.com/en/docs/geocoding-api |
| Animación satelital | NOAA/NESDIS STAR, GOES-19 ABI sector `ssa` | **Observación real** | https://www.star.nesdis.noaa.gov/GOES/ |
| Textura del globo | NASA GIBS, `GOES-East_ABI_GeoColor` y `..._Band13_Clean_Infrared` | **Observación real** | https://nasa-gibs.github.io/gibs-api-docs/ |
| Radar de lluvia | RainViewer | **Observación real** (cobertura parcial en PY) | https://www.rainviewer.com/api.html |
| Mapa base | OpenStreetMap + CARTO | — | https://carto.com/attributions |
| Globo 3D / mapa | globe.gl 2.46.2, Leaflet 1.9.4 (unpkg) | Bibliotecas | https://globe.gl · https://leafletjs.com |

El modo “Simulación” del globo muestra nubes ilustrativas y está rotulado como tal.

Open-Meteo gratuito permite 10 000 consultas/día **por IP**. Cada usuario usa su propia IP, pero en redes compartidas (empresas, VPN) el límite puede agotarse: la app lo informa claramente y muestra los últimos datos guardados.

## Pruebas
`tests/e2e.js` (Playwright + Chromium): `node tests/e2e.js <carpeta-capturas>` con un servidor local en el puerto 8099 (`python3 -m http.server 8099` dentro de esta carpeta).

## Plataforma de protección ciudadana — estado por fases
| Fase | Estado | Notas |
|---|---|---|
| 0 · Protección | ✅ | Repositorio Git con etiqueta `v4-restauracion` (versión previa intacta). |
| 1 · Alertas | ✅ | `js/alerts.js` + `css/alerts.css`, módulo aislado. Única integración: evento `climapy:place` emitido por `app.js`. |
| 2 · Mapa ciudadano | ✅ (local) | `js/reports.js`. Los reportes se guardan solo en el dispositivo y se pueden compartir. Son colectivos solo con un servicio de almacenamiento y moderación, que requiere tu autorización. Capa NASA EONET (eventos de los últimos 30 días). |
| 3 · Río PY | ✅ | `js/rivers.js`. Tabla DMH de 31 estaciones (vía proxy de Netlify), serie de 60 días y máximo/mínimo histórico oficial, más un pronóstico de caudal GloFAS (Open-Meteo Flood API, modelo) para 30 días. |
| 4 · Centros de ayuda | ✅ | `js/help.js`. OpenStreetMap/Overpass (directo, o vía `/proxy/overpass`). Red Solidaria solo arma un mensaje para compartir; no guarda nada. |
| 5 · Paraguay en vivo | ✅ | `js/live.js`. Publicaciones DMH, fenómenos METAR observados ahora, EONET y enlaces a los organismos oficiales. |
| 6 · Notificaciones | ✅ (opt-in) | `js/notify.js` + `sw.js`. Avisos del navegador al tener la app abierta, más Periodic Sync solo en Chrome Android. En iOS hace falta instalar la PWA y no hay entrega garantizada. |
| CLIMA PY+ | ✅ | `js/precision.js`. Mezcla ECMWF, GFS e ICON ponderada por el error de cada modelo frente al METAR más cercano (≤ 90 km), con corrección de sesgo que decae en 6 h. Verificación MAE local por dispositivo. Es posprocesamiento propio, no un pronóstico oficial. |

| Lluvia % | ✅ | `js/ensemble.js`. Probabilidad de lluvia (≥1, 10, 25 y 50 mm) con 51 escenarios ECMWF + 31 GEFS (Open-Meteo Ensemble API), más el rango de temperatura máxima. |
| Aire y humo | ✅ | `js/air.js`. AQI (EPA), PM2.5, PM10, aerosoles y CO del modelo CAMS (Copernicus), que incluye el humo de incendios. Es un modelo, no una estación. |
| Campo | ✅ | `js/agro.js`. Helada, ventanas de pulverización, THI del ganado (escala LCI) y balance lluvia − ET0 FAO-56. Criterios publicados en pantalla. |
| Emergencia | ✅ | `js/emergency.js`. Funciona sin conexión: números (911, 132, 141), guías, último pronóstico, alertas y ayuda guardados con su fecha, y "Estoy bien" para compartir. Barra visible sin conexión. |

### Proxies de `_redirects`
DMH (ríos, avisos), aviationweather.gov (METAR) y Overpass no envían CORS. Netlify los reenvía (status 200) sin servidor propio ni claves.

### Fuentes de alertas (verificadas el 13/12/2026)
- **DMH/DINAC (oficial):** `https://www.meteorologia.gov.py/wp-json/wp/v2/` → `publish` (boletines especiales, ríos), `today_weather`, `sigmet`. CORS habilitado. El aviso vigente de `/avisos/` no está en la API: se enlaza.
- **OMM Severe Weather Info Centre:** sin alertas de Paraguay y sin CORS, así que no se usa.
- **Automático:** Open-Meteo, con criterios propios publicados en pantalla, no oficiales. No se estiman tornados, granizo, inundaciones ni sequías.

## Precisión: 5 modelos + calibración automática
- **Modelos** (`js/api.js`): ECMWF IFS, NOAA GFS, DWD ICON, **ECMWF AIFS** (IA) y **GEM** (Canadá). GraphCast queda preparado en el script de calibración pero fuera de la app: el 13/12/2026 Open-Meteo lo devolvía vacío para Paraguay, todos vía Open-Meteo. Los identificadores se verificaron en el código fuente de Open-Meteo.
- **Ajuste por altura** (`js/precision.js`): la temperatura de la estación se lleva a la altura del lugar con 0,65 °C cada 100 m.
- **Calibración horaria** (`.github/workflows/calibracion.yml` + `scripts/calibrate.mjs`): cada hora GitHub Actions compara lo que pronosticó cada modelo (a +6, +12 y +24 h) con los METAR reales y calcula el error medio y el sesgo por modelo y por estación (últimos 45 días). El resultado queda en la rama `data` (`calibration.json`, un solo commit que se reemplaza) y la app lo lee desde raw.githubusercontent.com. CLIMA PY+ resta el sesgo propio de cada modelo en la estación y pondera con el error actual más el histórico. Si el archivo no existe o falla, la app funciona igual que antes.
- **Ejecutarlo a mano:** pestaña Actions → "Calibración CLIMA PY+" → Run workflow.

## v10 — Novedades
- **Rayos en tiempo real**: imágenes GOES-19 GLM (NOAA). Retraso de ~20–25 min, precisión ~±10 km. Avisa si hay rayos a menos de 25 km.
- **Alertas anticipadas (hasta 72 h)** con CAPE/índice de levantamiento, **sonido de alarma** y mensaje detallado. La alarma suena solo con la app abierta (en iPhone hay restricciones).
- **Lluvia por satélite**: capa NASA GIBS IMERG en el mapa (retraso de 4–8 h).
- **Idiomas**: español, guaraní y jopara (traducción inicial, sin revisar). **Modo radio** (lectura en voz alta, voz en español).
- **Salud y clima** (calor, UV, condiciones para mosquitos; orientativo) y **Escuelas** (condiciones por turno; NO es una decisión oficial del MEC).
- **Ranking público de aciertos** de modelos (necesita días para acumular datos).
- **Widget** embebible: `/widget.html?lat=..&lon=..&name=..`.

### Alertas por Telegram (con la app cerrada)
1. Crear un bot con @BotFather y guardar el token.
2. Crear un canal y agregar el bot como administrador.
3. En GitHub → Settings → Secrets → Actions: `TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID` (ej. `@micanal`).
4. Opcional: poner el link del canal en `TELEGRAM_URL` dentro de `js/xutil.js`.

## v11 — Ayuda solidaria con envío a centros + seguridad
- **Red Solidaria**: el mensaje armado se puede mandar directo por WhatsApp a centros verificados (`js/centers.js`): Cruz Roja Paraguaya para donaciones (contactos publicados en cruzroja.org.py) y SEN (línea 24 h, solo llamada) para pedir asistencia. También 911/132/141 y lugares cercanos de OpenStreetMap con WhatsApp cargado (marcados como no verificados). El envío lo hace la persona desde su teléfono.
- Para sumar un centro: botón «Proponelo» → issue en GitHub. Solo se agrega si el contacto está publicado por la propia institución.
- **Seguridad**: Leaflet servido desde el propio sitio (`/vendor/leaflet`), SRI para globe.gl, HSTS, COOP, CSP con `form-action`/`upgrade-insecure-requests`, Permissions-Policy más estricta, limpieza de caracteres de control en los mensajes y `/.well-known/security.txt`.

## v12 — Verificación honesta
- `scripts/verify-alerts.mjs`: cada hora compara las alertas automáticas de tormenta/lluvia con lo observado en 7 aeropuertos de Paraguay (METAR). Publica aciertos, falsas alarmas y tormentas no avisadas en `data/alerts-verify.json`; la app lo muestra en "Ranking".
- Aviso de "dato atrasado" en la verificación (>4 h), en el radar (>45 min) y en contactos de emergencia (>6 meses).
- Textos de notificaciones/alarma corregidos: con la app cerrada no suenan ni llegan.
- Cron con respaldo cada 3 h. `PRUEBAS-CELULAR.md`: lista de pruebas para gente con iPhone/Android.

## Copia en Cloudflare (respaldo sin límite de publicaciones)
https://climaxpy.pages.dev — Cloudflare Pages conectado a GitHub (se publica solo en cada push). Alternativa: un Worker gratis que sirve el mismo sitio, con las mismas cabeceras de seguridad
y un proxy mínimo (solo GET, solo METAR y DMH) en lugar de los rewrites de Netlify. Se genera con:
`node cloudflare/build-worker.mjs <carpeta-del-sitio> worker.js` y `wrangler deploy`.

## Alarmas Web Push (con la app cerrada)
- Servidor mínimo: `cloudflare/push/` (Worker `climapy-push`, plan gratis). Guarda en Cloudflare KV solo la dirección
  técnica de push de cada navegador y su ciudad más cercana (sin cuentas ni datos personales).
- Cada 5 minutos revisa boletines especiales de la DMH y alertas automáticas de nivel Peligro (mismas reglas que la app)
  para 16 ciudades, y envía solo lo nuevo. Cifrado RFC 8291 + VAPID, sin dependencias.
- La clave privada VAPID es un secreto del Worker (`wrangler secret put VAPID_JWK`), nunca en el repositorio.
- Sirena de la app: sirena antiaérea grave generada con Web Audio (sin archivos de terceros).

## Calibración para Paraguay (v19)
- Observaciones: aeropuertos (METAR) + **~50 estaciones automáticas de la DMH** (`meteorologia.gov.py/emas/data.json`).
- Calibración por modelo, estación y **franja horaria** (madrugada/mañana/tarde/noche); CLIMA PY+ aplica ese sesgo y
  pondera los modelos por su error histórico. Muestra "en esta zona solemos errar ±X °C" cuando hay historia suficiente.
- Verificación de alertas: tormenta = rayos del satélite GOES-19 (GLM) a ≤ 20 km o TS en METAR; lluvia = METAR o EMAs DMH.
- Respaldo del horario: el Worker `climapy-push` lanza la calibración cada hora si tiene el secreto `GH_TOKEN`.

## v20 · Estaciones en vivo, alarmas a medida, rayos push, estado de fuentes

- **Estaciones DMH en vivo** (`js/stations.js`): mapa con la temperatura real de cada estación automática, «¿Está lloviendo ahora cerca?» (pluviómetros ≤30 km) y récords (ahora mismo + máxima/mínima del día en `today.json`, según lecturas horarias).
- **Alarmas a medida**: elegir tipos (oficial siempre, rayos, tormenta, lluvia, viento, calor, frío) y horario de silencio; en silencio llegan sin sonido, salvo avisos oficiales DMH y rayos cerca.
- **Rayos con la app cerrada**: `.github/workflows/rayos.yml` + `scripts/rayos.mjs` leen el satélite GOES-19 (GLM) cada ~10 min (lo dispara el Worker) y publican la rama `rayos`; el Worker avisa a las 16 ciudades. Demora real: ~25–35 min desde el rayo.
- **¿Qué tan bien acertamos?**: error típico por estación, explicado simple.
- **Estado de las fuentes** (`js/status.js`): comprobación en vivo de cada fuente, latencia, antigüedad del dato y desde cuándo falla.
- **Imagen del día** (`js/share.js`): se dibuja en el teléfono y se comparte por WhatsApp/Facebook o se descarga.
- **Prueba diaria** (`.github/workflows/smoke.yml` + `tests/smoke.mjs`): prueba la página publicada y abre un issue si algo falla.

## v21 · Páginas (pestañas)

- `js/tabs.js`: las secciones se agrupan en 5 pestañas (Inicio, Alertas, Mapas, Ayuda, Más) con accesos rápidos arriba de cada una. Sigue siendo una sola página: cambia al instante, funciona sin conexión y cada sección conserva su link (`#rayos`, `#rios`…). Lo que está oculto no descarga datos hasta abrirse. Si el módulo falla, se ve todo como antes.
- Mapas Leaflet: no se animan mientras su pestaña está oculta (evita errores con tamaño 0).

## v24 · Animales y donaciones

- **Ayuda para animales** (`js/animals.js`, pestaña Ayuda): aviso de mascota perdida/encontrada/herida que arma el mensaje para WhatsApp (al rescatista verificado en `ANIMAL_RESCUE` de `js/centers.js`, o a grupos), veterinarias cercanas (OpenStreetMap `amenity=veterinary`) y cuidados según el clima, destacando el que coincide con una alerta activa.
- **Apoyá CLIMA PY** (`js/donate.js`, pestaña Más): tres destinos (precisión, gente afectada, refugios de animales), montos sugeridos u otro monto, alias con botón «Copiar» y concepto sugerido. No procesa pagos.

## v25 · ¿Llueve ahora en tu zona?
Tarjeta en Inicio (#llueve) que combina fuentes etiquetadas: estaciones DMH ≤25 km (medido), rayos GOES-19 (satélite), radar RainViewer solo donde hay cobertura (la mayor parte de PY no tiene), Open-Meteo (estimado) y reportes anónimos de usuarios (Worker `/lluvia`, celdas ~11 km, 1 h, sin datos personales; no verificados).

## v27–28 · Pronóstico IA (experimental)
`scripts/ia-train.mjs` (workflow `ia.yml`, cada lunes) entrena una corrección estadística (MOS, regresión ridge por estación y anticipación 0–2 días) con mediciones de 18 estaciones de Paraguay (NOAA global-hourly, espejo AWS) y pronósticos archivados de Open-Meteo (Historical Forecast y Previous Runs) desde 2022; lluvia: calibración de frecuencias cada 6 h. Prueba con el último 20 % de cada serie, que no se usa para entrenar; los modelos que no mejoran quedan `use:false`. Resultado en la rama `ia` (`ia-model.json`); `js/ia.js` lo aplica al pronóstico actual y lo ajusta con la estación DMH más cercana.
