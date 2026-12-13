<div align="center">

<img src="docs/img/logo.png" alt="Moodle Student Bridge" width="320">

# 🎓 Moodle Student Bridge – deutsche Fassung

**Verbinde Claude (oder einen anderen MCP-Client) mit deinem eigenen Moodle.**<br>
Abgaben, Aufgabentexte, Bewertungsraster, Kursdateien, Noten, Anwesenheit und Mitteilungen direkt im Chat,<br>
mit interaktiven Ansichten im Moodle-Stil. Ohne API-Token von der Hochschule.

[![Lizenz: MIT](https://img.shields.io/badge/Lizenz-MIT-blue.svg)](LICENSE)
[![MCP Apps](https://img.shields.io/badge/MCP_Apps-20_Widgets-6f42c1)](docs/WIDGETS.md)

[Installieren](#installieren) · [Widgets](#widgets) · [Werkzeuge](#werkzeuge) · [Remote-Modus](#nutzung-auf-claudeai-und-am-handy-remote-modus) · [Änderungen](CHANGELOG.md)

<img src="docs/img/inicio.png" alt="Widget der Wochenübersicht: Zähler, Überfälliges, anstehende Abgaben mit Knopf zum Abgeben, Ankündigungen und ungelesene Benachrichtigungen" width="760">

</div>

> **Das ist ein Fork.** Das Original stammt von [MattSeb15](https://github.com/MattSeb15/moodle-student-bridge) (spanisch, MIT-Lizenz).
> Diese Fassung ist ins Deutsche übersetzt und läuft schneller. Das npm-Paket `moodle-student-bridge` enthält
> weiterhin das **spanische Original**; diese Fassung installierst du wie [unten](#installieren) beschrieben.

Gedacht für Studierende, deren Hochschule **kein API-Token vergibt**: Genutzt wird dasselbe Token wie in der
**offiziellen Moodle-App** (Dienst `moodle_mobile_app`), das alle mit ihrem eigenen Konto bekommen. Es läuft
mit jedem Moodle, in dem die mobile App freigeschaltet ist.

> Unabhängiges Projekt, nicht mit Moodle Pty Ltd verbunden. **Standardmäßig wird nur gelesen.** Den
> [Schreibmodus](#schreibmodus-optional) (abgeben, Abgaben ändern oder löschen, Mitteilungen, Foren) musst du
> bewusst einschalten, und er fragt immer nach einer Bestätigung.

## Die zwei Hauptfunktionen

**1. Fristen finden, auch ohne Kalendereintrag** (`fristen_suchen`)<br>
*„Welche Fristen habe ich?“* – Viele Lehrende tragen Termine nicht in den Moodle-Kalender ein. Deshalb durchsucht
diese Fassung die Kurse selbst: Infotextfelder, Abschnittstexte, Aufgaben, Ankündigungen, Syllabus und die erste
Präsentation, dazu den Kalender. Du bekommst Datum, verbleibende Tage und die **Quelle** (zum Beispiel „Folie 3“).
Passt ein Wochentag nicht zum Datum, gibt es eine Warnung: Dann stammt die Folie oft aus einem alten Semester.

**2. Schwerpunkte finden** (`schwerpunkte_suchen`)<br>
*„Was sind die Schwerpunkte für die Klausur in Pädagogik?“* – ebenso für Präsentation, Gruppenarbeit und Hausarbeit.
Syllabus und erste Präsentation werden zuerst gelesen, danach bis zu 23 weitere Dateien, Infotexte und Ankündigungen.

Beide suchen auf deinem Gerät und geben nur die passenden Stellen an die KI. Es bleibt eine **automatische
Textsuche**: Gescannte Dateien ohne Text und ungewöhnliche Formulierungen kann sie verpassen. Was sie nicht lesen
konnte, nennt sie. Prüfe wichtige Termine an der angegebenen Quelle.

## Was diese Fassung anders macht

- **Deutsch:** alle Ausgaben, Widgets, Schnellbefehle, Fehlermeldungen und Anleitungen. Datum und Uhrzeit im deutschen Format.
- **Versteht deutsche Moodles:** Termintitel wie „… ist fällig“, der Status „Anwesend“ oder Anmelde-Hinweise werden erkannt. Spanische und englische Moodles gehen weiterhin.
- **Schneller:** Gemessen mit einem nachgebauten Moodle (80 ms Antwortzeit, 8 Kurse), mittlerer Wert aus 5 Läufen:

| Vorgang | Original | Diese Fassung |
|---|---:|---:|
| Eine Seite aus einem PDF mit 400 Seiten lesen | 1172 ms | **176 ms** |
| Danach die nächste Seite derselben Datei | 1060 ms | **12 ms** |
| Anwesenheit in allen Kursen | 872 ms | **267 ms** |
| In 12 PDFs suchen | 1398 ms | **542 ms** |
| 12 Dateien herunterladen | 1046 ms | **258 ms** |
| Erster Aufruf im anonymen Modus | 1888 ms | **504 ms** |
| Programmstart | 188 ms | **142 ms** |
| Arbeitsspeicher nach diesen Schritten | 393 MB | **206 MB** |

Wie viel du im Alltag merkst, hängt von deinem Moodle und deiner Verbindung ab.

- **Weniger Token:** Lange Dateien kommen erst mit dem Anfang, Kurse gekürzt und mit kurzen Links. Gemessen in Zeichen an nachgebauten Beispielen:

| An die KI geschickt | Original | Diese Fassung |
|---|---:|---:|
| Kurs mit 14 Abschnitten ansehen | 43.303 | **28.038** |
| PowerPoint mit 40 Folien öffnen | 29.350 | **15.299** |
| Fristen aus 5 Kursen, 15 Präsentationen durchsucht | – | **2.700** |

**Bewusst gleich geblieben:** die Namen der Werkzeuge (`ver_tarea` …), ihre Parameter und die
`MOODLE_…`-Einstellungen. So laufen bestehende Einrichtungen ohne Änderung weiter.

## Was du fragen kannst

- *„Welche Fristen habe ich in den nächsten vier Wochen?“*
- *„Was sind die Anforderungen für die Gruppenarbeit in Pädagogik?“*
- *„Was steht diese Woche an?“*
- *„Sieh dir die Aufgabe zum Physikprojekt an und mach mir einen Plan nach dem Bewertungsraster.“*
- *„Lies das PDF zu den Keplerschen Gesetzen und fasse es zusammen.“*
- *„Prüfe meinen Bericht anhand des Bewertungsrasters, bevor ich ihn abgebe.“*
- *„Wie stehe ich in Analysis? Was brauche ich in der Klausur?“*
- *„Wie oft darf ich in Physik noch fehlen?“*
- *„Mit wem bin ich in der Analysis-Gruppe?“*
- *„Gib `blatt6.zip` bei Übungsblatt 6 ab.“* (Schreibmodus: erst Vorschau, dann Bestätigung)

📖 **[Anwendungsbeispiele](docs/CASOS_DE_USO.md)**: Woche planen, Bewertungsraster verstehen, mit Kurs-PDFs lernen, Arbeiten vor der Abgabe prüfen, Gruppen und mehr.

## Installieren

Du brauchst [Node.js](https://nodejs.org) ab Version 20.12 und dein Moodle-Token ([Schritt 1](#1-token-holen)).

| Wo | Anleitung |
|---|---|
| **Claude Desktop** | [Erweiterung selbst bauen](#claude-desktop) und per Doppelklick öffnen |
| **Claude Code** | [ein Befehl](#claude-code) |
| **claude.ai und Claude-App am Handy** | [eigener Server im Remote-Modus](docs/REMOTO.md) |
| **Gemini CLI, ChatGPT, VS Code, Cursor, LM Studio, Ollama …** | [docs/CLIENTES.md](docs/CLIENTES.md) |

### 1. Token holen

```bash
git clone https://github.com/Fafnir125/moodle-student-bridge.git
```

```bash
cd moodle-student-bridge && npm install
```

```bash
npm run token
```

Der Assistent fragt, wie du dich anmeldest:

- **Anmeldename und Passwort von Moodle** → holt das Token direkt.
- **Microsoft / Google / SSO** → gibt dir einen Link mit `launch.php`. Öffne ihn im angemeldeten Browser bei
  geöffneten Entwicklerwerkzeugen (F12 → Netzwerk), kopiere die Weiterleitung `moodlemobile://token=...` und füge sie ein.

Er prüft das Token und speichert es in der Datei `.env`:

```
MOODLE_URL=https://moodle.deine-hochschule.de
MOODLE_TOKEN=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
MOODLE_TZ=Europe/Berlin   # optional
```

Ob alles klappt, zeigt `npm run probar`: dein Konto und was diese Woche fällig ist.

### 2. Mit Claude verbinden

#### Claude Desktop

Baue im Projektordner die Erweiterung und öffne danach `moodle-student-bridge.mcpb` per Doppelklick. Im
Formular trägst du Adresse und Token ein.

```bash
npm run mcpb
```

Hast du die spanische Originalfassung schon installiert, ersetzt diese sie (gleicher Name).

#### Claude Code

```bash
claude mcp add moodle-student --scope user -- node /pfad/zu/moodle-student-bridge/src/index.js
```

Adresse und Token kommen aus der `.env` im Projektordner. Alternativ gibt es ein [Plugin](plugin/README.md).

#### Andere Clients

Es ist ein gewöhnlicher MCP-Server und läuft auch mit **Gemini CLI, ChatGPT, VS Code Copilot, Cursor, LM Studio,
Open WebUI / Ollama, Codex CLI** und anderen: [docs/CLIENTES.md](docs/CLIENTES.md).

Jede Hochschule schaltet andere Funktionen frei. Was dein Moodle nicht unterstützt, wird ausgeblendet:
[docs/COMPATIBILIDAD.md](docs/COMPATIBILIDAD.md).

## Widgets

In Clients mit [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) (Claude, ChatGPT, VS Code …) öffnen
20 Werkzeuge eine **interaktive Ansicht im Chat**: kompakt, mit aufklappbaren Abschnitten, „Mehr anzeigen“ bei
langen Texten, echten Tabellen, hellem und dunklem Design und dem Knopf **📤 In Moodle abgeben**, wo er passt.
Alle anderen Clients bekommen denselben Inhalt als Text.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/img/vencimientos.png" alt="Widget Zeitleiste"><br><sub><b>Zeitleiste</b> · <code>proximos_vencimientos</code>: Dringlichkeit in Farbe und Knopf zum Abgeben</sub></td>
    <td width="50%" valign="top"><img src="docs/img/calendario.png" alt="Widget Kalender"><br><sub><b>Kalender</b> · <code>calendario</code>: Monatsansicht mit Filtern</sub></td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/img/tarea.png" alt="Widget Aufgabe"><br><sub><b>Aufgabe</b> · <code>ver_tarea</code>: Termine, Aufgabentext, Stand der Abgabe und Kommentar</sub></td>
    <td valign="top"><img src="docs/img/curso.png" alt="Widget Kursseite"><br><sub><b>Kursseite</b> · <code>ver_curso</code>: aufklappbare Abschnitte, ✓ für Erledigtes</sub></td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/img/calificaciones.png" alt="Widget Bewertungen"><br><sub><b>Bewertungen</b> · <code>calificaciones</code>: Kategorien, Gewichtung und Prozentwerte</sub></td>
    <td valign="top"><img src="docs/img/asistencia.png" alt="Widget Anwesenheit"><br><sub><b>Anwesenheit</b> · <code>asistencia</code>: je Abschnitt, Gesamtwert und verbleibende Fehltermine</sub></td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/img/participantes.png" alt="Widget Teilnehmer/innen"><br><sub><b>Teilnehmer/innen</b> · <code>participantes</code>: Rollen, Gruppen, letzter Zugriff und Suche</sub></td>
    <td valign="top"><img src="docs/img/conversacion.png" alt="Widget Unterhaltung"><br><sub><b>Mitteilungen</b> · <code>ver_conversacion</code>: Unterhaltung in Sprechblasen</sub></td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/img/vista-previa.png" alt="Widget Vorschau einer Aktion"><br><sub><b>Vorschau</b> · <code>preparar_*</code>: was passieren wird, Hinweise und Sperren (bestätigt wird im Chat)</sub></td>
    <td valign="top"><img src="docs/img/resultado.png" alt="Widget Ergebnis nach dem Bestätigen"><br><sub><b>Ergebnis</b> · <code>confirmar</code>: was getan wurde, mit Link zum Nachsehen</sub><br><br><img src="docs/img/inicio-movil.png" alt="Wochenübersicht im dunklen Design auf schmalem Bildschirm" width="200"><br><sub>Dunkles Design am Handy</sub></td>
  </tr>
</table>

Die Widgets bauen keine Netzwerkverbindungen auf, ändern nie etwas in Moodle und zeigen nie Testfragen.
Vollständige Liste: [docs/WIDGETS.md](docs/WIDGETS.md). <sub>Die Bilder zeigen Beispieldaten.</sub>

## Werkzeuge

Die Namen sind spanisch, aber du musst sie nicht kennen: Claude wählt sie selbst aus.

| Werkzeug | Was es tut |
|---|---|
| `fristen_suchen` | **Fristen** aus Infotexten, Ankündigungen, Syllabus, erster Präsentation und Kalender, mit Quelle |
| `schwerpunkte_suchen` | **Schwerpunkte und Anforderungen** für Klausur, Präsentation, Gruppen- oder Hausarbeit |
| `resumen_semanal` | Alles Anstehende und Neue in einem Aufruf |
| `proximos_vencimientos` | Zeitleiste: was in den nächsten N Tagen fällig ist (und was überfällig ist) |
| `calendario` | Kalender Tag für Tag: Abgaben, Tests, Termine mit Anwesenheit und Veranstaltungen; als .ics oder Abo-Link |
| `trabajos_atrasados` | Überfälliges: was noch geht, nicht abgeschickte Entwürfe und was verpasst ist |
| `listar_cursos` | Kurse, in denen du eingeschrieben bist |
| `listar_tareas` | Aufgaben je Kurs mit Terminen |
| `ver_tarea` | Aufgabentext, Bewertungsraster, Anhänge, Stand deiner Abgabe und Feedback |
| `cuestionarios` | Tests: Öffnung, Schließung, Zeitbegrenzung, Versuche und beste Note |
| `ver_curso` | Abschnitte, Materialien, Dateien und Links eines Kurses |
| `leer_archivo` | Liest PDF seitenweise (**gescannte** Seiten als Bilder), Word und Excel mit Tabellen, PowerPoint, HTML und Bilder |
| `anuncios` / `ver_discusion` | Ankündigungen und Foren |
| `notificaciones` | Die Glocke: neue Noten, Feedback, Änderungen (markiert nichts als gelesen) |
| `mensajes` / `ver_conversacion` | Unterhaltungen auflisten und lesen (markiert nichts als gelesen) |
| `calificaciones` | Bewertungen eines Kurses |
| `resumen_notas` | Gesamtnote aller Kurse auf einen Blick |
| `asistencia` | Anwesenheit je Kurs: Prozentsatz, erreichbares Maximum und wie oft du noch fehlen darfst (Standard 70 %, einstellbar) |
| `revisar_intento` | Sieht einen **beendeten** Testversuch durch: Antworten, Punkte und freigegebenes Feedback |
| `ver_actividad` | Liest eine Aktivität: Seiten, Bücher (je Kapitel), Verzeichnisse, Links, Textfelder und Dateien |
| `novedades` | Was sich in den letzten N Stunden geändert hat |
| `descargar_materiales` | Lädt Dateien eines Kurses oder Abschnitts herunter, ohne Vorhandenes zu wiederholen |
| `buscar` | Sucht ein Thema in Abschnitten, Aktivitäten, Dateien und Foren, auf Wunsch auch in PDFs und Dokumenten |
| `participantes` | Lehrende und Mitstudierende mit Rolle und letztem Zugriff |
| `mis_grupos` | Deine Gruppen mit ihren Mitgliedern |
| `archivos_privados` | Deine eigenen Dateien in Moodle |
| `quien_soy` | Mit welchem Konto du verbunden bist |
| `estado_conexion` | Diagnose: Token, Version, Modus und was dein Moodle unterstützt |

Kurse und Aufgaben lassen sich über die ID oder einen Teil des Namens angeben („physik“, „blatt 6“).

### Schnellbefehle

| Befehl | Was er tut |
|---|---|
| `/fristen` | Alle Fristen, die nächste zuerst |
| `/schwerpunkte` | Themen und Anforderungen für Klausur, Präsentation, Gruppen- oder Hausarbeit |
| `/semana` | Wochenplan: Abgaben, Tests, Termine, Anwesenheit und Prioritäten |
| `/como-voy` | Noten, Anwesenheit und Rückstände je Fach und was zuerst dran ist |
| `/ponme-al-dia` | Was sich in den letzten N Stunden geändert hat (Standard 72) |
| `/preparar-examen` | Lernplan, deine Schwachstellen nach früheren Versuchen und eine Probeklausur |
| `/revisar-tarea` | Prüft deine Arbeit gegen Aufgabentext und Bewertungsraster (gibt nie ab) |

## Nutzung auf claude.ai und am Handy (Remote-Modus)

Lass das Programm als Webserver laufen und füge es auf claude.ai als **benutzerdefinierten Connector** hinzu. Es
funktioniert dann im Browser und in der Claude-App am Handy.

```bash
node src/index.js --http --nueva-clave
```

```bash
npm run remoto
```

Der erste Befehl erzeugt `MOODLE_REMOTO_CLAVE` für die `.env`, der zweite startet den Server. Dazu brauchst du
einen Tunnel oder einen Cloud-Dienst. Die Adresse des Connectors ist
`https://deine-domain/mcp/<MOODLE_REMOTO_CLAVE>`; behandle sie wie ein Passwort. Dein Moodle-Token bleibt auf
deinem Server. Anleitung: [docs/REMOTO.md](docs/REMOTO.md).

## Schreibmodus (optional)

Mit `MOODLE_ESCRITURA=1` (oder dem Schalter *Schreibmodus aktivieren* in Claude Desktop) kommen Werkzeuge dazu,
die etwas in Moodle **ändern**:

| Werkzeug | Was es vorbereitet |
|---|---|
| `preparar_entrega` | Aufgabe abgeben oder Abgabe **ändern**: lokale Dateien, eigene Moodle-Dateien und/oder Text; `reemplazar` (ersetzen) oder `agregar` (hinzufügen) |
| `preparar_borrado_entrega` | Eigene Abgabe **löschen** |
| `preparar_mensaje` | Mitteilung senden („ich“ = deine persönlichen Notizen, eine Unterhaltungs-ID oder ein Name) |
| `preparar_publicacion_foro` | Im Forum antworten oder eine Diskussion beginnen |
| `preparar_edicion_foro` / `preparar_borrado_foro` | Eigenen Beitrag ändern oder löschen |
| `preparar_asistencia` | Anwesenheit für einen **jetzt** offenen Termin erfassen |
| `confirmar` | Führt das Vorbereitete mit seinem Code aus |
| `historial_acciones` | Was von deinem Gerät aus ausgeführt wurde |

**Immer in zwei Schritten:**

1. `preparar_*` **liest und prüft nur**. Du bekommst eine Zusammenfassung und einen Bestätigungscode (6 Zeichen,
   einmal nutzbar, 10 Minuten gültig). Spricht etwas dagegen, gibt es keinen Code.
2. `confirmar` **prüft alles noch einmal mit frischen Daten** und führt es erst dann aus. Hat sich etwas geändert,
   zum Beispiel weil die Aufgabe geschlossen wurde, bricht es ab.

**Vor einer Abgabe wird geprüft:**

- ob die Aufgabe **Online-Abgaben annimmt**, schon **geöffnet** ist, der **letzte Abgabetermin** vorbei ist oder sie **gesperrt** wurde,
- der **aktuelle Stand** und ob sie **schon bewertet** ist,
- **verspätete Abgabe**, **Gruppenabgabe** (betrifft alle in der Gruppe), **Entwürfe**, **Versuche** und **Zeitbegrenzung**,
- die **Eigenständigkeitserklärung**: Sie wird gezeigt und muss angenommen werden,
- **Dateien**: Anzahl, Größe, erlaubte Typen, leere oder doppelte Dateien und welche vorhandenen Dateien **gelöscht** werden.

Das Protokoll liegt in `~/.moodle-student-bridge/historial.jsonl` und enthält nie das Token.

## ⚠ Eingeschränkter Modus: Tests (Entwicklung und Vorführung)

> KI-Werkzeuge in Prüfungen können gegen die Prüfungsordnung verstoßen und schwere Folgen haben. Dieser Modus
> existiert **nur für Entwicklung, Forschung und Vorführung** und ist so gebaut, dass die KI dir **nicht** beim
> Beantworten hilft. **Die Verantwortung liegt allein bei dir.** Lies vorher
> [docs/MODO_RESTRINGIDO.md](docs/MODO_RESTRINGIDO.md).

Er ist aus und braucht mehrere Einstellungen zugleich. Zum **Lernen** brauchst du ihn nicht: `revisar_intento`
zeigt beendete Versuche.

## Erinnerungen am Handy (optional)

Über [ntfy](https://ntfy.sh), kostenlos und ohne Konto.

1. Installiere die App **ntfy** und abonniere ein Thema mit einem **langen, schwer zu erratenden Namen**
   (z. B. `moodle-ana-8f3k2q9z`). Wer den Namen kennt, kann mitlesen.
2. Entscheide, wo es läuft:
   - **In der Cloud mit GitHub Actions** (auch bei ausgeschaltetem Computer): Lege einen Fork an und trage unter
     *Settings → Secrets and variables → Actions* die Secrets `MOODLE_URL`, `MOODLE_TOKEN` und `NTFY_TOPIC` ein.
     Aktiviere dann die Workflows unter *Actions*. `recordatorios.yml` läuft stündlich und schickt morgens eine
     Übersicht. Die Protokolle zeigen nur die Anzahl der Meldungen, nie ihren Inhalt.
   - **Auf deinem Computer:** Führe `node src/recordar.js` stündlich und `node src/recordar.js --resumen` einmal
     täglich aus (`cron` oder Aufgabenplanung).
3. Probe ohne Versand: `npm run recordar -- --prueba`

Du bekommst eine Meldung **24 h** und **3 h** vor jeder offenen Abgabe, bei neuen **Bewertungen**, vor
**Terminen mit Anwesenheit** und eine **tägliche Übersicht**. Was du abgegeben hast, meldet sich nicht mehr.

Datenschutz: Aufgaben- und Kursnamen laufen über den ntfy-Server. Mit `NTFY_SERVER` und `NTFY_TOKEN` kannst du
einen eigenen nutzen.

## Mehrere Moodles

Trage weitere Seiten mit einer Endung in die `.env` ein (oder nutze `npm run token -- --perfil hu`):

```
MOODLE_URL=https://moodle.hochschule-a.de
MOODLE_TOKEN=...
MOODLE_NOMBRE=htw          # optional (Standard „principal“)
MOODLE_URL_HU=https://moodle.hochschule-b.de
MOODLE_TOKEN_HU=...
MOODLE_NOMBRE_HU=hu
```

Mit `sitios` und `cambiar_sitio` wechselst du. Aktiv ist immer eine Seite; beim Wechsel verfallen vorbereitete Aktionen.

## Anonymer Modus

Mit `MOODLE_ANONIMO=1` sieht die KI Mitstudierende nur als feste Aliase (`Studi-7KQ2`). Namen in mehreren
Schreibweisen und E-Mail-Adressen werden in **jeder** Ausgabe ersetzt, auch in Foren und Mitteilungen. Lehrende und
du selbst bleiben unverändert. Lassen sich die Aliase nicht laden, kommt ein Fehler statt der Namen. Manche Namen
können trotzdem stehen bleiben, zum Beispiel einzelne Vornamen oder Personen, die nicht in der Teilnehmerliste sind:
[Grenzen des anonymen Modus](PRIVACY.md#anonymer-modus-was-er-kann-und-was-nicht).

## Einstellungen

| Variable | Zweck |
|---|---|
| `MOODLE_URL`, `MOODLE_TOKEN` | Pflicht |
| `MOODLE_TZ` | Zeitzone (Standard: die des Systems) |
| `MOODLE_DESCARGAS` | Ordner für Downloads (Standard `~/Downloads/moodle-student-bridge`) |
| `MOODLE_PAGINAS_POR_LECTURA` | Gescannte PDF-Seiten pro Aufruf (Standard `5`, höchstens `20`) |
| `MOODLE_TEXTO_POR_LECTURA` | Zeichen beim ersten Lesen einer langen Datei (Standard `15000`; `60000` wie im Original) |
| `MOODLE_ASISTENCIA_MINIMA` | Verlangte Anwesenheit in Prozent (Standard `70`; `0` ohne Vorgabe) |
| `MOODLE_WIDGETS` | Daten für die Ansichten im Chat: leer = automatisch, `0` = aus, `meta` oder `structured` erzwingt einen Weg (siehe [docs/WIDGETS.md](docs/WIDGETS.md)) |
| `MOODLE_OCULTAR_NO_SOPORTADAS` | `0` zeigt auch Werkzeuge, die dein Moodle nicht unterstützt |
| `MOODLE_ESCRITURA` | `1` schaltet den Schreibmodus ein |
| `MOODLE_ANONIMO` | `1` zeigt Mitstudierende als Alias |
| `MOODLE_HISTORIAL` | Datei für das Protokoll der Schreibaktionen |
| `MOODLE_URL_<X>`, `MOODLE_TOKEN_<X>`, `MOODLE_NOMBRE_<X>`, `MOODLE_SITIO` | Weitere Moodles und das beim Start aktive |
| `NTFY_TOPIC`, `NTFY_SERVER`, `NTFY_TOKEN` | Erinnerungen |
| `RECORDAR_HORAS`, `INTERVALO_MIN` | Wann erinnert wird (Standard `24,3` und `60`) |
| `RECORDAR_ASISTENCIA` | `0` schaltet die Meldung vor Terminen ab |
| `MOODLE_MODO_RESTRINGIDO`, `MOODLE_ACEPTO_RESPONSABILIDAD` | Eingeschränkter Modus, siehe [Anleitung](docs/MODO_RESTRINGIDO.md) |

Umgebungsvariablen haben Vorrang vor der `.env`.

## Sicherheit

- Das Token ist fast so mächtig wie dein Passwort. **Lade die `.env` nie hoch** und füge das Token nie in Chats ein.
- Widerrufen: Moodle → Einstellungen → **Sicherheitsschlüssel** → Schlüssel des mobilen Dienstes zurücksetzen. Fehlt
  die Seite, ändere dein Passwort und melde dabei alle Apps ab, oder wende dich an den Support.
- `leer_archivo` lädt nur Dateien aus dem eingerichteten Moodle.
- Abgaben lehnen sensible Dateien ab (versteckte Ordner, `.env`, Schlüssel, Browserprofile …), auch wenn ein
  bösartiges Dokument Claude dazu bringen will.
- Es gibt eine geschlossene Liste erlaubter Moodle-Funktionen; im Lesemodus ist keine schreibende dabei.
- Das Token wird aus allen Ausgaben, Fehlern und Protokollen entfernt.
- Mehr dazu: [SECURITY.md](SECURITY.md) und [Datenschutz](PRIVACY.md).

## Entwicklung

```bash
npm test
```

```bash
npm run probar -- ver_tarea '{"tarea":"projekt"}'
```

Der erste Befehl führt die Tests ohne Netz aus, der zweite ruft ein Werkzeug mit deinem Moodle auf. Mitmachen:
[CONTRIBUTING.md](CONTRIBUTING.md).

## Lizenz und Dank

MIT-Lizenz, siehe [LICENSE](LICENSE). Programm und Idee: [MattSeb15](https://github.com/MattSeb15/moodle-student-bridge).
