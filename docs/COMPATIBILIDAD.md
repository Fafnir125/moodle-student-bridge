# Kompatibilität zwischen Hochschulen

Jede Hochschule hat ihre eigene Moodle-Version und entscheidet, was für die mobile App freigegeben ist. Deshalb kann
ein Werkzeug an einer Hochschule funktionieren und an einer anderen fehlen.

## So passt sich die Bridge an

- **Beim Verbinden** liest sie die Moodle-Version und die Liste der Funktionen, die dein Token nutzen darf.
- **Was nicht funktionieren würde, wird ausgeblendet**, damit die KI es gar nicht erst versucht. Mit
  `MOODLE_OCULTAR_NO_SOPORTADAS=0` siehst du trotzdem alles.
- **`estado_conexion`** zeigt, was geht, was fehlt und was ausgeblendet ist.
- **Klare Meldungen:** Fehlt eine Funktion, ist sie gesperrt oder fehlen Rechte, steht das im Fehler.
- Beim Wechsel der Seite (`cambiar_sitio`) wird die Liste neu angepasst.

Einzige Voraussetzung ist der Zugriff über die **offizielle Moodle-App**. Schnelltest: Funktioniert die App mit deinem
Moodle, funktioniert auch die Bridge.

## Sprache des Moodle

Die Ausgaben sind deutsch, egal in welcher Sprache dein Moodle läuft. Texte, die direkt aus Moodle kommen (Aufgaben,
Status, Fehlermeldungen), bleiben, wie sie sind. Termintitel, Anwesenheitsstatus und Anmelde-Hinweise werden auf
Deutsch, Spanisch und Englisch erkannt.

## Getestete Hochschulen

| Hochschule | Moodle-Version | Anmeldung | Was funktioniert | Getestet |
|---|---|---|---|---|
| Universidad Técnica de Ambato (Original, spanisch) | – | Microsoft (SSO) | funktioniert, laut Originalprojekt | 2026 |

Die deutsche Fassung wurde bisher nur mit einem nachgebauten Moodle getestet. Rückmeldungen sind willkommen: Füge in
einem Issue die Ausgabe von `estado_conexion` ein, **ohne Namen und ohne Token**.

## Bekannte Einschränkungen

- **Anwesenheit** braucht das Plugin `mod_attendance`; fehlt es, sagt das Werkzeug Bescheid.
- **Eigene Dateien** gehen nur, wenn die Hochschule sie aktiviert hat.
- **Token mit SSO** (Microsoft/Google): Der Link `moodlemobile://token=…` muss an einem Computer kopiert werden. Siehe
  [REMOTO.md](REMOTO.md#token-erneuern-ohne-die-einstellungen-anzufassen).
