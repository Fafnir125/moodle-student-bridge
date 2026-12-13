# Anwendungsbeispiele

Was du machen kannst, wenn Claude Zugriff auf dein Moodle hat. Die Beispiele kannst du so übernehmen. Claude
wählt die passenden Werkzeuge selbst; du schreibst einfach ganz normal.

> Alle Namen, Kurse und Noten hier sind **erfunden**.

**Inhalt**

1. [Die Woche planen](#1-die-woche-planen)
2. [Eine Aufgabe verstehen](#2-eine-aufgabe-verstehen)
3. [Mit den Kursmaterialien lernen](#3-mit-den-kursmaterialien-lernen)
4. [Die eigene Arbeit vor der Abgabe prüfen](#4-die-eigene-arbeit-vor-der-abgabe-prüfen)
5. [Sicher abgeben, ändern und löschen](#5-sicher-abgeben-ändern-und-löschen)
6. [Noten und Leistungsstand](#6-noten-und-leistungsstand)
7. [Prüfungen und Tests](#7-prüfungen-und-tests)
8. [Gruppenarbeit](#8-gruppenarbeit)
9. [Anwesenheit](#9-anwesenheit)
10. [Ankündigungen, Benachrichtigungen und Mitteilungen](#10-ankündigungen-benachrichtigungen-und-mitteilungen)
11. [Erinnerungen am Handy](#11-erinnerungen-am-handy)
12. [Mehreres kombinieren](#12-mehreres-kombinieren)
13. [Was nicht geht](#13-was-nicht-geht)
14. [Gut zu wissen](#14-gut-zu-wissen)

---

## 1. Die Woche planen

> **Du:** Was muss ich diese Woche abgeben?

Claude nutzt `resumen_semanal` und antwortet etwa so:

> **Anstehend (4):**
> - 🔴 **Übungsblatt 6 – Arrays und Listen** (Programmierung): Sonntag 23:59, noch 2 Tage
> - **Laborbericht 3** (Physik): Montag 07:00
> - **Präsentation** und **Projektbericht** (Logik): Dienstag 10:00
>
> **⚠ Überfällig:** Übungsblatt 5 – Dateien (gestern)
>
> **Neu:** „Übung 2“ in Algebra wurde bewertet.

Weitere Beispiele:

- *„Mach mir einen Plan für diese Woche. Ich habe montags bis freitags von 18 bis 21 Uhr Zeit. Was früher fällig ist und mehr zählt, zuerst.“*
- *„Was hat sich seit gestern in meinen Kursen geändert?“* (`novedades`)
- *„Zeig mir den Kalender der nächsten Woche mit Terminen und Abgaben.“* (`calendario`)
- *„Exportiere meine Abgaben für meinen Kalender.“* Du bekommst eine `.ics`-Datei mit Erinnerungen oder den offiziellen Abo-Link von Moodle, der sich selbst aktualisiert.
- *„Was ist überfällig? Was kann ich noch verspätet abgeben?“* (`trabajos_atrasados`)
- *„Ist in den nächsten 24 Stunden etwas fällig?“*

## 2. Eine Aufgabe verstehen

> **Du:** Erklär mir die Aufgabe zum Physikprojekt. Was wird verlangt und wie wird bewertet?

`ver_tarea` liest Aufgabentext, **Bewertungsraster**, Anhänge und Abgaberegeln:

> **Projekt** – fällig Montag 08:00
> - Bericht als **PDF** über Stromkreise mit je 3 gelösten Aufgaben pro Thema
> - **Bewertungsraster:** Inhalt, Aufbau, Quellen nach **APA**, Schaltbilder
> - **Abgabe:** 1 Datei `.pdf`, höchstens 25 MB, **Gruppenabgabe**, höchstens 3 Versuche

- *„Mach aus dem Bewertungsraster eine Checkliste.“*
- *„Lies das angehängte PDF und sag mir, wie viele Aufgaben es sind und wie die Dateien heißen sollen.“*
- *„Muss ich bei ‚Übung im Seminar 3‘ etwas hochladen?“* Manche Aufgaben sind „offen“, nehmen aber keine Online-Abgabe an. Claude sagt dir das.

## 3. Mit den Kursmaterialien lernen

- *„Fasse das PDF zu den Keplerschen Gesetzen auf einer Seite zusammen, mit den wichtigsten Formeln.“*
- *„Lies vom Skript nur die Seiten 40 bis 55.“*
- *„Mach mir 10 Übungsfragen zu den Folien ‚Elektrisches Feld‘, Lösungen am Ende.“*
- *„Was habe ich im letzten Logik-Test falsch gemacht? Erklär mir jede Frage.“* `revisar_intento` zeigt deine Antworten und Punkte. Sind die richtigen Lösungen ausgeblendet, sagt Claude das und erklärt das Thema trotzdem.
- *„Lies Kapitel 3 aus dem Buch ‚Elektrostatik‘.“*
- *„Lade alle PDFs aus dem Abschnitt ‚Woche 5‘ herunter.“* Sie landen unter `Downloads/moodle-student-bridge/<Kurs>/<Abschnitt>/`; beim nächsten Mal kommt nur Neues dazu.
- *„In welcher Datei wird das Ohmsche Gesetz erklärt? Suche auch in den PDFs.“* (`buscar` mit `en_archivos`)

## 4. Die eigene Arbeit vor der Abgabe prüfen

> **Du:** Prüfe meinen Bericht `~/Documents/bericht_physik.pdf` gegen das Bewertungsraster. Was fehlt?

> **Claude:**
> - ✅ Strom, Widerstand und Leistung sind vollständig.
> - ⚠ „Leistung“: 2 Aufgaben vorhanden, 3 verlangt.
> - ⚠ Quellen: 2 Angaben sind nicht im APA-Format.
> - ⚠ Schaltbilder bringen Punkte, es gibt aber keine.

`preparar_entrega` prüft außerdem Dateityp, Größe und Anzahl, **ohne etwas abzugeben**.

## 5. Sicher abgeben, ändern und löschen

> Dafür muss der [Schreibmodus](../README.md#schreibmodus-optional) eingeschaltet sein.

Immer in **zwei Schritten**: erst die Vorschau, dann deine Bestätigung.

> **Du:** Gib `~/Documents/blatt6.zip` bei Übungsblatt 6 ab.
>
> **Claude:** **Abgabe vorbereiten: Übungsblatt 6**
> - Offen: Du kannst abgeben. Danach: 1 Datei, `blatt6.zip` (84 KB)
> - ⚠ Diese Aufgabe nutzt **keine Entwürfe**: Beim Speichern ist sie direkt **zur Bewertung abgegeben**.
>
> Soll ich die Abgabe bestätigen?
>
> **Du:** Ja.

Hinweise und Sperren, die dir begegnen können:

| Situation | Was passiert |
|---|---|
| Letzter Abgabetermin vorbei | ⛔ Geschlossen, Moodle nimmt nichts mehr an |
| Fällig gewesen, aber noch offen | ⚠ Wird als verspätet markiert |
| Gruppenabgabe | 👥 Ersetzt die Abgabe der ganzen Gruppe |
| Zu viele, zu große oder leere Dateien, falscher Typ | ⛔ Kein Bestätigungscode |
| Schon bewertet | ⚠ Eine Änderung kann eine neue Durchsicht auslösen |
| Zeitbegrenzung | ⏱ Beim Bestätigen startet die Uhr |
| Eigenständigkeitserklärung | 📜 Wird gezeigt und muss angenommen werden |

- *„Ich habe die falsche Datei abgegeben, ersetze sie durch `bericht_v2.pdf`.“*
- *„Lösche meine Abgabe von Blatt 6.“* Das lässt sich nicht rückgängig machen; Claude sagt dir, bis wann du neu abgeben kannst.
- *„Was habe ich diese Woche über Claude abgegeben oder geändert?“* (`historial_acciones`)

## 6. Noten und Leistungsstand

- *„Wie stehe ich in Physik?“* (`calificaciones`)
- *„Vergleiche meine Noten in allen Fächern. Wo bin ich am schwächsten?“* (`resumen_notas`)
- *„Was brauche ich in der Abschlussprüfung, um zu bestehen?“*
- *„Ist mein Projekt schon bewertet? Welches Feedback gab es?“*

## 7. Prüfungen und Tests

- *„Wann öffnet der nächste Logik-Test und wie lange dauert er?“* (`cuestionarios`)
- *„Habe ich einen angefangenen Test, der noch nicht beendet ist?“*
- *„Bereite mich auf Einheit 4 vor: Such die Materialien heraus und mach eine Probeklausur mit 15 Fragen.“*

## 8. Gruppenarbeit

- *„Mit wem bin ich in der Analysis-Gruppe?“* (`mis_grupos`)
- *„Wer unterrichtet Physik und wann war die Person zuletzt online?“* (`participantes`)
- *„Schreib einen Entwurf für meine Gruppe, der die Teile des Projekts verteilt.“*

Als Studierende siehst du in Moodle nur die Mitglieder **deiner eigenen** Gruppen.

## 9. Anwesenheit

> **Du:** Wie steht es um meine Anwesenheit? Ich brauche 80 %.

> **Claude:**
> - ✅ **Chemie:** 95 %, du kannst bei 2 der 6 restlichen Termine fehlen.
> - 🟡 **Statistik:** 82 %, nur noch 1 Fehltermin.
> - ⛔ **Geschichte:** 70 %, die 80 % sind nicht mehr erreichbar.
> - 📍 **Statistik:** Gerade ist ein Termin zum Erfassen offen (10:00–10:15).

Mit Schreibmodus: *„Trag mich für den aktuellen Termin als anwesend ein.“* Claude zeigt Termin und Status und
erfasst erst nach deiner Bestätigung. Trage dich nur ein, wenn du wirklich da bist.

## 10. Ankündigungen, Benachrichtigungen und Mitteilungen

- *„Gibt es seit gestern etwas Neues in Moodle?“*
- *„Wurde eine Terminänderung angekündigt?“*
- *„Habe ich ungelesene Mitteilungen von Lehrenden?“*

Nichts davon wird als gelesen markiert. Mit Schreibmodus außerdem:

- *„Schick mir selbst eine Notiz: Donnerstag Taschenrechner mitnehmen.“*
- *„Frag in Physik nach, ob der Bericht auch im IEEE-Format sein darf.“* Claude zeigt Text und Empfänger, **bevor** etwas gesendet wird.

## 11. Erinnerungen am Handy

Über [ntfy](../README.md#erinnerungen-am-handy-optional) bekommst du Meldungen, ohne Claude oder Moodle zu öffnen:
24 h und 3 h vor jeder offenen Abgabe, bei neuen Noten und jeden Morgen eine Übersicht.

## 12. Mehreres kombinieren

- **Prüfungswoche:** *„Nächste Woche habe ich Prüfungen. Welche Tests öffnen, welche Themen kommen dran, wie waren meine bisherigen Noten? Mach einen Plan mit Schwerpunkt auf meinen schwachen Fächern.“*
- **Nach Krankheit:** *„Ich war 4 Tage krank. Was habe ich verpasst und was kann ich noch abgeben?“*
- **Vor dem Schlafen:** *„Ist morgen vor 12 Uhr etwas fällig? Falls abgegeben, stimmt die Datei?“*
- **Semesterüberblick:** *„Mach mir einen Bericht über alle Fächer: Noten, Abgaben und was noch fehlt.“*

## 13. Was nicht geht

- Mitglieder **fremder Gruppen** oder andere verborgene Daten sehen.
- **Tests für dich lösen.**
- Eine gesperrte Abgabe **wieder öffnen** oder Fristen verlängern. Das können nur Lehrende.
- Die **Regeln von Moodle umgehen**.
- Ohne freigeschaltete **mobile App** an deiner Hochschule arbeiten.

## 14. Gut zu wissen

- Nutze es zum **Verstehen, Planen und Prüfen**. Was du abgibst, muss deine eigene Arbeit sein.
- **Lies immer die Vorschau**, besonders bei Gruppenabgaben und verspäteten Abgaben.
- **Dein Token ist wie dein Passwort.** Siehe [SECURITY.md](../SECURITY.md).
