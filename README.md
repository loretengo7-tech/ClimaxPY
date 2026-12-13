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
| 2 · Mapa ciudadano | Pendiente | Requiere un servicio externo que almacene reportes y una moderación real. Sin eso, solo una demo rotulada. |
| 3 · Río PY | Pendiente | La DMH publica a diario el "Boletín Diario de Altura de Ríos" (PDF) en su API. Falta ubicar datos numéricos abiertos de estaciones. |
| 4 · Centros de ayuda | Pendiente | Candidato: OpenStreetMap/Overpass (hospitales, bomberos, policía), mostrando la fecha de cada dato. |
| 5 · Paraguay en vivo | Pendiente | Falta verificar fuentes oficiales abiertas (ANDE, ESSAP, MOPC). |
| 6 · Notificaciones | Pendiente | Web Push en iOS necesita una PWA instalada y un servidor de envío. Hoy: aviso dentro de la app + compartir. |

### Fuentes de alertas (verificadas el 13/12/2026)
- **DMH/DINAC (oficial):** `https://www.meteorologia.gov.py/wp-json/wp/v2/` → `publish` (boletines especiales, ríos), `today_weather`, `sigmet`. CORS habilitado. El aviso vigente de `/avisos/` no está en la API: se enlaza.
- **OMM Severe Weather Info Centre:** sin alertas de Paraguay y sin CORS, así que no se usa.
- **Automático:** Open-Meteo, con criterios propios publicados en pantalla, no oficiales. No se estiman tornados, granizo, inundaciones ni sequías.
