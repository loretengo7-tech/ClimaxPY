# Lista de pruebas en celulares reales — CLIMA PY

Pasale esto a 3 o 4 personas (idealmente: iPhone, Android barato, Android nuevo, y alguien en el interior con señal débil).
Que anoten: **modelo del teléfono, sistema (iOS/Android y versión), navegador** y qué falló. Una captura de pantalla ayuda mucho.

## 1. Básico (5 min)
- [ ] Abrir https://climaxpy.netlify.app — ¿carga en menos de 5 s? ¿Se ve bien, sin textos cortados?
- [ ] Buscar tu ciudad. ¿La temperatura se parece a la real?
- [ ] Tocar "Usar mi ubicación". ¿Pide permiso y encuentra tu ciudad?
- [ ] Bajar por toda la página: ¿alguna sección queda cargando para siempre o muestra error?

## 2. Instalar en la pantalla de inicio
- [ ] Android (Chrome): menú ⋮ → "Agregar a pantalla de inicio" / "Instalar".
- [ ] iPhone (Safari): botón Compartir → "Agregar a inicio".
- [ ] Abrirla desde el ícono: ¿abre sin la barra del navegador?

## 3. Alarma y avisos (con la app ABIERTA)
- [ ] Alertas → "Probar alarma": ¿suena? ¿vibra (solo Android)? ¿Se cierra con "Entendido"?
- [ ] Probar con el teléfono en silencio (anotá qué pasa; en iPhone se espera que no suene).
- [ ] "Activar avisos": ¿pide permiso? ¿explica para qué sirve?
- [ ] Cerrar la app del todo: confirmar que **no** se prometió que suene cerrada.

## 4. Sin internet / señal mala
- [ ] Abrir la app una vez con internet, después poner modo avión y volver a abrirla. ¿Muestra el último pronóstico guardado y avisa que no hay conexión?
- [ ] Con señal débil (o "3G lento"): ¿las secciones fallan de a una sin romper toda la página?

## 5. Ayuda solidaria
- [ ] Completar "Ofrezco · Ropa" y "Preparar mensaje": ¿aparece Cruz Roja con "Enviar por WhatsApp"?
- [ ] Tocarlo: ¿abre WhatsApp con el mensaje escrito? (**No enviar** si es solo prueba.)
- [ ] "Necesito": ¿aparecen SEN, 911, 132 y 141? ¿El botón de llamar abre el marcador?

## 6. Extras
- [ ] Rayos: ¿se ve la imagen y dice hace cuántos minutos es?
- [ ] Mapa: activar radar y "lluvia por satélite": ¿muestra la hora y la fuente?
- [ ] Cambiar idioma a guaraní y jopara: ¿se entiende? (Anotá palabras mal traducidas.)
- [ ] Modo radio: ¿lee en voz alta?

Mandar los resultados a quien mantiene la app (o abrir un "issue" en GitHub con las capturas).
