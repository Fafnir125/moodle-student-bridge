// Schwerpunkte und Anforderungen für Klausur, Präsentation, Gruppenarbeit oder Hausarbeit eines Kurses.
//
// Wie bei den Fristen wird auf diesem Gerät vorgefiltert: Der Assistent bekommt die passendsten Textstellen mit Quelle
// und eine Themenliste des Kurses, nicht alle Foliensätze.

import { z } from "zod";
import { avisosLectura, textosDeCursos } from "./kurstexte.js";
import { MoodleError } from "./moodle.js";
import { nombreMateria } from "./organizacion.js";
import { acortar, rutaArchivo } from "./texto.js";

const ANLASS = {
  klausur: { titulo: "Klausur", re: /klausur|prüfung(?!sordnung|samt|sbüro)|\bexam|\b(?:final|written) test\b|\b(?:oral|written)\b[^\n]{0,20}\bquestions?\b|testat\b|kolloquium/i },
  praesentation: { titulo: "Präsentation", re: /präsentation|präsentier|referat|vortrag|presentation|\bposter|\bpitch/i },
  gruppenarbeit: { titulo: "Gruppenarbeit", re: /gruppenarbeit|gruppenaufgabe|gruppenprojekt|gruppengröße|kleingruppe|arbeitsgruppe|projektarbeit|projektgruppe|teamarbeit|in (?:den )?gruppen\b|group ?(?:work|project|assignment)/i },
  hausarbeit: { titulo: "Hausarbeit", re: /hausarbeit|seminararbeit|portfolio|essay|expos[ée]|schriftliche (?:arbeit|ausarbeitung|leistung)|term paper/i },
};
/** Ausdrücklich als wichtig markiert: zählt am meisten. */
const AUSDRUECKLICH = {
  klausur: /(?:klausur|prüfungs?|exam)[- ]?(?:relevan|inhalt|them|stoff|schwerpunkt|vorbereitung|frage|format|aufbau)|exam (?:topic|question|preparation|content)|\b(?:oral|written)\b[^\n]{0,20}\bquestions?\b|\bon the (?:exam|test)\b|schwerpunkt(?!\s+(?:im|in|auf|bei)\s)|relevant (?:für|in) (?:die|der) (?:klausur|prüfung)|kommt (?:nicht )?(?:in der )?(?:klausur|dran)/i,
  otros: /schwerpunkt(?!\s+(?:im|in|auf|bei)\s)|bewertungskriteri|bewertungsraster|(?:^|\n)\W*anforderung|anforderungen? (?:an|für) |leitfrage|aufgabenstellung|rubric/i,
};
const DETALLE = /them(?:a|en)\b|inhalt|stoff|kriteri|bewert|umfang|dauer|\d+\s*(?:min(?:uten)?|seiten|personen|folien|punkte|wörter|zeichen|pages|words|marks|points)\b|gliederung|aufbau|lernziel|wichtig|hilfsmittel|literatur|quellen|format|ausgeschlossen|nicht relevant|multiple|offene fragen|handout|aufgabe|topics?|questions?|criteria|grading|length/gi;

/** Allgemeine Angaben zur Prüfungsleistung: zählen in Syllabus und erster Präsentation bei jedem Anlass. */
const LEISTUNG = /leistungsnachweis|prüfungsleistung|studienleistung|modulabschluss|modulprüfung|prüfungsform|benotung|bewertungs(?:kriteri|raster|schema|maßstab)|teilnahmebedingung|(?:^|\n)\W*anforderung|lernziel|schwerpunkt(?!\s+(?:im|in|auf|bei)\s)|leistungspunkt|assessment|grading|requirements/i;

const MAX_CITA = 1200;

/** Seite aus Buch oder Aufsatz: gesetzter Fließtext mit Silbentrennung am Zeilenende. */
const esLibro = (lineas) => lineas.filter((l) => /\p{Ll}-$/u.test(l)).length >= 2;

/** Die passendsten Textstellen (eine Folie, Seite, Ankündigung …), die wichtigsten zuerst. */
export function pasajes(textos, anlass, max = 15) {
  const { re } = ANLASS[anlass];
  const fuerte = anlass === "klausur" ? AUSDRUECKLICH.klausur : AUSDRUECKLICH.otros;
  const vistos = new Set();
  const hallados = [];
  for (const x of textos) {
    const directo = re.test(x.texto);
    // In „Hinweise Hausarbeit.pptx“ gilt auch die Folie „Umfang: 10 Seiten“, die das Stichwort nicht wiederholt.
    const porNombre = x.archivo && re.test(x.fuente) && new Set((x.texto.match(DETALLE) ?? []).map((d) => d.toLowerCase())).size >= 3;
    if (!directo && !porNombre && !(x.clave && LEISTUNG.test(x.texto))) continue;
    const lineas = x.texto.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean);
    // Literatur erwähnt „Präsentation“ oder „Schwerpunkt“ nebenbei: nur mit Überschrift oder passendem Dateinamen.
    if (x.archivo && !x.clave && esLibro(lineas) && !re.test(x.fuente) && !lineas.some((l) => l.length < 45 && re.test(l))) continue;
    const clave = lineas.join(" ").toLowerCase();
    if (vistos.has(clave)) continue; // dieselbe Folie in mehreren Dateien
    vistos.add(clave);
    const primera = lineas.findIndex((l) => (directo ? re.test(l) : fuerte.test(l) || LEISTUNG.test(l)));
    const cerca = lineas.slice(Math.max(0, primera - 1), primera + 25).join("\n");
    const detalles = new Set((cerca.match(DETALLE) ?? []).map((d) => d.toLowerCase())).size;
    const puntos = (fuerte.test(x.texto) ? 5 : 0) + (re.test(lineas[0] ?? "") ? 2 : 0) + Math.min(detalles, 5) + (x.clave === "Syllabus" ? 6 : x.clave ? 4 : 0) + (x.creado ? 1 : 0);
    hallados.push({ ...x, directo, puntos, cita: clave.length <= MAX_CITA ? lineas.join("\n") : acortar(cerca, MAX_CITA) });
  }
  hallados.sort((a, b) => b.puntos - a.puntos);
  // Bloße Erwähnungen („Die Klausur ist am …“) nur, wenn es nichts Besseres gibt.
  const buenos = hallados.filter((x) => x.puntos >= 3);
  if (buenos.some((x) => x.directo)) return buenos.slice(0, max);
  return [...buenos, ...hallados.filter((x) => x.puntos < 3).slice(0, 5)].slice(0, max);
}

export function registrarSchwerpunkte({ herramienta, moodle, resolverCurso }) {
  herramienta(
    "schwerpunkte_suchen",
    "ERSTE WAHL bei Fragen nach Schwerpunkten, Themen oder Anforderungen für Klausur, Präsentation, Gruppenarbeit oder Hausarbeit eines Kurses. Liest zuerst Syllabus und erste Präsentation, dann Infotexte, Ankündigungen, Aufgaben und weitere Dateien (bis zu 25); liefert die passendsten Textstellen mit Quelle und die Themen des Kurses.",
    {
      curso: z.string().describe("Kurs-ID oder Namensteil"),
      anlass: z.enum(Object.keys(ANLASS)).describe("Wofür"),
    },
    async ({ curso, anlass }) => {
      const m = moodle();
      const c = await resolverCurso(curso);
      if (!c) throw new MoodleError("Gib den Kurs an.");
      const { titulo, re } = ANLASS[anlass];
      const lectura = await textosDeCursos(m, [c], { todosArchivos: true, antes: new RegExp(`${re.source}|leitfaden|lernziel|fragenkatalog|themenliste|bewertung`, "i") });

      const partes = [`# Schwerpunkte · ${titulo} · ${nombreMateria(c)}`];
      let largo = 0;
      for (const p of pasajes(lectura.textos, anlass)) {
        if (largo + p.cita.length > 8000) break; // rund 2500 Token
        largo += p.cita.length;
        partes.push("", `## ${p.fuente}${p.clave ? ` (${p.clave})` : ""}`, p.cita);
      }
      if (partes.length === 1) partes.push(`Keine Textstelle zu „${titulo}“ gefunden.`);

      // Dateien, deren Name passt: lohnen sich zum Nachlesen.
      const secciones = lectura.contenidos[0] ?? [];
      const visibles = secciones.flatMap((s) => s.modules.filter((x) => x.uservisible !== false));
      const utiles = visibles.flatMap((mod) => (mod.contents ?? []).filter((f) => f.type === "file" && f.filename !== "index.html" && (re.test(`${f.filename} ${mod.name}`) || /lernziel|fragenkatalog|themenliste|leitfaden/i.test(f.filename))));
      if (utiles.length) partes.push("", "## Passende Dateien (leer_archivo)", ...utiles.slice(0, 8).map((f) => `- ${f.filename} → ${rutaArchivo(f.fileurl, m.url)}`));

      // Themenliste aus Abschnitten und Materialnamen: Grundlage, falls nichts ausdrücklich genannt ist.
      const temas = secciones
        .map((s) => ({ s, mods: s.modules.filter((x) => x.uservisible !== false && ["resource", "page", "book", "folder", "url"].includes(x.modname)).map((x) => acortar(x.name, 70)) }))
        .filter(({ mods }) => mods.length)
        .map(({ s, mods }) => `- ${s.name}: ${mods.slice(0, 8).join("; ")}${mods.length > 8 ? ` (+${mods.length - 8})` : ""}`);
      if (temas.length) partes.push("", "## Themen im Kurs", acortar(temas.join("\n"), 3000, "ganz mit ver_curso"));

      const cual = (tipo) => lectura.claves.filter((x) => x.tipo === tipo).map((x) => x.nombre).join(", ");
      partes.push("", "## Geprüft", `Syllabus: ${cual("Syllabus") || "nicht gefunden"} · Erste Präsentation: ${cual("erste Präsentation") || "nicht gefunden"}`, `Gelesene Dateien: ${lectura.leidos.length}${lectura.leidos.length ? ` (${acortar(lectura.leidos.join(", "), 300)})` : ""}.`, ...avisosLectura(lectura));
      partes.push("Trenne in der Antwort klar, was die Lehrperson ausdrücklich nennt (mit Quelle) und was nur aus den Themen abgeleitet ist. Versprich nicht, was in der Prüfung drankommt.");
      return partes.join("\n");
    },
  );
}
