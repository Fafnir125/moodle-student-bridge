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
  Datenschutzregeln. Im anonymen Modus erscheinen Mitstudierende als Alias (`Studi-XXXX`), mit den
  [Grenzen unten](#anonymer-modus-was-er-kann-und-was-nicht).
- **Sonst nirgendwohin.** Keine Statistik, keine Telemetrie. Einzige Ausnahme sind die freiwilligen Erinnerungen: Sie
  schicken Namen von Aufgaben und Kursen an den eingestellten ntfy-Server (Standard `https://ntfy.sh`).

## Anonymer Modus: was er kann und was nicht

Der anonyme Modus verringert, wie viele Namen die KI sieht. Er ist **keine Garantie**, dass kein Name durchkommt. Er
vergleicht Texte mit den Teilnehmerlisten deiner Kurse.

**Ersetzt wird** ein Name, sobald Vor- und Nachname zusammenstehen:

- auch in Teilen („Vorname + ein Nachname“) und in umgekehrter Reihenfolge, mit oder ohne Komma
- auch mit Bindestrich, Zeilenumbruch oder in zwei Tabellenspalten
- auch mit ae statt ä, ss statt ß oder ohne Akzente
- E-Mail-Adressen, die Moodle kennt oder die aus Vor- und Nachname bestehen

**Stehen bleiben können:**

- **Personen, die nicht in der Teilnehmerliste sind:** abgemeldete oder frühere Mitstudierende, Gäste, Personen aus
  Gruppen, die Moodle dir nicht zeigt, und alle aus Kursen mit gesperrter Teilnehmerliste. Wie viele Listen nicht
  lesbar sind, zeigt `estado_conexion`.
- **Ein weiterer Nachname, den Moodle nicht kennt,** wenn er ohne Bindestrich hinter dem Namen steht:
  `Studi-XXXX Beispiel`. Er lässt sich nicht sicher von einem normalen Wort unterscheiden.
- **Einzelne Wörter:** nur der Vorname, nur der Nachname, Spitznamen. Auch wer in Moodle nur ein Wort als Namen hat.
- **Initialen und Tippfehler:** „M. Testmann“ oder falsch geschriebene Namen.
- **Namen in Links und in Dateinamen** mit Bindestrich, Unterstrich oder Punkt (`Testmann_Mira.pdf`). Würden sie
  ersetzt, ließe sich die Datei nicht mehr öffnen.
- **Bilder, gescannte Seiten und heruntergeladene Dateien:** Darin wird nichts ersetzt.

Lehrende und du selbst bleiben absichtlich sichtbar. Selten wird zu viel ersetzt, etwa wenn jemand anderes genauso heißt.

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
