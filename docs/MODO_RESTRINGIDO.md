# Eingeschränkter Modus: Tests

> **Lies das ganz, bevor du ihn aktivierst.**

## Wofür es ihn gibt

Der eingeschränkte Modus dient **Entwicklung, Forschung und Vorführung**. Er zeigt, dass ein MCP-Server einen
komplizierten Ablauf in Moodle von Anfang bis Ende bedienen kann (Versuch starten, blättern, Antworten speichern,
abschicken), mit Bestätigungen, Grenzen und Protokoll. **Er ist nicht dazu da, dir bei Prüfungen zu helfen**, und so
gebaut, dass er es nicht kann.

**Vertretbare Nutzung:**
- Übungstests, die nicht in die Note eingehen
- ein eigenes Test-Moodle (z. B. in Docker) oder ein Übungskurs
- Prüfungen, bei denen die Lehrperson dieses Werkzeug ausdrücklich und schriftlich erlaubt hat

Jede andere Nutzung ist **allein deine Entscheidung und Verantwortung**.

## Wie verhindert wird, dass die KI hilft

- **Blindmodus.** Während eines Versuchs bekommt die KI **nie den Fragetext oder den Text der Antworten**. Sie sieht nur
  Nummer, Fragetyp, Buchstaben der Antworten (`a, b, c …`) und was markiert ist. Du liest die Fragen in Moodle und
  nennst den Buchstaben.
- **Kein Herantasten.** Teiltreffer werden nicht angenommen, und Fehlermeldungen verraten keine Antworten.
- **Anweisungen an die KI.** Sie darf dich nicht bitten, Fragen zu kopieren. Fügst du welche ein, darf sie nicht
  antworten, nichts vorschlagen und keine Hinweise geben.
- **Risiken bei jedem Versuch annehmen.** Vor dem Start werden die Risiken gezeigt; du musst ihnen ausdrücklich
  zustimmen (`acepto_riesgos`).
- **Mehrfach gesichert.** Standardmäßig aus. Nötig sind `MOODLE_MODO_RESTRINGIDO=1`, `MOODLE_ESCRITURA=1` und
  `MOODLE_ACEPTO_RESPONSABILIDAD=si`; auf einem Remote-Server zusätzlich `MOODLE_REMOTO_ESCRITURA=1` und
  `MOODLE_REMOTO_RESTRINGIDO=1`. Im Formular von Claude Desktop lässt er sich nicht einschalten.
- **Nichts wird umgangen.** Safe Exam Browser, sicheres Fenster und Prüfungsaufsicht (Proctoring) sperren den Modus. Als
  Kennwort gilt nur das von der Lehrperson.
- **Zwei Schritte** für Start (verbraucht einen Versuch, die Uhr läuft) und Abschicken (endgültig). Alles wird lokal
  protokolliert.

Keine Schranke ist perfekt: Kopierst du Fragen selbst in eine andere KI, kann dieses Programm das nicht verhindern.
Genau das ahnden Prüfungsordnungen.

## Risiken, die du trägst

1. **Folgen im Studium.** Viele Hochschulen werten KI oder externe Werkzeuge in Prüfungen als schweren Verstoß: nicht
   bestandene Prüfung, nicht bestandener Kurs oder Ausschluss, auch wenn die KI nichts beantwortet hat.
2. **Spuren in Moodle.** Solche Versuche erscheinen als Zugriff über den Webservice oder die mobile App, mit Datum,
   Uhrzeit und IP-Adresse. Lehrende und Hochschule können das sehen.
3. **Verlust des Versuchs.** Ein Fehler im Netz, in Moodle oder im Programm kann den Versuch unvollständig lassen. Die
   Uhr läuft weiter. Es gibt keine Garantie (MIT-Lizenz).
4. **Daten an Dritte.** Was du in den Chat schreibst, geht an den Anbieter der KI. Prüfungsinhalte aus Moodle zu
   kopieren kann gegen Regeln oder Rechte verstoßen.
5. **Haftung.** Die Autorinnen, Autoren und Mitwirkenden haften nicht für die Nutzung dieses Modus und ihre Folgen.

Zum Lernen brauchst du ihn nicht: `revisar_intento` zeigt beendete Versuche. Stand: **Beta**.
