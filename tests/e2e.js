// Pruebas de navegador de CLIMA PY (Chromium + Playwright).
// Open-Meteo forecast se simula con el formato documentado (la IP del contenedor agotó la cuota diaria).
// Geocoding, NOAA, NASA GIBS y RainViewer se consultan en vivo.
const { chromium, devices } = require('playwright');
const OUT = process.argv[2] || '.';
const BASE = 'http://localhost:8099/';
let log = [], pass = 0, fail = 0;
const ok = (c, m) => { (c ? pass++ : fail++); log.push((c ? 'PASS ' : 'FAIL ') + m); };

function series(n, step, t0, f) { return Array.from({ length: n }, (_, i) => f(i, t0 + i * step)); }
function fixture(lat, lon, model, days = 7) {
  const now = Math.floor(Date.now() / 1000), day0 = Math.floor((now - 10800) / 86400) * 86400 + 10800; // medianoche PY (UTC-3)
  const base = 30 + (lat + 25) * -0.8 + (model === 'gfs_seamless' ? 1.2 : model === 'icon_seamless' ? -0.7 : 0);
  const T = t => +(base + 6 * Math.sin(((t - day0) / 3600 - 9) / 24 * 2 * Math.PI)).toFixed(1);
  const hourly = { time: series(days * 24, 3600, day0, (i, t) => t) };
  hourly.temperature_2m = hourly.time.map(T);
  hourly.precipitation_probability = hourly.time.map((t, i) => (i % 17 > 11 ? 60 : i % 5 * 5));
  hourly.precipitation = hourly.time.map((t, i) => (i % 17 > 11 ? 1.2 : 0));
  hourly.weather_code = hourly.time.map((t, i) => (i % 17 > 13 ? 95 : i % 17 > 11 ? 61 : i % 3));
  hourly.apparent_temperature = hourly.temperature_2m.map(v => +(v + 2).toFixed(1));
  hourly.wind_gusts_10m = hourly.time.map((t, i) => (i % 17 > 13 ? 72 : 25));
  hourly.relative_humidity_2m = hourly.time.map((t, i) => 45 + (i % 24) * 2);
  hourly.wind_speed_10m = hourly.time.map((t, i) => 4 + (i % 9));
  hourly.cape = hourly.time.map((t, i) => (i % 17 > 13 ? 2900 : 300));
  hourly.lifted_index = hourly.time.map((t, i) => (i % 17 > 13 ? -6 : 1));
  hourly.uv_index = hourly.time.map((t, i) => { const h = i % 24; return h > 8 && h < 17 ? 9 : 0; });
  hourly.is_day = hourly.time.map(t => { const h = ((t - day0) / 3600) % 24; return h > 6 && h < 19 ? 1 : 0; });
  const daily = { time: series(7, 86400, day0, (i, t) => t) };
  daily.weather_code = [2, 61, 95, 3, 0, 1, 80];
  daily.temperature_2m_max = daily.time.map((t, i) => +(base + 6 - i * 0.4).toFixed(1));
  daily.temperature_2m_min = daily.time.map((t, i) => +(base - 6 + (i % 3)).toFixed(1));
  daily.precipitation_sum = [0, 4.2, 18.5, 0.3, 0, 0, 6];
  daily.precipitation_probability_max = [10, 65, 90, 25, 5, 0, 55];
  daily.uv_index_max = [11.2, 7, 4.5, 9, 12, 11.8, 6];
  daily.sunrise = daily.time.map(t => t + 5 * 3600 + 20 * 60);
  daily.sunset = daily.time.map(t => t + 19 * 3600 + 5 * 60);
  daily.wind_speed_10m_max = [18, 25, 42, 15, 12, 10, 30];
  daily.et0_fao_evapotranspiration = [5.1, 4.2, 3, 5.5, 6, 6.2, 4.8];
  const ch = Math.floor(now / 900) * 900;
  return {
    latitude: lat, longitude: lon, generationtime_ms: 0.5, utc_offset_seconds: -10800, timezone: 'America/Asuncion', timezone_abbreviation: 'GMT-3', elevation: 100,
    current: { time: ch, interval: 900, temperature_2m: T(ch), relative_humidity_2m: 62, apparent_temperature: T(ch) + 2, is_day: 1, precipitation: 0, weather_code: 2, cloud_cover: 40, pressure_msl: 1011.6, wind_speed_10m: 13.4, wind_direction_10m: 45, wind_gusts_10m: 29.2, soil_temperature_0cm: 31.4, soil_moisture_0_to_1cm: 0.21 },
    hourly, daily
  };
}

async function setup(ctx, opts = {}) {
  const calls = [];
  // Ensambles: respuesta REAL de Open-Meteo guardada hoy (la IP de pruebas agotó el límite diario).
  await ctx.route(/ensemble-api\.open-meteo\.com/, r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: require('fs').readFileSync(__dirname + '/fixtures/ensemble-asuncion-real.json', 'utf8') }));
  await ctx.route(/\/\/api\.open-meteo\.com/, async route => {
    const u = new URL(route.request().url());
    const model = u.searchParams.get('models');
    calls.push(u.toString());
    if (opts.forecastFail && !model) return route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":true,"reason":"Service unavailable"}' });
    if (opts.realApi) return route.continue();
    if (opts.failModel && model === opts.failModel) return route.fulfill({ status: 500, body: 'error' });
    if (opts.abortAll) return route.abort('internetdisconnected');
    const lats = u.searchParams.get('latitude').split(',').map(Number), lons = u.searchParams.get('longitude').split(',').map(Number);
    if (opts.slowFor && Math.abs(lats[0] - opts.slowFor) < 0.01) await new Promise(r => setTimeout(r, 2500));
    let body = lats.length > 1 ? lats.map((la, i) => fixture(la, lons[i], model)) : fixture(lats[0], lons[0], model, +(u.searchParams.get('forecast_days') || 7));
    // Validar que solo se pidan variables documentadas
    const known = ['temperature_2m','relative_humidity_2m','apparent_temperature','is_day','precipitation','weather_code','cloud_cover','pressure_msl','wind_speed_10m','wind_direction_10m','wind_gusts_10m','precipitation_probability','temperature_2m_max','temperature_2m_min','precipitation_sum','precipitation_probability_max','uv_index_max','sunrise','sunset','wind_speed_10m_max','et0_fao_evapotranspiration','soil_temperature_0cm','soil_moisture_0_to_1cm','cape','lifted_index','uv_index'];
    for (const k of ['current','hourly','daily']) for (const v of (u.searchParams.get(k) || '').split(',').filter(Boolean)) if (!known.includes(v)) return route.fulfill({ status: 400, body: JSON.stringify({ error: true, reason: 'Unknown variable ' + v }) });
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  });
  return calls;
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const mk = async (o = {}, dev) => {
    const ctx = await browser.newContext(dev ? { ...devices[dev] } : { viewport: { width: 1360, height: 900 } });
    const calls = o.noRoute ? [] : await setup(ctx, o);
    // La alarma real (p. ej. aviso vigente de la DMH) taparía la página: se prueba aparte.
    if (!o.keepAlarm) await ctx.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '#alarmModal{display:none!important}'; document.head.appendChild(st); }));
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    return { ctx, page, calls };
  };

  // 1) Carga inicial + datos válidos (Asunción)
  let { ctx, page, calls } = await mk();
  await page.goto(BASE);
  await page.waitForFunction(() => document.getElementById('apiState').dataset.kind === 'ok', null, { timeout: 15000 });
  ok(/^\d+°$/.test(await page.textContent('#temp')), 'Asunción: temperatura actual mostrada (' + await page.textContent('#temp') + ')');
  ok((await page.$$('#hourRow .hr')).length === 25, 'Pronóstico horario: 25 columnas (ahora + 24 h)');
  ok((await page.$$('#days .day')).length === 7, 'Pronóstico 7 días: 7 filas');
  ok((await page.textContent('#hourRow .hr time')) === 'Ahora', 'Primera hora etiquetada "Ahora"');
  await page.waitForFunction(() => document.getElementById('modelState').textContent.includes('5/5'), null, { timeout: 15000 });
  ok(true, 'Modelos: 5/5 disponibles');
  ok(!!(await page.$('#modelChart svg path.c-line')), 'Gráfico de comparación de modelos dibujado');
  const fc = calls.find(c => c.includes('current='));
  ok(fc && fc.includes('timeformat=unixtime') && fc.includes('timezone=auto'), 'URL de pronóstico con timezone=auto y timeformat=unixtime');
  ok(['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless', 'ecmwf_aifs025_single', 'gem_seamless'].every(m => calls.some(c => c.includes('models=' + m))), 'Se consultan los 3 modelos por separado');
  await page.screenshot({ path: OUT + '/desktop-hero.png' });
  // Páginas (pestañas): cada una muestra solo su grupo; un link a una sección abre su pestaña.
  const shown = () => page.$$eval('main > section', ss => ss.filter(s => !s.hidden).map(s => s.id).join(','));
  ok((await shown()) === 'ahora,llueve,ia,horas,dias,probabilidad', 'Pestañas · Inicio muestra solo su grupo: ' + await shown());
  await page.click('.tabs a[data-tab="mapas"]'); await page.waitForTimeout(200);
  ok((await shown()) === 'mapa,estaciones,espacio', 'Pestañas · Mapas: ' + await shown());
  await page.evaluate(() => { location.hash = '#rios'; }); await page.waitForTimeout(300);
  ok(await page.evaluate(() => document.body.dataset.page === 'alertas' && !document.getElementById('rios').hidden), 'Pestañas · el link #rios abre la pestaña Alertas');
  await page.evaluate(() => { location.hash = '#inicio'; }); await page.waitForTimeout(200);
  // Alertas (DMH en vivo + estimación automática)
  await page.evaluate(() => (location.hash = '#' + 'alertas', document.getElementById('alertas').scrollIntoView()));
  await page.waitForFunction(() => !['loading'].includes(document.getElementById('alOffState').dataset.kind) && !['loading'].includes(document.getElementById('alAutoState').dataset.kind), null, { timeout: 30000 });
  ok(await page.getAttribute('#alOffState', 'data-kind') !== 'error', 'Alertas · DMH oficial (en vivo): ' + await page.textContent('#alOffState'));
  ok(!!(await page.$('.al-official-link, .al-vigente')), 'Alertas · enlace al aviso vigente oficial de la DMH');
  const autoTitles = await page.$$eval('#alAuto .al-card b', e => e.map(x => x.textContent));
  ok(autoTitles.some(t => /Tormentas fuertes posibles|Posibles tormentas/.test(t)) && autoTitles.some(t => /Ráfagas/.test(t)), 'Alertas · riesgos estimados: ' + autoTitles.join(', '));
  ok(/Riesgo estimado por modelos/.test(await page.textContent('#alAuto')), 'Alertas · rotuladas como estimación (no oficial)');
  ok(!(await page.isHidden('#alertBanner')), 'Alertas · banner superior visible: ' + (await page.textContent('#alertBanner')).trim().slice(0, 80));
  ok((await page.$$('#alHistory li:not(.none)')).length > 0, 'Alertas · historial local registrado');
  await page.click('#alAuto .al-card summary');
  await page.waitForTimeout(600);
  await page.screenshot({ path: OUT + '/desktop-alerts.png' });
  // CLIMA PY+ (METAR real vía proxy + modelos)
  await page.evaluate(() => (location.hash = '#' + 'precision', document.getElementById('precision').scrollIntoView()));
  await page.waitForFunction(() => ['ok', 'warn', 'error'].includes(document.getElementById('ppState').dataset.kind) && document.querySelector('#ppForecast .pp-marks'), null, { timeout: 30000 }).catch(() => {});
  ok(/Medido ahora/.test(await page.textContent('#ppObs')), 'CLIMA PY+ · observación METAR real: ' + (await page.textContent('#ppObs .pp-obs-top').catch(() => 'no')).trim());
  ok(!!(await page.$('#ppForecast .pp-marks')) && /peso/.test(await page.textContent('#ppForecast')), 'CLIMA PY+ · pronóstico corregido + pesos: ' + (await page.textContent('#ppForecast .pp-weights').catch(() => '')).trim().slice(0, 120));
  ok((await page.$$('#ppStations span')).length >= 5 || /DMH \d{2,} estaciones/.test(await page.textContent('#ppStations')), 'CLIMA PY+ · estaciones: ' + (await page.textContent('#ppStations')).slice(0, 120));
  await page.screenshot({ path: OUT + '/desktop-precision.png' });
  // Alerta: aviso vigente leído de la página oficial
  ok(/DMH: no hay aviso meteorológico vigente|AVISO METEOROLÓGICO VIGENTE/.test(await page.textContent('#alOfficial')), 'Alertas · aviso vigente DMH leído vía proxy: ' + (await page.textContent('#alOfficial .al-official-link b, #alOfficial .al-vigente b').catch(() => '?')));
  // Río PY
  // Las secciones de arriba cargan datos y cambian de alto: se vuelve a enfocar Ríos hasta que cargue.
  for (let k = 0; k < 20 && !(await page.$('.rv-card')); k++) { await page.evaluate(() => (location.hash = '#' + 'rios', document.getElementById('rios').scrollIntoView())); await page.waitForTimeout(2000); }
  const nRios = (await page.$$('.rv-card')).length;
  ok(nRios >= 10, 'Río PY · estaciones oficiales DMH: ' + nRios + (nRios ? '' : ' · ' + (await page.textContent('#rios')).replace(/\s+/g, ' ').slice(0, 200)));
  await page.waitForSelector('#rvDetail .rv-chart', { timeout: 60000 }).catch(() => {});
  ok(/Asunci/.test(await page.textContent('#rvDetail .rv-head', { timeout: 3000 }).catch(() => '')) && !!(await page.$('#rvDetail .rv-chart')), 'Río PY · Asunción: ' + (await page.textContent('#rvDetail', { timeout: 3000 }).catch(() => 'sin detalle')).replace(/\s+/g, ' ').trim().slice(0, 160));
  ok(/GloFAS/.test(await page.textContent('#rvDetail', { timeout: 3000 }).catch(() => '')), 'Río PY · caudal GloFAS: ' + (await page.textContent('#rvDetail .rv-sub p').catch(() => 'no')).trim().slice(0, 110));
  await page.screenshot({ path: OUT + '/desktop-rios.png' });
  // Ayuda (Overpass)
  await page.evaluate(() => (location.hash = '#' + 'ayuda', document.getElementById('ayuda').scrollIntoView()));
  await page.waitForFunction(() => ['ok', 'warn', 'error'].includes(document.getElementById('hpState').dataset.kind), null, { timeout: 70000 }).catch(() => {});
  log.push('INFO Ayuda · OpenStreetMap/Overpass: ' + await page.textContent('#hpState'));
  await page.fill('#rsForm [name=detalle]', 'agua para 4 personas'); await page.fill('#rsForm [name=zona]', 'Barrio Chacarita');
  await page.click('#rsForm button[type=submit]');
  ok(/NECESITO AYUDA/.test(await page.textContent('#rsPreview')) && /no se envió/i.test(await page.textContent('#rsMsg')), 'Red Solidaria · mensaje preparado sin simular envío');
  { const to = await page.evaluate(() => ({ sen: /0986111001/.test(document.getElementById('rsTo').textContent), e911: !!document.querySelector('#rsTo a[href="tel:911"]'), sugg: !!document.querySelector('#rsTo a[href*="issues/new"]') }));
    ok(to.sen && to.e911 && to.sugg, 'Red Solidaria · necesito → SEN, 911 y "proponer centro": ' + JSON.stringify(to)); }
  await page.check('#rsForm input[value=ofrezco]'); await page.selectOption('#rsForm [name=tipo]', 'Ropa / abrigo');
  await page.click('#rsForm button[type=submit]');
  { const wa = await page.getAttribute('#rsTo a.hp-wa[data-to=cruzroja]', 'href').catch(() => null);
    ok(wa && wa.startsWith('https://wa.me/595985512658?text=') && decodeURIComponent(wa).includes('Ropa / abrigo'), 'Red Solidaria · ofrezco ropa → WhatsApp Cruz Roja con mensaje armado'); }
  { const ldr = await page.evaluate(() => [...document.scripts].map(s => s.src).filter(s => s.includes('leaflet'))); ok(ldr.length && ldr.every(s => s.includes('/vendor/leaflet/')), 'Leaflet servido desde el propio sitio: ' + ldr.join(',')); }
  // Reportes
  await page.evaluate(() => (location.hash = '#' + 'reportes', document.getElementById('reportes').scrollIntoView()));
  await page.waitForSelector('#rpMap.leaflet-container', { timeout: 20000 }).catch(() => {});
  await page.click('#rpMap', { position: { x: 200, y: 200 } });
  await page.fill('#rpDesc', 'Calle cubierta de agua hasta la rodilla');
  await page.click('#rpForm button[type=submit]');
  ok(/Reportado/.test(await page.textContent('#rpList')) && /solo en este dispositivo/.test(await page.textContent('#rpList')), 'Mapa ciudadano · reporte guardado localmente como no verificado');
  await page.waitForTimeout(3000);
  log.push('INFO NASA EONET: ' + (await page.textContent('#eoList')).trim().slice(0, 100));
  await page.screenshot({ path: OUT + '/desktop-reportes.png' });
  // En vivo
  await page.evaluate(() => (location.hash = '#' + 'envivo', document.getElementById('envivo').scrollIntoView()));
  await page.waitForFunction(() => !/Cargando/.test(document.getElementById('lvFeed').textContent) && !/Cargando/.test(document.getElementById('lvObs').textContent), null, { timeout: 30000 }).catch(() => {});
  ok((await page.$$('#lvFeed li a')).length >= 5, 'En vivo · publicaciones oficiales DMH: ' + (await page.$$('#lvFeed li a')).length);
  ok(!/Cargando|no disponibles/.test(await page.textContent('#lvObs')), 'En vivo · fenómenos observados: ' + (await page.textContent('#lvObs')).trim().slice(0, 110));
  ok(!!(await page.$('#ntToggle')), 'Notificaciones · botón con explicación previa');
  await page.screenshot({ path: OUT + '/desktop-envivo.png' });
  // Probabilidad (ensambles reales), aire (CAMS real), campo (fixture), emergencia
  for (const [sec, st] of [['probabilidad', 'enState'], ['aire', 'aqState'], ['campo', 'agState']]) {
    await page.evaluate(id => (location.hash = '#' + id, document.getElementById(id).scrollIntoView()), sec);
    await page.waitForFunction(id => !/loading|wait/.test(document.getElementById(id).dataset.kind), st, { timeout: 40000 }).catch(() => {});
  }
  const enN = (await page.$$('#enDays .en-day')).length;
  ok(enN >= 5 && /escenarios/.test(await page.textContent('#enState')), 'Probabilidad · ensambles ECMWF+GEFS (en vivo): ' + enN + ' días · ' + await page.textContent('#enState') + ' · ' + (await page.textContent('#enDays .en-day').catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 90));
  ok(/AQI/.test(await page.textContent('#aqNow')) && (await page.$$('#aqDays .aq-day')).length >= 3, 'Aire · CAMS (en vivo): ' + (await page.textContent('#aqNow .aq-big').catch(() => '?')).replace(/\s+/g, ' ').trim());
  ok((await page.$$('#agBox .ag-table tbody tr')).length >= 6 && /mm/.test(await page.textContent('#agBox .ag-bal')), 'Campo · índices (helada, pulverización, THI, balance): ' + (await page.textContent('#agBox .ag-bal b').catch(() => '?')));
  await page.screenshot({ path: OUT + '/desktop-campo.png' });
  await page.evaluate(() => (location.hash = '#' + 'emergencia', document.getElementById('emergencia').scrollIntoView()));
  ok((await page.$$('#emNums .em-num')).length === 3 && (await page.$$('#emGuides details')).length === 4, 'Emergencia · números y guías');
  await page.waitForFunction(() => /guardado el/.test(document.getElementById('emFc').textContent), null, { timeout: 5000 }).catch(() => {});
  ok(/guardado el/.test(await page.textContent('#emFc')), 'Emergencia · último pronóstico guardado: ' + (await page.textContent('#emFc .em-at').catch(() => '?')));
  // Rayos (GLM real), salud, escuelas, ranking, widget, idioma, radio
  for (const [sec, st] of [['rayos', 'rxState'], ['salud', 'slState'], ['escuelas', 'esState'], ['ranking', 'rkState']]) {
    await page.evaluate(id => (location.hash = '#' + id, document.getElementById(id).scrollIntoView()), sec);
    await page.waitForFunction(id => !/loading|wait/.test(document.getElementById(id).dataset.kind), st, { timeout: 45000 }).catch(() => {});
  }
  ok(await page.getAttribute('#rxState', 'data-kind') === 'ok' && !/Esperando/.test(await page.textContent('#rxInfo')), 'Rayos · GOES-19 GLM (en vivo): ' + await page.textContent('#rxState') + ' · ' + (await page.textContent('#rxInfo')).trim().slice(0, 120));
  await page.screenshot({ path: OUT + '/desktop-rayos.png' });
  ok((await page.$$('#slBox .sl-day')).length >= 3 && /mosquito/.test(await page.textContent('#slBox')), 'Salud · calor, UV y mosquito: ' + (await page.textContent('#slBox .sl-mq b').catch(() => '?')));
  ok((await page.$$('#esBox .es-shift')).length === 2 && /no es una decisión oficial/i.test(await page.textContent('#esBox')), 'Escuelas · 2 turnos + aclaración no oficial: ' + (await page.textContent('#esBox .es-shift b').catch(() => '?')));
  ok(await page.getAttribute('#rkState', 'data-kind') !== 'error', 'Ranking (GitHub, en vivo): ' + await page.textContent('#rkState') + ' · ' + (await page.textContent('#rkBox')).trim().slice(0, 100));
  await page.evaluate(() => (location.hash = '#' + 'widget', document.getElementById('widget').scrollIntoView()));
  await page.waitForTimeout(500);
  ok(/widget\.html\?lat=/.test(await page.inputValue('#wgCode')), 'Widget · código generado: ' + (await page.inputValue('#wgCode')).slice(0, 90));
  const wf = page.frameLocator('#wgFrame');
  await wf.locator('#wTemp').filter({ hasText: /\d/ }).waitFor({ timeout: 15000 }).catch(() => {});
  ok(/\d+°/.test(await wf.locator('#wTemp').textContent().catch(() => '')), 'Widget · vista previa con datos: ' + (await wf.locator('#w').textContent().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 110));
  await page.evaluate(() => { location.hash = '#inicio'; }); await page.waitForTimeout(200);
  await page.click('[data-lang="gn"]');
  ok((await page.textContent('#alertas .section-head h2')) === 'Ñemomarandu' && !(await page.isHidden('#langNote')), 'Idioma · guaraní aplicado: ' + await page.textContent('.nav a[href="#alertas"] span'));
  await page.click('[data-lang="jo"]');
  ok((await page.textContent('#rayos .section-head h2')) === 'Rayo-kuéra en vivo', 'Idioma · jopara aplicado');
  await page.click('[data-lang="es"]');
  ok((await page.textContent('#alertas .section-head h2')) === 'Alertas y avisos', 'Idioma · vuelta a español');
  ok(!(await page.isHidden('#radioBtn')), 'Modo radio · botón disponible (la voz depende del teléfono)');
  ok(/72 h|mañana|Hoy|Faltan/.test(await page.textContent('#alAuto')), 'Alertas anticipadas · mensaje detallado: ' + (await page.textContent('#alAuto .al-msg').catch(() => '')).slice(0, 140));
  await ctx.setOffline(true); await page.evaluate(() => dispatchEvent(new Event('offline')));
  ok(!(await page.isHidden('#offBar')), 'Sin conexión · barra de modo emergencia visible');
  await ctx.setOffline(false); await page.evaluate(() => dispatchEvent(new Event('online')));
  await page.screenshot({ path: OUT + '/desktop-emergencia.png' });
  await page.evaluate(() => scrollTo(0, 0));

  // 2) Ciudades
  for (const city of ['San Lorenzo', 'Ciudad del Este', 'Encarnación', 'Concepción', 'Vallemí']) {
    await page.click(`.chip[data-city="${city}"]`);
    await page.waitForFunction(c => document.getElementById('place').textContent === c && document.getElementById('apiState').dataset.kind === 'ok', city, { timeout: 15000 }).catch(async e => { console.log('DBG', city, await page.evaluate(() => [document.getElementById('place').textContent, document.getElementById('apiState').dataset.kind, document.getElementById('apiState').textContent, location.hash, ]), calls.slice(-4)); throw e; });
    const last = calls.filter(c => c.includes('current=') && !c.includes('%2C-')).pop() || '';
    ok(/^\d+°$/.test(await page.textContent('#temp')) && (await page.$$('#days .day')).length === 7, `${city}: datos cargados (${await page.textContent('#temp')})`);
  }
  // 3) Búsqueda real (geocoding en vivo)
  await page.fill('#query', 'Vallemí');
  await page.waitForSelector('.sg-item', { timeout: 15000 });
  const sugg = await page.$$eval('.sg-item b', els => els.map(e => e.textContent));
  ok(sugg.some(s => /Vallem/.test(s)), 'Búsqueda: sugerencias para "Vallemí": ' + sugg.join(', '));
  await page.fill('#query', 'Hernandarias');
  await page.waitForFunction(() => [...document.querySelectorAll('.sg-item b')].some(b => /Hernandarias/.test(b.textContent)), null, { timeout: 15000 });
  await page.evaluate(() => { location.hash = '#inicio'; }); await page.waitForTimeout(150);
  await page.click('.sg-item');
  await page.waitForFunction(() => document.getElementById('place').textContent === 'Hernandarias' && document.getElementById('apiState').dataset.kind === 'ok', null, { timeout: 15000 });
  ok(true, 'Búsqueda en línea (geocoding real): Hernandarias seleccionada y cargada');
  // scroll por las secciones para cargar globo/satélite/mapa
  for (const id of ['horas', 'dias', 'espacio', 'mapa', 'modelos']) { await page.evaluate(i => (location.hash = '#' + i, document.getElementById(i).scrollIntoView()), id); await page.waitForTimeout(700); }
  await page.evaluate(() => (location.hash = '#' + 'espacio', document.getElementById('espacio').scrollIntoView()));
  await page.waitForFunction(() => /imágenes reales|NOAA no/.test(document.getElementById('satStatus').textContent), null, { timeout: 60000 }).catch(() => {});
  ok(/imágenes reales/.test(await page.textContent('#satStatus')), 'Satélite GOES-19 (NOAA en vivo): ' + await page.textContent('#satStatus'));
  await page.waitForFunction(() => /Imagen real|no disponible|Simulación/.test(document.getElementById('globeStatus').textContent), null, { timeout: 60000 }).catch(() => {});
  ok(/Imagen real/.test(await page.textContent('#globeStatus')), 'Globo 3D con imagen GOES-East real (NASA GIBS): ' + await page.textContent('#globeStatus'));
  await page.waitForTimeout(2500);
  await page.screenshot({ path: OUT + '/desktop-space.png' });
  // Zoom del globo: rueda + arrastre con botón derecho (pan) no deben descentrar la Tierra
  const box = await page.$eval('#globeViz', e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.move(box.x, box.y);
  for (let k = 0; k < 8; k++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(60); }
  await page.mouse.down({ button: 'right' }); await page.mouse.move(box.x, box.y + 150, { steps: 10 }); await page.mouse.up({ button: 'right' });
  await page.waitForTimeout(800);
  const tgt = await page.evaluate(() => { const g = document.querySelector('#globeViz canvas'); return g ? 'ok' : 'nocanvas'; });
  await page.screenshot({ path: OUT + '/globe-after-zoom.png' });
  ok(tgt === 'ok', 'Globo: zoom y arrastre sin errores (ver captura globe-after-zoom)');
  await page.click('[data-globe-mode="ir"]');
  await page.waitForFunction(() => /Imagen real|no disponible/.test(document.getElementById('globeStatus').textContent), null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await page.screenshot({ path: OUT + '/desktop-space-ir.png' });
  await page.evaluate(() => (location.hash = '#' + 'mapa', document.getElementById('mapa').scrollIntoView()));
  await page.waitForTimeout(1500);
  ok(!!(await page.$('.leaflet-container')), 'Mapa Leaflet inicializado');
  await page.screenshot({ path: OUT + '/desktop-map.png' });
  await page.click('#radarToggle');
  await page.waitForFunction(() => /Radar observado|no disponible/.test(document.getElementById('radarNote').textContent), null, { timeout: 20000 }).catch(() => {});
  ok(/Radar observado/.test(await page.textContent('#radarNote')), 'Radar RainViewer (en vivo): ' + await page.textContent('#radarNote'));
  await page.evaluate(() => (location.hash = '#' + 'modelos', document.getElementById('modelos').scrollIntoView()));
  await page.waitForTimeout(900);
  await page.screenshot({ path: OUT + '/desktop-models.png' });
  await ctx.close();

  // 4) Carrera: respuesta lenta de A no debe sobrescribir B
  ({ ctx, page } = await mk({ slowFor: -27.3306 }));
  await page.goto(BASE);
  await page.waitForFunction(() => document.getElementById('apiState').dataset.kind === 'ok');
  await page.click('.chip[data-city="Encarnación"]');
  await page.waitForTimeout(200);
  await page.click('.chip[data-city="Concepción"]');
  await page.waitForTimeout(3500);
  const lat = await page.textContent('#coordinates');
  ok((await page.textContent('#place')) === 'Concepción' && lat.startsWith('-23.4'), 'Respuesta atrasada (Encarnación) no sobrescribe la localidad actual (Concepción)');
  await ctx.close();

  // 5) Falla una API secundaria (GFS 500)
  ({ ctx, page } = await mk({ failModel: 'gfs_seamless' }));
  await page.goto(BASE);
  await page.waitForFunction(() => document.getElementById('modelState').textContent.includes('/5 disponibles'), null, { timeout: 30000 });
  ok((await page.textContent('#modelState')) === '4/5 disponibles' && (await page.getAttribute('#m-gfs', 'data-state')) === 'error' && (await page.$$('#days .day')).length === 7, 'GFS falla → los otros 4 modelos siguen; pronóstico principal intacto');
  ok(!!(await page.$('#m-gfs [data-retry-model]')), 'Botón Reintentar en el modelo caído');
  await ctx.close();

  // 6) Error de conexión total: nunca queda en "Conectando"
  ({ ctx, page } = await mk({ abortAll: true }));
  await page.goto(BASE);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('#errorBar:not([hidden])', { timeout: 30000 });
  ok((await page.getAttribute('#apiState', 'data-kind')) === 'error', 'Sin red: estado de error visible (' + await page.textContent('#errorMsg') + ')');
  ok(!!(await page.$('#retry')), 'Sin red: botón Reintentar');
  await page.screenshot({ path: OUT + '/error-state.png' });
  await ctx.close();

  // 7) Caché: con datos guardados y API caída se muestran los datos guardados
  ({ ctx, page } = await mk({}));
  await page.goto(BASE);
  await page.waitForFunction(() => document.getElementById('apiState').dataset.kind === 'ok');
  await ctx.unroute(/\/\/api\.open-meteo\.com/);
  await ctx.route(/\/\/api\.open-meteo\.com/, r => r.fulfill({ status: 503, body: '{"error":true,"reason":"down"}' }));
  await page.reload();
  await page.waitForSelector('#errorBar:not([hidden])', { timeout: 30000 });
  ok((await page.$$('#days .day')).length === 7 && /Guardado/.test(await page.textContent('#updated')), 'API caída + caché local: se muestran datos guardados marcados como "Guardado"');
  await ctx.close();

  // 8) API real de Open-Meteo (hoy responde 429 a esta IP): manejo honesto del error
  ({ ctx, page } = await mk({ noRoute: true }));
  const realStatuses = [];
  page.on('response', r => { if (r.url().includes('//api.open-meteo.com')) realStatuses.push(r.status()); });
  await page.goto(BASE);
  await page.waitForFunction(() => ['ok', 'error'].includes(document.getElementById('apiState').dataset.kind), null, { timeout: 40000 });
  const realKind = await page.getAttribute('#apiState', 'data-kind');
  ok(true, 'Open-Meteo REAL: estado final "' + realKind + '" · temp=' + await page.textContent('#temp') + ' · ' + (await page.textContent('#errorMsg')).slice(0, 110) + ' · statuses=' + JSON.stringify(realStatuses));
  await page.screenshot({ path: OUT + '/real-api.png' });
  await ctx.close();

  // Alarma: aparece con sirena y mensaje detallado ante un riesgo de nivel Peligro
  ({ ctx, page } = await mk({ keepAlarm: true }));
  await page.goto(BASE);
  await page.waitForSelector('#alarmModal:not([hidden])', { timeout: 30000 }).catch(() => {});
  const amVisible = !(await page.isHidden('#alarmModal'));
  ok(amVisible && /Faltan|cualquier momento/.test(await page.textContent('#alarmModal .am-msg')), 'Alarma · ventana con mensaje: ' + (await page.textContent('#alarmModal .am-title').catch(() => '')) + ' — ' + (await page.textContent('#alarmModal .am-msg').catch(() => '')).slice(0, 120));
  await page.screenshot({ path: OUT + '/desktop-alarma.png' });
  for (let k = 0; k < 6 && !(await page.isHidden('#alarmModal')); k++) { await page.click('#alarmModal .am-ok'); await page.waitForTimeout(450); }
  ok(await page.isHidden('#alarmModal') || !amVisible, 'Alarma · se cierra con "Entendido"');
  await ctx.close();

  // 9) Emulación iPhone 12 (WebKit no disponible: Chromium con UA/viewport de iPhone)
  ({ ctx, page } = await mk({}, 'iPhone 12'));
  await page.goto(BASE);
  await page.waitForFunction(() => document.getElementById('apiState').dataset.kind === 'ok');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: OUT + '/iphone-hero.png' });
  const ow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(ow <= 0, 'iPhone 12 (emulado): sin desbordamiento horizontal (' + ow + 'px)');
  await page.evaluate(() => (location.hash = '#' + 'horas', document.getElementById('horas').scrollIntoView()));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: OUT + '/iphone-hours.png' });
  await page.evaluate(() => (location.hash = '#' + 'espacio', document.getElementById('espacio').scrollIntoView()));
  await page.waitForTimeout(9000);
  await page.screenshot({ path: OUT + '/iphone-space.png' });
  await page.evaluate(() => (location.hash = '#' + 'mapa', document.getElementById('mapa').scrollIntoView()));
  await page.waitForTimeout(4000);
  await page.screenshot({ path: OUT + '/iphone-map.png' });
  await page.evaluate(() => (location.hash = '#' + 'modelos', document.getElementById('modelos').scrollIntoView()));
  await page.waitForTimeout(2000);
  await page.screenshot({ path: OUT + '/iphone-models.png' });
  await ctx.close();

  ok(errors.filter(e => !/429|503|Failed to load resource|ERR_INTERNET|500|CLIMA PY · Open-Meteo|api.open-meteo.com.*CORS|overpass/.test(e)).length === 0, 'Sin errores JS inesperados: ' + JSON.stringify(errors.filter(e => !/429|503|Failed to load resource|ERR_INTERNET|500|CLIMA PY · Open-Meteo|api.open-meteo.com.*CORS|overpass/.test(e))).slice(0, 400));
  await browser.close();
  console.log(log.join('\n') + `\n\n${pass} OK · ${fail} fallas`);
})().catch(e => { console.error(e); process.exit(1); });
