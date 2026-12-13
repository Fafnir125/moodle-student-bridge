# Datenschutz

_Stand: 13. Dezember 2026_

Moodle Student Bridge ist ein quelloffener MCP-Server. Das Original stammt von MattSeb15, dies ist eine deutsche Fassung.
Es gibt keinen Server des Projekts: Das Programm läuft auf deinem Computer oder auf einem Server, den du selbst einrichtest.

## Welche Daten verarbeitet werden

- **Adresse deines Moodle und dein Token der mobilen App.** Beides gibst du ein; genutzt wird es nur für die
  Schnittstelle deines eigenen Moodle.
- **Daten aus deinem Moodle-Konto**, wenn die KI ein Werkzeug aufruft: Kurse, Aufgaben, Termine, Noten, Anwesenheit,
  Foren, Mitteilungen, Benachrichtigungen, Teilnehmende, Dateien und Angaben zu Tests.
- **Aktionen, die du bestätigst** (nur im Schreibmodus), jeweils mit Bestätigungscode.

## Wohin sie gehen

- **An dein Moodle**, um zu lesen und bestätigte Aktionen auszuführen.
- **An das KI-Programm, das du nutzt** (z. B. Claude), damit es dir antworten kann. Dafür gelten dessen
  Datenschutzregeln. Im anonymen Modus erscheinen Mitstudierende als Alias (`Studi-XXXX`).
- **Sonst nirgendwohin.** Keine Statistik, keine Telemetrie. Einzige Ausnahme sind die freiwilligen Erinnerungen: Sie
  schicken Namen von Aufgaben und Kursen an den eingestellten ntfy-Server (Standard `https://ntfy.sh`).

## Was gespeichert wird und wie lange

- **Auf deinem Computer:** Das Token liegt in den Einstellungen deines Clients oder in der `.env`. Das Protokoll
  ausgeführter Schreibaktionen (ohne Token) liegt in `~/.moodle-student-bridge/historial.jsonl`, bis du es löschst.
  Gelesene und heruntergeladene Dateien liegen im Ordner Downloads.
- **Auf deinem Server (Remote-Modus):** Das Token liegt nur im Arbeitsspeicher, in einer geschützten Datei `token.json`
  oder als Variable in deinem Render-Dienst, je nach Einrichtung. Temporäre Links gelten wenige Minuten und einmal.
- **Im Arbeitsspeicher:** Angaben zu Kursen und ihrem Aufbau bis zu 5 Minuten, zuletzt gelesene Dateien bis zu 10 Minuten
  (höchstens 40 MB), für die Suche ausgelesene Texte bis zum Beenden des Programms.

## Daten löschen

Entferne die Erweiterung oder das Plugin, lösche `~/.moodle-student-bridge/` und widerrufe das Token in Moodle
(Einstellungen → Sicherheitsschlüssel). Einen Remote-Server löschst du samt gespeichertem Token beim Anbieter.

## Kontakt

Über ein [Issue](https://github.com/Fafnir125/moodle-student-bridge/issues). Sicherheitsfragen: [SECURITY.md](SECURITY.md).
