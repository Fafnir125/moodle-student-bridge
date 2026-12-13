# Änderungen

## 1.13.0-de.3 — 2026-12-13

Inhaltlich gleich mit 1.13.0-de.2. Die neue Nummer unterscheidet das fertige Paket von einem früheren Zwischenstand mit derselben Nummer.

## 1.13.0-de.2 — 2026-12-13

Verbesserungen nach dem ersten Test mit einem echten Moodle.

**Fristen**

- Gefunden werden jetzt auch Termine in langen Überschriften („20. Januar: Thema …“), der zweite Zeitraum einer Zeile („11–15 January and 1–5 February“) und Fristen wie „spätestens zum Ende des Prüfungszeitraums“.
- Bei Zeiträumen steht auch der Anfang dabei, bei „10 - 12 Uhr“ zählt der Beginn.
- Weniger falsche Treffer: alte Jahreszahlen (19xx), Überprüfungen, Klausurfälle und Termine, die zur Nachbarzeile gehören. Gerichtsurteile werden nicht mehr gelesen.
- Hinweis auf ältere Kurse, die in den letzten 14 Tagen geöffnet wurden.

**Schwerpunkte**

- Kursplan, Kursprogramm und Kursstruktur gelten als Syllabus.
- Englische Kurse: Prüfungsfragen und Punkteverteilung werden erkannt.
- Nebenbei-Erwähnungen in Büchern und Aufsätzen fallen weg. Dafür zählen Folien aus „Hinweise Hausarbeit“ auch ohne das Stichwort.

**Weniger Token**

- Die KI bekommt bei Werkzeugen mit Ansicht nur noch den kurzen Text. Die ausführlichen Daten gehen über `_meta` direkt an die Ansicht. Claude Code las bisher nur diese Daten und nie den Text. ChatGPT und Cursor bekommen sie weiter als `structuredContent`.
- `anuncios` schickt Texte nicht mehr doppelt.
- Neue Einstellung `MOODLE_WIDGETS` (`0` schaltet die Daten für die Ansichten ab).
- Im Text stehen jetzt auch: Erledigtes in `ver_curso`, Gewichte in `calificaciones`, eigene letzte Nachrichten in `mensajes` und ein Hinweis auf gekürzte Ankündigungen.

**Behoben**

- In Claude Code fehlte der KI bei `preparar_*` der Bestätigungscode.
- `ver_curso` mit `seccion` kürzte den Abschnittstext in der Ansicht nach 600 Zeichen.

**Anonymer Modus**

- Namen werden Wort für Wort erkannt: Es bleibt kein zweiter Nachname mehr hinter dem Alias stehen, wenn Moodle ihn kennt. Auch „Nachname, Vorname“, Bindestriche, Zeilenumbrüche, Tabellenspalten und ae/oe/ue/ss werden erkannt.
- Lehrende behalten ihren Namen auch dann, wenn jemand im Kurs ähnlich heißt.
- `estado_conexion` zeigt, ob Teilnehmerlisten fehlen. Was nicht erkannt werden kann, steht in `PRIVACY.md`.

## 1.13.0-de.1 — 2026-12-13

**Neu**

- `fristen_suchen`: findet Fristen in Infotextfeldern, Abschnittstexten, Aufgaben, Ankündigungen, Syllabus, erster Präsentation und im Kalender, mit Quelle. Warnt, wenn der Wochentag nicht zum Datum passt.
- `schwerpunkte_suchen`: Schwerpunkte und Anforderungen für Klausur, Präsentation, Gruppenarbeit und Hausarbeit. Syllabus und erste Präsentation haben Vorrang.
- Schnellbefehle `/fristen` und `/schwerpunkte`.

**Weniger Token**

- `leer_archivo` und `ver_actividad` liefern bei langen Texten zuerst rund 15.000 Zeichen. Mehr gibt es gezielt mit `paginas`, `desde` oder `capitulo`; vorher war bei Word, Excel und PowerPoint nach 60.000 Zeichen endgültig Schluss.
- `ver_curso` kürzt lange Beschreibungen (mit `seccion` vollständig) und nutzt kurze Dateipfade. `leer_archivo` versteht beide Formen.
- `participantes` zeigt im Text höchstens 100 Studierende; die Ansicht im Chat zeigt weiterhin alle.
- Kürzere Werkzeugbeschreibungen.

**Behoben**

- Kalenderfristen: Moodle liefert höchstens 50 pro Abfrage, der Rest fiel stillschweigend weg. Jetzt wird weitergeblättert.

**Geändert**

- `listar_tareas` zeigt die nächste Aufgabe zuerst. Links zum Hochladen stehen im Text nur noch in `ver_tarea`; die Ansichten im Chat behalten ihre Knöpfe.

## 1.12.0-de.1 — 2026-12-13 (deutsche Fassung)

Grundlage ist Version 1.12.0 des [Originals von MattSeb15](https://github.com/MattSeb15/moodle-student-bridge).

**Deutsch**

- Alle Ausgaben, Widgets, Schnellbefehle, Fehlermeldungen, Remote-Seiten und Anleitungen. Datum und Uhrzeit im deutschen Format.
- Erkennt Termintitel, Anwesenheitsstatus und Anmelde-Hinweise deutscher Moodles; spanische und englische funktionieren weiter.
- Aliase im anonymen Modus heißen `Studi-XXXX` (`Estudiante-XXXX` wird weiterhin verstanden).
- Namen von Werkzeugen, Parametern und Einstellungen sind unverändert.

**Schneller**

- PDF: Es werden nur die Seiten verarbeitet, die ausgegeben werden. Vorher wurde immer das ganze Dokument zweimal durchlaufen.
- Zuletzt gelesene Dateien bleiben 10 Minuten im Arbeitsspeicher (höchstens 40 MB): „lies weiter“ lädt nicht neu.
- Gleiche Abfragen, die gleichzeitig anfallen, gehen nur einmal an Moodle. Höchstens 10 Abfragen laufen zugleich.
- Anwesenheit, Suche, Downloads, Bücher, Erinnerungen und die Aliase arbeiten gleichzeitig statt nacheinander.
- Anonymer Modus: Pro Text werden nur die Namensregeln geprüft, die überhaupt passen können.
- PDF- und Word-Bibliotheken werden erst bei Bedarf geladen; Widgets belegen weniger Arbeitsspeicher.
- Beim Ausblenden nicht unterstützter Werkzeuge bekommt der Client eine Mitteilung statt einer pro Werkzeug.

**Behoben**

- Die Suche in Dateien liest eine aktualisierte Datei neu, statt den alten Text zu verwenden.

**Fork**

- Das Plugin startet diese Fassung von GitHub; der Release-Workflow veröffentlicht nichts auf npm.

---

Ab hier folgt das unveränderte Änderungsprotokoll des Originals (spanisch).

## Sin publicar

- **Plugin remoto** en `plugin-remoto/` (`moodle-student-bridge-remote`): conecta Claude por URL a tu propio servidor
  (Render u otro), sin ejecutar nada en tu equipo. Es la variante que se puede enviar al directorio de Claude,
  que solo acepta servidores locales de organizaciones verificadas.

## 1.12.0 — 2026-12-11

- **Plugin de Claude** en `plugin/` (servidor local con `npx`, versión fijada) y marketplace propio en
  `.claude-plugin/marketplace.json`: `/plugin install moodle-student-bridge --marketplace MattSeb15/moodle-student-bridge`.
  Preparado para enviarlo al directorio de Claude.
- **Logo**: icono `icon.png` (512×512, fondo transparente) en la extensión `.mcpb` y el plugin, y logotipo completo en la cabecera de los README (`docs/img/logo.png`).
- **Anotaciones MCP** en todas las herramientas (`title`, `readOnlyHint`, `destructiveHint`), en
  `src/anotaciones.js`; un test comprueba que ninguna herramienta queda sin ellas.
- **Política de privacidad** (`PRIVACY.md`) enlazada desde `manifest.json` (`privacy_policies`), el
  plugin y los README.

## 1.11.1 — 2026-12-09

- **README renovado** (inglés y español), para que también se vea en npm: badges de npm (versión,
  descargas, provenance), lo más destacado, tabla de instalación por cliente y galería con capturas de
  los widgets. Las capturas están en `docs/img/` y no se incluyen en el paquete npm.
- Corrección en la documentación: la asistencia mínima por defecto es 70 % (decía 80 %).
- Sin cambios en el código.

## 1.11.0 — 2026-12-06

- **Widgets (MCP Apps):** en los clientes que los muestran (Claude, ChatGPT, VS Code y otros), estas
  herramientas abren una vista interactiva con aspecto de Moodle, más fácil de leer (20 widgets):
  - `proximos_vencimientos`: línea de tiempo por día, con la urgencia en color y el botón
    **📤 Entregar en Moodle** en las tareas pendientes (los cuestionarios solo muestran la fecha).
  - `calendario`: vista del mes con filtros por tipo; en pantallas angostas, agenda por días.
  - `listar_cursos`: tarjetas de cursos con progreso y búsqueda.
  - `participantes`: tabla con iniciales, roles, grupos, último acceso, búsqueda y filtro por rol.
  - `calificaciones`: informe por categorías plegables, porcentaje en color y retroalimentación plegada.
  - `resumen_notas`: todas las materias, de la nota más baja a la más alta, y el promedio.
  - `ver_tarea`: fechas, enunciado, estado de la entrega y comentario del profesor, como en Moodle.
  - `asistencia`: una columna por asistencia (por ejemplo, por parcial) y otra con el **total como
    promedio**, que dice si cumples el mínimo. Barra con la línea del mínimo, cuántas faltas quedan y, si
    hay una sesión abierta, el botón para marcarla. Funciona con una sola asistencia por materia y con
    instituciones sin mínimo (`MOODLE_ASISTENCIA_MINIMA=0`).
  - `resumen_semanal`: panel de inicio con contadores, vencidas, por entregar, anuncios y notificaciones.
  - `trabajos_atrasados`: qué aún puedes entregar, borradores sin enviar, qué ya cerró y cuestionarios
    sin intento.
  - `ver_curso`: la página del curso con secciones plegables, ✓ de completado, archivos y búsqueda.
  - `mensajes` y `ver_conversacion`: lista de chats con no leídos y la conversación en burbujas.
  - `anuncios` y `ver_discusion`: anuncios con filtro por curso y la discusión con respuestas anidadas.
  - `notificaciones`: la campana de Moodle, con filtro "Solo sin leer".
  - `mis_grupos`: tus grupos por curso con sus integrantes.
  - `confirmar`: qué se hizo y el botón para comprobarlo en Moodle.
  - `archivos_privados`: tus archivos privados por carpeta, con búsqueda y orden.
  - `preparar_*`: vista previa de la acción (qué quedará, avisos, bloqueos). Sin botón de confirmar:
    se confirma en el chat como siempre, y el código no llega al widget.
- **Textos largos plegables:** descripciones de actividades, resúmenes de sección y anuncios muestran
  una vista previa y "Ver más" para leerlos completos (con sus tablas) dentro del widget. Los archivos
  del profesor en una tarea salen plegados.
- **Servidor remoto:** si se reinicia (despliegue o Render gratis que se duerme), las peticiones con la
  sesión anterior se atienden igual en vez de fallar con "No se puede conectar".
- **Tablas legibles:** las tablas que ponen los profesores (retroalimentación, enunciados, foros, mensajes)
  ahora llegan como tablas Markdown al chat y se dibujan como tabla en los widgets, junto con listas y
  enlaces.
- **Asistencia mínima configurable:** `MOODLE_ASISTENCIA_MINIMA` (y "Minimum attendance" en la
  configuración del `.mcpb`). Ahora es 70 % por defecto (antes 80 %).
- El texto de siempre no cambia: los clientes sin widgets y el asistente lo siguen recibiendo. El widget
  recibe además los datos (`structuredContent`), que pasan por el mismo filtro que el texto (sin token,
  y con alias en modo anónimo). El widget no hace peticiones de red: CSP vacía, sin dominios externos.
  Los enlaces se abren en Moodle con la sesión del navegador del estudiante.
- Nueva dependencia: `@modelcontextprotocol/ext-apps` 1.7 (compatible con el SDK 1.x actual). Guía en
  [docs/WIDGETS.md](docs/WIDGETS.md).

## 1.10.1 — 2026-12-06

- **Entregas por Moodle en remoto:** `ver_tarea`, `listar_tareas`, `proximos_vencimientos` y
  `resumen_semanal` dan el enlace 📤 de la tarea abierta en modo entrega
  (`…/mod/assign/view.php?id=…&action=editsubmission`). El estudiante sube el archivo en Moodle, que
  aplica sus propias reglas. Se eliminan `preparar_subida` y la página de subida temporal del servidor
  (ya no recibe archivos ni reserva memoria para ellos). Los enlaces de descarga siguen igual.
- **Lectura de archivos mejorada (`leer_archivo`):**
  - Word (.docx) en Markdown con títulos, listas y tablas (mammoth + turndown, unos 9 MB).
  - Excel como tablas Markdown por hoja.
  - PDF por páginas y nuevo parámetro `paginas` (p. ej. `"6-10"`).
  - **PDF escaneados:** las páginas sin texto se envían como imágenes (PNG en grises, reducidas) para
    que el asistente las lea, sin librerías de OCR. 5 páginas por llamada por defecto, configurable con
    `MOODLE_PAGINAS_POR_LECTURA` o en la extensión `.mcpb`. El asistente pide más solo si las necesita.
  - En remoto se detecta bien el tipo de imágenes y HTML.
- **Compatibilidad entre universidades:** al conectar se leen las funciones que admite el Moodle y se
  ocultan las herramientas que no funcionarían (`MOODLE_OCULTAR_NO_SOPORTADAS=0` para verlas igual).
  `estado_conexion` lista las ocultas. Errores más claros cuando falta una función, un permiso o un
  grupo, sin culpar al token. Nueva guía [docs/COMPATIBILIDAD.md](docs/COMPATIBILIDAD.md) y plantilla de
  issue para reportar un aula.
- **Caché:** la caché en memoria (por usuario, 5 min, solo cursos, estructura, foros y definiciones) se
  vacía después de cualquier acción de escritura, también si falla. Notas, entregas, mensajes y
  notificaciones se piden siempre en vivo.
- **Arreglo, PDF en Node 20:** leer un PDF fallaba en Node 20 con `Iterator is not defined` (el PDF.js
  de unpdf usa métodos de iteradores que llegaron en Node 22). Nuevo `src/iteradores.js` los añade solo
  si faltan.

## 1.10.0 — 2026-12-06

- Modo restringido endurecido, solo para desarrollo y demostración:
  - **Modo ciego:** el asistente ya no recibe el enunciado ni el texto de las opciones de un intento en
    curso; solo números, tipos, letras y qué está marcado. El estudiante lee las preguntas en Moodle
    (enlace incluido) y dice la letra.
  - Sin coincidencias parciales y sin opciones en los mensajes de error; al marcar solo se repite la letra.
  - `restringido_preparar_intento` exige `acepto_riesgos=true` tras mostrar los riesgos completos.
  - Nueva guía [docs/MODO_RESTRINGIDO.md](docs/MODO_RESTRINGIDO.md) con el propósito, los usos aceptables
    y los riesgos.
- Workflows con permisos mínimos (`contents: read`) y `src/probar.js` fuera del paquete npm.

## 1.9.3 — 2026-12-06

- Seguridad: `cross-spawn` 7.1.2 (corrige GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh y
  GHSA-w3gc-668g-rf8f) y `unpdf` 2.2.3, que ya no exige Node 24 (vuelve a funcionar con Node ≥ 20.12).
- Las versiones se publican en npm automáticamente al crear el tag, con Trusted Publishing y
  provenance, así que npm ya no se queda atrás de las releases de GitHub.

## 1.9.2 — 2026-11-23

- El modo restringido (cuestionarios) también puede usarse en el servidor remoto, con una llave más:
  `MOODLE_REMOTO_RESTRINGIDO=1` (y la escritura remota `MOODLE_REMOTO_ESCRITURA=1`), además de sus
  tres llaves. Las demás protecciones no cambian.

## 1.9.1 — 2026-11-20

- Guía [docs/CLIENTES.md](docs/CLIENTES.md) para usarlo con otros clientes MCP: Gemini CLI, ChatGPT,
  VS Code (Copilot), Cursor, Windsurf, LM Studio, Open WebUI / Ollama, `ollmcp` y Codex CLI, con
  avisos de seguridad para modelos locales.
- Textos del servidor y de las páginas neutros respecto del asistente ("el asistente" en lugar de
  "Claude").

## 1.9.0 — 2026-11-20

Renovar el token fácilmente. / Easy token renewal.

- Página **Conectar Moodle** en el servidor remoto: detecta si el Moodle usa Microsoft/Google (SSO) o
  usuario y contraseña. Con SSO da el enlace oficial de inicio de sesión y verifica la firma del enlace
  `moodlemobile://` (que venga de ese mismo inicio); la contraseña nunca se guarda; rechaza otra cuenta
  salvo confirmación; límite de intentos.
- `conectar_moodle`: enlace temporal de un solo uso a esa página (la clave del conector no aparece en
  el chat). Los errores de token vencido en remoto llevan a esta herramienta.
- El token nuevo se usa al instante y se guarda en Render (`RENDER_API_KEY`: actualiza la variable y
  redespliega), en un archivo (`MOODLE_DATOS`) o en memoria.
- `npm run token` detecta solo si el Moodle usa SSO y verifica la firma del enlace.

## 1.8.0 — 2026-11-20

Modo restringido (beta). / Restricted mode (beta).

- Cuestionarios desde Claude **solo para pruebas y demostración**: `restringido_ver_cuestionario`,
  `restringido_preparar_intento`, `restringido_ver_preguntas`, `restringido_marcar` y
  `restringido_preparar_envio` (+ `confirmar`).
- Desactivado por defecto. Triple llave (`MOODLE_MODO_RESTRINGIDO=1`, `MOODLE_ESCRITURA=1`,
  `MOODLE_ACEPTO_RESPONSABILIDAD=si`), solo en modo local, aviso de responsabilidad al arrancar, en
  `estado_conexion` y en cada salida.
- La IA solo marca la respuesta que indica el estudiante; las instrucciones del servidor le prohíben
  sugerir o explicar respuestas durante un intento.
- Bloquea Safe Exam Browser / ventana segura; la contraseña solo la que dio el profesor; respeta las
  razones de Moodle para impedir el acceso. Iniciar y enviar piden confirmación.
- Lista de funciones separada (`FUNCIONES_RESTRINGIDO`): sin el modo, ninguna llega a la red.

## 1.7.1 — 2026-11-20

- Despliegue en Render con un clic (`render.yaml` + botón en el README).
- La URL pública se detecta sola en Render, Railway y Fly.io (`MOODLE_REMOTO_URL_PUBLICA` sigue
  teniendo prioridad), y se usa por defecto como host permitido contra DNS rebinding.

## 1.7.0 — 2026-11-20

Archivos en modo remoto. / Files in remote mode.

- Descargas por enlace temporal (un solo uso, 15 min): `descargar_materiales` da un ZIP y cada
  archivo; `leer_archivo` y el `.ics` del calendario también dan enlace. El servidor pide el archivo a
  Moodle en el momento: el token nunca aparece en el enlace.
- `preparar_subida` (remoto + escritura): página temporal (30 min) para subir el archivo desde el
  celular, que valida en el momento tipos, tamaño y cantidad según la tarea. Luego
  `preparar_entrega` con `subida` (o `"ultima"`) y `confirmar`; la subida se borra al entregar.
- `archivos_privados` y `preparar_entrega` con `privados`: entregar un archivo subido a "Mis
  archivos privados" desde la app oficial de Moodle (también en local).
- Seguridad: enlaces con identificador de 144 bits, páginas sin JavaScript con CSP estricta, límite de
  memoria para subidas; `core_files_get_files` restringido a los archivos privados del usuario.
- Nueva variable `MOODLE_REMOTO_URL_PUBLICA`.

## 1.6.0 — 2026-11-20

Modo remoto. / Remote mode.

- `--http` (o `npm run remoto`): servidor MCP por Streamable HTTP para usarlo como conector
  personalizado en claude.ai (web y app móvil). Un servidor MCP por sesión.
- Seguridad: URL con clave secreta (≥ 32 caracteres, comparación en tiempo constante, 404 sin pistas),
  límite por IP, límite de tamaño, caducidad de sesiones, protección contra DNS rebinding opcional,
  registros sin la clave. `--nueva-clave` genera una.
- En remoto: sin `descargar_materiales`, sin exportar `.ics` y sin subir archivos locales; la
  escritura exige además `MOODLE_REMOTO_ESCRITURA=1`.
- `Dockerfile` (sin root, con healthcheck) y guía `docs/REMOTO.md` (túnel o nube).

## 1.5.0 — 2026-11-20

Experiencia. / Experience.

- Comandos rápidos (prompts MCP): `/semana`, `/como-voy`, `/ponme-al-dia`, `/preparar-examen` y
  `/revisar-tarea`.
- Varios Moodle a la vez: `MOODLE_URL_<X>`/`MOODLE_TOKEN_<X>`/`MOODLE_NOMBRE_<X>`, herramientas `sitios`
  y `cambiar_sitio`, y `npm run token -- --perfil <nombre>`. Al cambiar de sitio se descartan las
  acciones preparadas.
- Modo anónimo (`MOODLE_ANONIMO=1`): compañeros como alias estables en toda salida, ordenados por
  alias; profesores y el propio usuario no cambian; se puede escribir a alguien por su alias; falla
  cerrado si no puede cargar los alias.
- `npm test` comprueba también la sintaxis de todos los archivos de `src/`.

## 1.4.0 — 2026-11-20

Asistencia. / Attendance.

- `asistencia`: porcentaje en cada materia y parcial, sesiones registradas y totales, máximo
  alcanzable y **cuántas faltas más puedes tener** sin bajar del umbral (80 % por defecto,
  configurable). Avisa de las sesiones abiertas para marcar ahora.
- `preparar_asistencia` + `confirmar` (modo escritura): marca tu asistencia en la sesión abierta
  (Presente por defecto), con aviso de honestidad académica, revalidación y verificación posterior.
- Recordatorios: aviso ntfy antes de cada clase con asistencia (`RECORDAR_ASISTENCIA=0` lo desactiva).
- Seguridad: `tool_mobile_get_content` solo para `mod_attendance` (`mobile_view_activity`,
  `mobile_user_form`); los argumentos que marcan exigen el modo escritura.

## 1.3.0 — 2026-11-20

Organización. / Organization tools.

- `calendario`: día por día con entregas, apertura/cierre de cuestionarios, **clases con asistencia** y
  eventos del curso, de grupo o institucionales; filtros por tipo; exporta `.ics` (avisos 1 día y 3 h
  antes) o da el enlace de **suscripción oficial** de Moodle, que se actualiza solo.
- `resumen_notas`: la nota total de todas las materias en una llamada, de menor a mayor, con puesto
  si Moodle lo muestra.
- `trabajos_atrasados`: tareas vencidas que aún se pueden entregar tarde, borradores sin enviar, las
  que ya no se pueden entregar y cuestionarios cerrados sin intento.
- `ver_conversacion`: conversación completa por id, nombre o "yo", sin marcarla como leída.

## 1.2.0 — 2026-11-20

Estudiar mejor. / Study tools.

- `revisar_intento`: revisión de cuestionarios **terminados** (respuesta marcada, puntaje y la
  retroalimentación que el profesor permita; avisa qué oculta). Nunca abre ni modifica intentos.
- `ver_actividad`: páginas, libros (todos o un capítulo), carpetas, enlaces, etiquetas y archivos.
- `novedades`: cambios desde hace N horas, agrupados por curso, más notificaciones nuevas.
- `descargar_materiales`: baja los archivos de un curso o sección a
  `Descargas/moodle-student-bridge/<curso>/<sección>/`, sin repetir; nombres saneados y límites de tamaño.
- `buscar`: en secciones, actividades, archivos y foros; con `en_archivos` también dentro de
  PDF/Word/PowerPoint/Excel. Prioriza la frase exacta e ignora tildes.
- `leer_archivo` lee Excel (`.xlsx`).
- Seguridad: el token solo se envía a `pluginfile.php` del propio Moodle (nunca a enlaces externos).

## 1.1.0 — 2026-11-20

Seguridad. / Security hardening.

- Las entregas rechazan archivos sensibles: carpetas ocultas (`.ssh`, `.config`, `.git`…), `.env`,
  claves y certificados, credenciales, perfiles de navegador, `AppData` y los datos del propio MCP.
  Se resuelven enlaces simbólicos y no se revela si un archivo protegido existe.
- Lista cerrada de funciones de Moodle por modo: en solo lectura ninguna función de escritura puede
  enviarse, ni siquiera por error; nunca se llaman funciones `view_*`.
- El token se oculta en todas las salidas, errores y registros (también `wstoken=` y enlaces
  `moodlemobile://`).
- Nueva herramienta `estado_conexion` (diagnóstico) y mensajes de error con instrucciones.
- `docs/ROADMAP.md` con las próximas fases.

## 1.0.0 — 2026-11-20

Primera versión estable. / First stable release.

### Lectura
- `resumen_semanal`, `proximos_vencimientos`, `listar_cursos`, `listar_tareas`, `ver_tarea`,
  `cuestionarios`, `ver_curso`, `leer_archivo` (PDF, DOCX, PPTX, HTML, imágenes), `anuncios`,
  `ver_discusion`, `notificaciones`, `mensajes`, `calificaciones`, `participantes`, `mis_grupos`,
  `quien_soy`.
- `ver_tarea` muestra la disponibilidad real de la tarea (incluidas las que no aceptan entrega en
  línea) y lee la entrega del grupo en tareas grupales.

### Modo escritura (opcional, `MOODLE_ESCRITURA=1`)
- Entregar, editar (reemplazar/agregar) y borrar entregas; mensajes privados; publicar, editar y
  borrar en foros.
- Confirmación en dos pasos con código de un solo uso (10 min) y revalidación antes de ejecutar.
- Comprobaciones: entrega en línea, apertura, corte, bloqueo, estado, calificada, tardía, grupal,
  borradores, intentos, tiempo límite, declaración, cantidad/tamaño/tipo de archivos.
- Historial local de acciones sin el token.

### Otros
- Asistente de token (`npx moodle-student-bridge-token`) para usuario/contraseña y SSO.
- Recordatorios push con ntfy (24 h y 3 h antes, notas nuevas, resumen diario) y workflow de
  GitHub Actions con registros sin datos personales.
- Extensión `.mcpb` para Claude Desktop, construida en CI en cada versión.
