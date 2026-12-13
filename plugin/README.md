# Moodle Student Bridge · Claude-Plugin (deutsche Fassung)

![Moodle Student Bridge](logo.png)

Nutze Claude mit deinem eigenen Moodle: Fristen, Aufgaben, Noten, Anwesenheit, Kursdateien (Word, Excel und PDF, auch
gescannt), Ankündigungen, Foren und Mitteilungen. Viele Antworten kommen als interaktive Widgets.

Das Plugin startet den quelloffenen MCP-Server auf deinem Computer. `npx` lädt ihn dafür direkt aus
[diesem GitHub-Repo](https://github.com/Fafnir125/moodle-student-bridge). Es ist nicht mit Moodle Pty Ltd verbunden.

## Installieren

In Claude Code:

```
/plugin install moodle-student-bridge --marketplace Fafnir125/moodle-student-bridge
```

Danach fragt Claude nach:

- **Adresse deines Moodle**, z. B. `https://moodle.deine-hochschule.de`
- **Token der mobilen App**: Es wird im sicheren Speicher deines Systems abgelegt. Wie du es bekommst, steht im
  [README](https://github.com/Fafnir125/moodle-student-bridge#1-token-holen).
- optional Zeitzone, Schreibmodus, anonymer Modus, gescannte PDF-Seiten pro Aufruf und Mindestanwesenheit

Nötig sind Node.js ab 20.12 und Git.

## Was es tut

- Es liest deine Moodle-Daten nur, wenn Claude ein Werkzeug aufruft, mit deinem eigenen Token.
- Es verbindet sich nur mit deinem Moodle, dazu zum Herunterladen mit GitHub und der npm-Registry.
- Standardmäßig wird nur gelesen. Im Schreibmodus braucht jede Änderung Vorschau und Bestätigungscode.
- Bestätigte Aktionen stehen ohne Token in `~/.moodle-student-bridge/historial.jsonl`.

[Datenschutz](https://github.com/Fafnir125/moodle-student-bridge/blob/main/PRIVACY.md) ·
[Probleme melden](https://github.com/Fafnir125/moodle-student-bridge/issues) · MIT-Lizenz, Original von MattSeb15
