# Sicherheit

## Dein Token

Das Token der mobilen App ist fast so mächtig wie dein Passwort.

- Füge es **nie** in Issues, Pull Requests, Bildschirmfotos oder Chats ein.
- Speichere es nur in der `.env` (von git und dem `.mcpb`-Paket ausgeschlossen) oder in den Secrets von GitHub Actions.
- Ist es bekannt geworden: Moodle → Einstellungen → **Sicherheitsschlüssel** → Schlüssel des mobilen Dienstes
  zurücksetzen und mit `npm run token` ein neues holen.

## Was das Programm tut und was nicht

- Standardmäßig **liest** es nur, mit deinem eigenen Token.
- Der Schreibmodus (`MOODLE_ESCRITURA=1`) ist aus. Jede Aktion läuft in zwei Schritten: eine Vorschau, die nur liest und
  prüft, und eine Bestätigung mit einem Code, der einmal und 10 Minuten lang gilt. Vor dem Ausführen wird alles noch
  einmal geprüft. Das lokale Protokoll enthält nie das Token.
- Abgaben laden nie sensible Dateien hoch (versteckte Ordner, `.env`, Schlüssel, Zugangsdaten, Browserprofile,
  Programmdaten), auch wenn ein bösartiges Dokument das verlangt.
- Je Modus gibt es eine geschlossene Liste erlaubter Moodle-Funktionen. Das Token wird aus jeder Ausgabe entfernt.
- Der eingeschränkte Modus für Tests ist mehrfach gesichert: [docs/MODO_RESTRINGIDO.md](docs/MODO_RESTRINGIDO.md).
- Es gibt keinen eigenen Server des Projekts. Ziele sind nur dein Moodle und, falls eingeschaltet, dein ntfy-Server.
- GitHub Actions gibt keine Namen von Aufgaben oder Kursen und keine Noten aus.

## Sicherheitslücke melden

Betrifft sie das Programm allgemein, melde sie vertraulich beim
[Originalprojekt](https://github.com/MattSeb15/moodle-student-bridge/security/advisories/new). Betrifft sie nur diese
deutsche Fassung, öffne ein Issue **ohne Einzelheiten** und bitte um Kontakt. Füge nie echte Tokens ein.
