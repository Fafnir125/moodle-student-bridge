# Mitmachen

Issues und Pull Requests sind auf Deutsch oder Englisch willkommen. Was nicht nur die deutsche Fassung betrifft, passt
besser ins [Originalprojekt](https://github.com/MattSeb15/moodle-student-bridge).

## ⚠ Teile nie dein Token

Füge weder Token noch `.env`, Links mit `moodlemobile://token=...` oder Bildschirmfotos davon ein. Ist es passiert, setze
das Token zurück ([SECURITY.md](SECURITY.md)). Lass auch Namen, Noten und E-Mail-Adressen anderer weg.

## Einrichten

```bash
git clone https://github.com/Fafnir125/moodle-student-bridge.git
cd moodle-student-bridge
npm install
npm test
```

Nötig ist Node.js ab 20.12. Einen Build-Schritt gibt es nicht. Die Tests brauchen kein Netz und kein echtes Moodle.

## Aufbau

| Pfad | Inhalt |
|---|---|
| `src/index.js` | MCP-Server und lesende Werkzeuge |
| `src/moodle.js` | Moodle-Client, Zwischenspeicher, Text aus HTML und Office-Dateien |
| `src/archivos.js` | PDF, Word und Bilder für die KI aufbereiten |
| `src/paralelo.js` | Gleichzeitige Abfragen mit Obergrenze |
| `src/estudio.js`, `src/organizacion.js`, `src/asistencia.js` | Lernen, Planen, Anwesenheit |
| `src/escritura.js` | Schreibmodus: Prüfungen, Bestätigung, Aktionen |
| `src/widgets.js` | Interaktive Ansichten |
| `src/remoto.js` | Remote-Modus |
| `src/recordar.js` | Erinnerungen über ntfy |
| `test/` | Tests (`node:test`) |

## Regeln

- **Standardmäßig nur lesen.** Was Moodle ändert, gehört in `src/escritura.js`, nur mit `MOODLE_ESCRITURA=1` und immer in
  zwei Schritten: `preparar_*` prüft, `confirmar` prüft erneut und führt aus.
- **Regeln von Moodle achten**, nie umgehen.
- **Namen von Werkzeugen, Parametern und Variablen bleiben spanisch**, damit bestehende Einrichtungen weiterlaufen.
  Ausgaben und Kommentare sind deutsch. Testdaten sind teils spanisch, weil auch spanische Moodles funktionieren sollen.
- Zu jeder Änderung gehört ein Test. Schreibaktionen werden nur gegen das nachgebaute Moodle getestet.
- So wenige Abhängigkeiten wie möglich.

Bei neuen Werkzeugen: Tabelle in `README.md`, Liste `tools` in `manifest.json` und `src/anotaciones.js` ergänzen.

## Veröffentlichen

1. Version anpassen in `package.json`, `manifest.json`, `src/index.js` und beiden `plugin.json`; Eintrag in `CHANGELOG.md`.
2. Ein Tag `vX.Y.Z` startet den Workflow: Er testet, baut die `.mcpb` und legt ein GitHub-Release an. Auf npm wird
   **nichts** veröffentlicht, weil der Paketname dem Originalprojekt gehört.
