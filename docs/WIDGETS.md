# Widgets (MCP Apps)

Manche Werkzeuge zeigen im Chat eine **interaktive Ansicht** im Moodle-Stil. Sie nutzen die offizielle Erweiterung
[MCP Apps](https://github.com/modelcontextprotocol/ext-apps).

| Werkzeug | Widget |
| --- | --- |
| `proximos_vencimientos` | Zeitleiste nach Tagen, Dringlichkeit in Farbe und **📤 In Moodle abgeben** |
| `calendario` | Monatsansicht mit Filtern (auf schmalen Bildschirmen als Tagesliste) |
| `listar_cursos` | Kurskarten mit Fortschritt und Suche |
| `participantes` | Tabelle mit Rollen, Gruppen und letztem Zugriff, Suche und Rollenfilter |
| `calificaciones` | Bewertungen in aufklappbaren Kategorien, Feedback eingeklappt |
| `resumen_notas` | Alle Fächer, von der niedrigsten zur höchsten Note |
| `ver_tarea` | Termine, Aufgabentext, Stand der Abgabe und Kommentar der Lehrperson |
| `asistencia` | Eine Spalte je Anwesenheitsliste und eine für den **Gesamtwert**; Balken mit Linie für das Minimum (`MOODLE_ASISTENCIA_MINIMA`), verbleibende Fehltermine und offene Termine |
| `resumen_semanal` | Startseite: Zähler, Überfälliges, Anstehendes, Ankündigungen und ungelesene Benachrichtigungen |
| `trabajos_atrasados` | Was noch geht, nicht abgeschickte Entwürfe, Geschlossenes und Tests ohne Versuch |
| `ver_curso` | Kursseite: aufklappbare Abschnitte, ✓ für Erledigtes, Dateien und Suche |
| `mensajes` | Unterhaltungen mit Anzahl der ungelesenen Mitteilungen |
| `ver_conversacion` | Unterhaltung in Sprechblasen, nach Tagen gruppiert |
| `anuncios` | Neue Ankündigungen mit Kursfilter |
| `ver_discusion` | Diskussion mit eingerückten Antworten und Anhängen |
| `notificaciones` | Die Moodle-Glocke mit Filter für Ungelesenes |
| `mis_grupos` | Deine Gruppen je Kurs mit Mitgliedern |
| `archivos_privados` | Eigene Dateien nach Ordnern, mit Suche und Sortierung |
| `confirmar` | Ergebnis der Aktion mit Link zum Nachsehen in Moodle |
| `preparar_*` | **Vorschau** der Aktion mit Hinweisen und Sperren. Ohne Bestätigungsknopf: Bestätigt wird immer im Chat |

## Welche Clients sie zeigen

Alle mit MCP Apps, zum Beispiel Claude, ChatGPT und VS Code. Die übrigen bekommen denselben Inhalt als Text. Auch die KI
erhält immer den Text.

## Was die KI liest

Die KI bekommt den kurzen Text. Die ausführlichen Daten gehen getrennt ans Widget und kosten keine Token:

| Client | Daten fürs Widget | Liest die KI sie mit? |
| --- | --- | --- |
| Claude, Claude Code, VS Code und alle übrigen | `_meta` | nein |
| ChatGPT, Cursor | `structuredContent`, weil sie `_meta` nicht zuverlässig weitergeben | ja |

Mit `MOODLE_WIDGETS` änderst du das: `0` schickt keine Daten (das Widget zeigt dann nur den Text), `meta` und
`structured` erzwingen einen der beiden Wege.

## Datenschutz und Sicherheit

- Widgets bauen keine Netzwerkverbindungen auf: Ihre Sicherheitsrichtlinie (CSP) erlaubt keine Domain.
- Ihre Daten laufen durch denselben Filter wie der Text: nie mit Token, im anonymen Modus nur mit Alias.
- Knöpfe öffnen Moodle im Browser mit deiner eigenen Anmeldung. Dateien lädst du dort hoch.
- Kein Widget zeigt oder beantwortet Testfragen, und keines ändert etwas in Moodle.
