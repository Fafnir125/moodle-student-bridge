// Schnellbefehle (MCP-Prompts). Clients, die das unterstützen, zeigen sie als Kürzel, z. B. /semana oder /como-voy.
// Jeder Prompt ist eine gut gebaute Anweisung, die mehrere Werkzeuge kombiniert.

import { z } from "zod";

const mensaje = (texto) => ({ messages: [{ role: "user", content: { type: "text", text: texto } }] });

const INTEGRIDAD =
  "Hilf mir beim Verstehen und Organisieren; schreibe die Arbeit nicht für mich und gib mir keine Antworten, die ich in einer Prüfung abschreiben könnte.";

export const PROMPTS = {
  fristen: {
    titulo: "Meine Fristen",
    descripcion: "Alle Fristen aus Infotexten, Ankündigungen, Präsentationen und Kalender.",
    args: { curso: z.string().optional().describe("Fach (optional)") },
    texto: ({ curso }) =>
      [
        `Welche Fristen habe ich${curso ? ` in ${curso}` : ""}? Nutze \`fristen_suchen\`${curso ? ` mit curso=„${curso}“` : ""}.`,
        "Gib mir eine kurze Liste: Datum und Uhrzeit, verbleibende Tage, Fach, was zu tun ist und wo es steht. Das Nächste zuerst.",
        "Nenne danach getrennt, was kein festes Datum hat, unsicher ist oder sich nicht lesen ließ.",
      ].join("\n"),
  },
  schwerpunkte: {
    titulo: "Schwerpunkte",
    descripcion: "Themen und Anforderungen für Klausur, Präsentation, Gruppen- oder Hausarbeit.",
    args: { curso: z.string().describe("Fach"), anlass: z.string().optional().describe("klausur, praesentation, gruppenarbeit oder hausarbeit (Standard: klausur)") },
    texto: ({ curso, anlass }) =>
      [
        `Was sind die Schwerpunkte für ${anlass || "klausur"} in ${curso}? Nutze \`schwerpunkte_suchen\` und lies nur nach, was für die Antwort fehlt.`,
        "Trenne klar: (a) was die Lehrperson ausdrücklich nennt, mit Quelle, (b) was du nur aus den Themen des Kurses ableitest, (c) was offen ist und was ich nachfragen sollte.",
        INTEGRIDAD,
      ].join("\n"),
  },
  semana: {
    titulo: "Meine Woche",
    descripcion: "Wochenplan: Abgaben, Prüfungen, Termine und Prioritäten.",
    args: {},
    texto: () =>
      [
        "Organisiere meine Woche mit meinem Moodle:",
        "1. Nutze `fristen_suchen`, `resumen_semanal` und `calendario` (7 Tage), um Fristen, Tests und Termine zu sehen.",
        "2. Nutze `trabajos_atrasados`, falls etwas überfällig ist, das ich noch abgeben kann.",
        "3. Nutze `asistencia` und sag mir, in welchen Fächern ich nahe an der Mindestanwesenheit bin.",
        "Gib mir dann: (a) eine nach Dringlichkeit und Wichtigkeit sortierte Liste, (b) einen Plan Tag für Tag mit realistischen Arbeitsblöcken",
        "und (c) Warnungen (Gruppenabgaben, Aufgaben ohne Entwurf, letzte Abgabemöglichkeiten). Bleib konkret und kurz.",
      ].join("\n"),
  },
  "como-voy": {
    titulo: "Wie stehe ich?",
    descripcion: "Stand im Studium: Noten aller Fächer, Anwesenheit und überfällige Arbeiten.",
    args: {},
    texto: () =>
      [
        "Sag mir, wie ich in diesem Semester stehe:",
        "1. `resumen_notas` für die Noten aller Fächer.",
        "2. `asistencia` für den Prozentsatz und die Fehlzeiten, die ich mir noch leisten kann.",
        "3. `trabajos_atrasados` für alles, was offen oder verpasst ist.",
        "Fasse es in einer Tabelle pro Fach zusammen (Note, Anwesenheit, Offenes) und nenne die 2 oder 3 Fächer, die am meisten Aufmerksamkeit brauchen, mit je einem konkreten nächsten Schritt.",
      ].join("\n"),
  },
  "ponme-al-dia": {
    titulo: "Bring mich auf Stand",
    descripcion: "Was sich in Moodle in den letzten Stunden oder Tagen geändert hat.",
    args: { horas: z.string().optional().describe("Stunden zurück (Standard 72)") },
    texto: ({ horas }) =>
      [
        `Bring mich auf den Stand von Moodle aus den letzten ${Number(horas) || 72} Stunden:`,
        `1. \`novedades\` mit horas=${Number(horas) || 72}.`,
        "2. `anuncios` der Lehrenden und ungelesene `notificaciones`.",
        "3. `trabajos_atrasados`, falls mir etwas durchgerutscht ist.",
        "Gruppiere nach Fach, hebe hervor, wo ich etwas tun muss, und sag mir, was zuerst dran ist. Gibt es wichtige neue Materialien, biete mir eine Zusammenfassung an.",
      ].join("\n"),
  },
  "preparar-examen": {
    titulo: "Prüfung vorbereiten",
    descripcion: "Lernplan und Probeprüfung aus den Materialien und deinen bisherigen Versuchen.",
    args: { curso: z.string().describe("Fach"), tema: z.string().optional().describe("Thema oder Einheit (optional)") },
    texto: ({ curso, tema }) =>
      [
        `Hilf mir, die Prüfung vorzubereiten in ${curso}${tema ? ` zum Thema „${tema}“` : ""}:`,
        `1. \`cuestionarios\` des Kurses für Termine, Zeitbegrenzung und Versuche.`,
        "2. `revisar_intento` für schon beendete Tests, um meine Fehler zu sehen.",
        `3. ${tema ? `\`buscar\` „${tema}“ mit en_archivos=true` : "`ver_curso`"} und lies die passenden Materialien mit \`leer_archivo\` oder \`ver_actividad\`.`,
        "4. Sieh dir meine `calificaciones` im Kurs an.",
        "Gib mir: eine Zusammenfassung der Schlüsselthemen mit Formeln oder Begriffen, meine Schwachstellen laut früheren Versuchen, einen Wiederholungsplan nach Tagen bis zur Prüfung",
        "und eine Probeprüfung mit 10 Fragen, deren Lösungen erklärt AM ENDE stehen (nicht dazwischen).",
        INTEGRIDAD,
      ].join("\n"),
  },
  "revisar-tarea": {
    titulo: "Aufgabe prüfen",
    descripcion: "Vergleicht deine Arbeit vor der Abgabe mit Aufgabenstellung und Bewertungsraster.",
    args: { tarea: z.string().describe("Name oder ID der Aufgabe"), archivo: z.string().optional().describe("Pfad deiner Datei (optional)") },
    texto: ({ tarea, archivo }) =>
      [
        `Prüfe meine Aufgabe „${tarea}“ vor der Abgabe:`,
        "1. `ver_tarea` für Aufgabenstellung, Bewertungsraster, Abgaberegeln (Dateitypen, Anzahl, Gruppe, Entwürfe) und den aktuellen Stand.",
        "2. Lies die Anhänge der Aufgabenstellung mit `leer_archivo`.",
        archivo ? `3. Lies meine Datei: ${archivo}` : "3. Bitte mich um die Datei oder den Text meiner Arbeit, falls du sie brauchst.",
        "Gib mir eine Checkliste Punkt für Punkt nach dem Bewertungsraster (✅ erfüllt / ⚠ unvollständig / ❌ fehlt), welche Punkte ich verlieren könnte und wie ich es verbessere.",
        "Prüfe auch, ob Typ und Größe der Datei erlaubt sind. Gib nichts ab: nur prüfen.",
        INTEGRIDAD,
      ].join("\n"),
  },
};

export function registrarPrompts(server) {
  for (const [nombre, p] of Object.entries(PROMPTS)) {
    server.registerPrompt(nombre, { title: p.titulo, description: p.descripcion, argsSchema: p.args }, async (args) => mensaje(p.texto(args ?? {})));
  }
}
