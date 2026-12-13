// Fristensuche: findet Termine dort, wo viele Lehrende sie wirklich hinschreiben – in Infotextfeldern, Abschnittstexten,
// Ankündigungen und der ersten Präsentation – und ergänzt sie um den Moodle-Kalender.
//
// Gesucht wird auf diesem Gerät. Der Assistent bekommt nur die Textstellen mit Datum und Frist-Stichwort und nicht
// ganze Präsentationen: Das spart sehr viele Token.

import { z } from "zod";
import { avisosLectura, cursoActivo, textosDeCursos } from "./kurstexte.js";
import { MoodleError } from "./moodle.js";
import { nombreMateria } from "./organizacion.js";
import { nombreEvento } from "./resumen.js";
import { acortar } from "./texto.js";

const DIA = 86_400_000;

// ------------------------------------------------------------------ Datum erkennen

const MESES = {
  januar: 1, jänner: 1, jan: 1, january: 1, februar: 2, feber: 2, feb: 2, february: 2, märz: 3, maerz: 3, mär: 3, mrz: 3, march: 3, mar: 3,
  april: 4, apr: 4, mai: 5, may: 5, juni: 6, jun: 6, june: 6, juli: 7, jul: 7, july: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9,
  oktober: 10, okt: 10, october: 10, oct: 10, november: 11, nov: 11, dezember: 12, dez: 12, december: 12, dec: 12,
};
const MES = Object.keys(MESES).sort((a, b) => b.length - a.length).join("|");
const DIAS_SEMANA = [["sonntag", "sunday", "so", "sun"], ["montag", "monday", "mo", "mon"], ["dienstag", "tuesday", "di", "tue"], ["mittwoch", "wednesday", "mi", "wed"], ["donnerstag", "thursday", "do", "thu"], ["freitag", "friday", "fr", "fri"], ["samstag", "sonnabend", "saturday", "sa", "sat"]];
const ANTES_SEMANA = new RegExp(`(?:^|[^\\p{L}])(${DIAS_SEMANA.flat().join("|")})[.,]?\\s*(?:,|den|dem|der|the)?\\s*$`, "iu");

const PATRONES = [
  // 2026-12-15
  { re: /(?<!\d)((?:19|20)\d\d)-(\d\d)-(\d\d)(?!\d)/g, leer: (m) => ({ a: +m[1], m: +m[2], d: +m[3] }) },
  // 15.12.2026 · 15.12.26 · 15.12. · 15/12/2026
  { re: /(?<![\d.])(\d{1,2})\.\s?(\d{1,2})\.(?:\s?((?:19|20)\d\d)(?!\d)|(\d\d)(?![\d:.]))?/g, leer: (m) => ({ d: +m[1], m: +m[2], a: m[3] ? +m[3] : m[4] ? 2000 + +m[4] : null, corto: !m[3] && !m[4] }) },
  { re: /(?<!\d)(\d{1,2})\/(\d{1,2})\/((?:19|20)\d\d)(?!\d)/g, leer: (m) => ({ d: +m[1], m: +m[2], a: +m[3] }) },
  // „bis 15.12“ (ohne Punkt am Ende: nur nach einem passenden Wort)
  { re: /(?<=(?:^|[^\p{L}])(?:bis|am|zum|vom|den|ab|mo|di|mi|do|fr|sa|so)[.,]?\s+)(\d{1,2})\.(\d{1,2})(?![\d.]|\s*Uhr)/giu, leer: (m) => ({ d: +m[1], m: +m[2], a: null, corto: true }) },
  // 15. Dezember (2026) · 15 Dec 2026
  { re: new RegExp(`(?<!\\d)(\\d{1,2})(?:\\.|st|nd|rd|th)?\\s*(${MES})(?!\\p{L})\\.?,?(?:\\s*((?:19|20)\\d\\d))?`, "giu"), leer: (m) => ({ d: +m[1], m: MESES[m[2].toLowerCase()], a: m[3] ? +m[3] : null }) },
  // December 15(, 2026)
  { re: new RegExp(`(?<!\\p{L})(${MES})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![\\d.:])(?:,?\\s*((?:19|20)\\d\\d))?`, "giu"), leer: (m) => ({ d: +m[2], m: MESES[m[1].toLowerCase()], a: m[3] ? +m[3] : null }) },
];

/** Kalendertag (UTC-Mitternacht in ms) oder null, wenn es den Tag nicht gibt. */
function diaDe(a, m, d) {
  const t = Date.UTC(a, m - 1, d);
  const x = new Date(t);
  return x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? t : null;
}

/** Zeitstempel (s) → { dia, hora } in der eingestellten Zeitzone. */
export function enZona(ts) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: process.env.MOODLE_TZ || undefined, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(ts * 1000)
      .map((x) => [x.type, x.value]),
  );
  return { dia: Date.UTC(+p.year, p.month - 1, +p.day), hora: `${p.hour}:${p.minute}` };
}

/**
 * Alle Daten in einem Text: [{ dia, hora, sinAnio, raro, i, fin }]. Fehlt das Jahr, gilt das, das am besten zum
 * Bezugstag `ref` passt (von vier Monaten davor bis acht Monate danach). `raro`: Der genannte Wochentag passt nicht
 * zum Datum; meist sind das Folien aus einem früheren Semester.
 */
export function fechasEn(texto, ref) {
  const salida = [];
  for (const { re, leer } of PATRONES)
    for (const m of texto.matchAll(re)) {
      const f = leer(m);
      if (!f.m || f.m > 12 || !f.d || f.d > 31) continue;
      const i = m.index;
      const fin = i + m[0].length;
      if (salida.some((x) => i < x.fin && fin > x.i)) continue;
      const antes = texto.slice(Math.max(0, i - 24), i);
      if (f.corto && /(kapitel|kap\.|abschnitt|abb\.|abbildung|tabelle|version|nr\.|§|seite|aufgabe|übung|teil|folie)\s*$/i.test(antes)) continue;
      let dia = null;
      if (f.a) dia = diaDe(f.a, f.m, f.d);
      else {
        const anio = new Date(ref).getUTCFullYear();
        for (const a of [anio, anio + 1, anio - 1]) {
          const t = diaDe(a, f.m, f.d);
          if (t !== null && t >= ref - 120 * DIA && t <= ref + 245 * DIA) dia = t;
        }
      }
      if (dia === null) continue;
      const sem = antes.match(ANTES_SEMANA)?.[1];
      // Kurzformen wie „Do“ oder „So“ nur großgeschrieben: „so“ ist auch ein gewöhnliches Wort.
      const n = sem && (sem.length > 3 || /^\p{Lu}/u.test(sem)) ? DIAS_SEMANA.findIndex((l) => l.includes(sem.toLowerCase())) : -1;
      // Zeitraum „7.–18. Januar“: Das Datum ist das Ende, der Anfang steht davor.
      const rango = antes.match(/(?<![\d.:]|(?:week|woche|kw|sitzung|teil|thema|nr\.?)\s*)(\d{1,2})\.?\s*(?:-|–|—|bis|to)\s*$/i);
      const inicio = rango && +rango[1] > 0 && +rango[1] < f.d ? dia - (f.d - rango[1]) * DIA : null;
      salida.push({ dia, inicio, hora: null, sinAnio: !f.a, raro: n >= 0 && new Date(dia).getUTCDay() !== n, i: inicio === null ? i : i - rango[0].length, fin });
    }
  salida.sort((a, b) => a.i - b.i);
  // Uhrzeit: kurz nach dem Datum und vor dem nächsten Datum.
  salida.forEach((f, k) => {
    const tras = texto.slice(f.fin, Math.min(f.fin + 30, salida[k + 1]?.i ?? Infinity));
    // „10 - 12 Uhr“: Es zählt der Beginn.
    const h = tras.match(/(?<![\d.:])([01]?\d|2[0-4])()\s*(?:-|–|bis)\s*\d{1,2}\s*(?:Uhr|h\b)/i) ?? tras.match(/(?<!\d)([01]?\d|2[0-4]):([0-5]\d)(?!\d)/) ?? tras.match(/(?<!\d)([01]?\d|2[0-4])\.([0-5]\d)\s*(?:Uhr|h\b)/i) ?? tras.match(/(?<![\d.:])([01]?\d|2[0-4])()\s*(?:Uhr|h\b)/i);
    if (h) f.hora = +h[1] === 24 ? "23:59" : `${h[1].padStart(2, "0")}:${h[2] || "00"}`;
  });
  return salida;
}

// ------------------------------------------------------------------ Fristen erkennen

const CLASES = [
  ["Abgabe", /abgabe|abgeben|abzugeben|abgegeben|einreich|einzureichen|eingereicht|hochzuladen|hochladen|hausarbeit|seminararbeit|hausaufgabe|portfolio|essay|expos[ée]|submission|submit|hand[ -]?in\b|assignment/i],
  ["Prüfung", /klausur(?![- ]?f[aä]ll)|(?<!über)prüfung|\bexam|kolloquium|testat|\b(?:kurz|online-?)?test\b|\bquiz/i],
  ["Vortrag", /referat|vortrag|präsentation|presentation/i],
  ["Anmeldung", /anmeld|abmeld|registrier|einschreib|rücktritt|registration|enrol/i],
  ["Frist", /frist|deadline|fällig|spätestens|stichtag|\bdue\b|verlängert/i],
];

/** Art der Frist: das Stichwort, das dem Datum am nächsten steht; null, wenn keins vorkommt. */
function claseDe(antes, despues) {
  let mejor = null;
  for (const [nombre, re] of CLASES) {
    const todos = new RegExp(re.source, "gi");
    const a = [...antes.matchAll(todos)].at(-1);
    const b = despues.match(re);
    // „Anmeldung bis 20.12., Klausur am 5.2.“: Das Stichwort VOR dem Datum gilt eher als das danach.
    const dist = Math.min(a ? antes.length - a.index - a[0].length : Infinity, b ? b.index + 25 : Infinity);
    if (dist < (mejor?.dist ?? Infinity)) mejor = { nombre, dist };
  }
  return mejor?.nombre ?? null;
}

/** Zwischen zwei Daten stehen nur Verbindungswörter und Uhrzeiten: „am 8.2. um 10:30 Uhr bzw. am 22.3.“. */
const SOLO_ENLACE = /^(?:\s|[,;/&()+-]|–|\d{1,2}[:.]\d{2}|\d{1,2}(?=\s*Uhr)|(?:uhr|um|am|vom|von|und|oder|sowie|bzw\.?|and|or|from|on|at)(?!\p{L}))*$/iu;
/** Die Zeile mit dem Datum nennt selbst eine gewöhnliche Sitzung: Dann gilt das Stichwort der Zeile davor nicht. */
const SESION = /vorlesung|sitzung|übung(?!s)|tutorium|seminar(?!arbeit)|unterricht|lecture|\bclass\b/i;
const VINETA = /^[-•▪‣*–]\s/;

const SIN_FECHA = /ende (?:des|der) (?:[\p{L}\d.]+ )?prüfungs(?:zeitr|phase|period)|end of the (?:\w+ )?(?:exam|testing) period|(?:\d+|ein|eine|zwei|drei|vier|fünf|sechs|acht)\s+(?:tage?n?|wochen?|monate?n?)\s+(?:nach|vor)\b|ende des semesters|semesterende|ende der vorlesungszeit|vorlesungsfreie|letzten? (?:sitzung|veranstaltung|vorlesung|termin|woche)|\bKW\s?\d{1,2}\b|kalenderwoche|wird (?:noch )?bekannt/iu;

/**
 * Fristen in einem Text: { fechas: [{ dia, hora, clase, cita, … }], sinFecha: [Zitat] }. Ein Datum zählt nur, wenn in
 * derselben Zeile ein Stichwort steht (oder in der Nachbarzeile, wenn das Datum allein steht, wie in Tabellen).
 */
export function fristenEn(texto, ref) {
  const lineas = texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l && !/^\|[\s:|-]+\|$/.test(l));
  const porLinea = lineas.map((l, n) => {
    const fs = fechasEn(l, ref);
    // PDF-Umbruch mitten im Datum: „am 4. Februar“ / „1985 …“.
    const anio = fs.at(-1)?.sinAnio && fs.at(-1).fin >= l.length && lineas[n + 1]?.match(/^(?:19|20)\d\d(?![\d:]|\.\d)/);
    return anio ? fechasEn(`${l} ${anio[0]}`, ref) : fs;
  });
  const fechas = [];
  const sinFecha = [];
  lineas.forEach((l, n) => {
    const fs = porLinea[n];
    if (!fs.length) {
      const vago = l.match(SIN_FECHA);
      // In langen Absätzen mit dem Satz beginnen, in dem die Frist steht; sonst fiele sie beim Kürzen weg.
      if (vago && CLASES.some(([c, re]) => c !== "Vortrag" && re.test(l))) sinFecha.push(acortar(l.slice(l.length > 180 ? l.slice(0, vago.index).search(/[^.!?]*$/) : 0).trim(), 180));
      return;
    }
    let anterior = null; // Art des vorigen Datums in dieser Zeile
    fs.forEach((f, k) => {
      const ini = Math.max(fs[k - 1]?.fin ?? 0, f.i - 160);
      const fin = Math.min(fs[k + 1]?.i ?? l.length, f.fin + 160);
      let clase = claseDe(l.slice(ini, f.i), l.slice(f.fin, fin));
      if (anterior && SOLO_ENLACE.test(l.slice(ini, f.i))) clase = anterior;
      let cita = l.slice(Math.max(0, f.i - 90), f.fin + 90).trim();
      if (!clase && fs.length === 1) {
        const libre = (j) => lineas[j] !== undefined && !porLinea[j].length;
        // Erst die Zeile danach (Tabelle: Datum, dann Thema) …
        // oder Überschrift „20. Januar: Thema“, dann Text
        const titulo = l.length < 40 || (f.i === 0 && l.length < 120 && /^\s*[:–|-]/.test(l.slice(f.fin)));
        if (titulo && libre(n + 1)) clase = claseDe("", lineas[n + 1].slice(0, 160));
        if (clase) cita = `${l} ${acortar(lineas[n + 1], 120)}`;
        // … dann die davor, außer sie gehört erkennbar zum vorigen Datum.
        else if (libre(n - 1) && !SESION.test(l) && (l.length < 70 || /:$/.test(lineas[n - 1])) && !(l.length > 30 && VINETA.test(l) && VINETA.test(lineas[n - 1])) && (/:$/.test(lineas[n - 1]) || !porLinea[n - 2]?.length)) {
          clase = claseDe(lineas[n - 1].slice(-160), "");
          if (clase) cita = `${acortar(lineas[n - 1], 120)} ${cita}`;
        }
      }
      anterior = clase;
      if (clase) fechas.push({ dia: f.dia, inicio: f.inicio, hora: f.hora, sinAnio: f.sinAnio, raro: f.raro, clase, cita });
    });
  });
  return { fechas, sinFecha };
}

// ------------------------------------------------------------------ Registrierung

const FECHA = new Intl.DateTimeFormat("de", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
const enDias = (n) => (n === 0 ? "HEUTE" : n === 1 ? "morgen" : n > 0 ? `in ${n} Tagen` : n === -1 ? "gestern" : `vor ${-n} Tagen`);

export function registrarFristen({ herramienta, moodle, resolverCurso }) {
  herramienta(
    "fristen_suchen",
    "ERSTE WAHL bei Fragen nach Fristen, Abgaben, Prüfungs- und Anmeldeterminen. Durchsucht die laufenden Kurse: Infotextfelder, Abschnittstexte, Aufgaben, Ankündigungen, Syllabus, erste Präsentation und Organisations-Dateien sowie den Moodle-Kalender. Liefert nur Textstellen mit Datum und Quelle.",
    {
      curso: z.string().optional().describe("Kurs-ID oder Namensteil (ohne: alle laufenden)"),
      dias: z.number().int().min(1).max(365).default(120).describe("Tage im Voraus"),
      vergangene: z.boolean().default(false).describe("Auch vergangene Fristen"),
      alle_dateien: z.boolean().default(false).describe("Nur mit curso: bis zu 25 PDF-, PowerPoint- und Word-Dateien lesen (langsamer)"),
    },
    async ({ curso, dias = 120, vergangene = false, alle_dateien = false }) => {
      const m = moodle();
      const c = await resolverCurso(curso);
      if (alle_dateien && !c) throw new MoodleError("alle_dateien geht nur zusammen mit curso.");
      const ahora = Math.floor(Date.now() / 1000);
      const { dia: hoy } = enZona(ahora);
      const todos = await m.cursos();
      let cursos = c ? [c] : todos.filter((x) => cursoActivo(x, ahora));
      if (!cursos.length) cursos = todos;
      const [lectura, eventos] = await Promise.all([
        textosDeCursos(m, cursos, { todosArchivos: alle_dateien }),
        m.vencimientos({ adelante: dias * 86400, atras: vergangene ? 180 * 86400 : 7 * 86400 }).catch((e) => ({ error: e.message })),
      ]);
      if (eventos.error) lectura.fallos.push(`Moodle-Kalender (${eventos.error})`);

      const hallados = [];
      const sinFecha = [];
      // Moodle-Kalender zuerst: Seine Angaben sind verbindlich und stehen bei doppelten Treffern vorn.
      for (const e of eventos.error ? [] : eventos) {
        const cu = cursos.find((x) => x.id === e.course?.id) ?? (e.course?.id === undefined ? { fullname: e.course?.fullname } : null);
        if (!cu || (c && cu !== c)) continue;
        hallados.push({ ...enZona(e.timesort), clase: e.modulename === "quiz" ? "Prüfung" : "Abgabe", cita: nombreEvento(e), curso: cu, fuente: "Moodle-Kalender", fijo: true });
      }
      for (const { curso: cu, texto, fuente, creado } of lectura.textos) {
        // Angaben ohne Jahr beziehen sich in einer Ankündigung auf die Zeit, in der sie geschrieben wurde.
        const r = fristenEn(texto, creado ? enZona(creado).dia + 90 * DIA : hoy);
        for (const f of r.fechas) hallados.push({ ...f, curso: cu, fuente });
        for (const cita of r.sinFecha) sinFecha.push({ curso: cu, cita, fuente });
      }

      // Doppelte zusammenfassen: gleicher Kurs, Tag, Art und Uhrzeit (fehlt sie bei einem, zählt es auch als gleich).
      const lista = [];
      for (const h of hallados) {
        const igual = lista.find((x) => x.curso.fullname === h.curso.fullname && x.dia === h.dia && x.clase === h.clase && (x.hora === h.hora || !x.hora || !h.hora) && !(x.fijo && h.fijo));
        if (!igual) lista.push({ ...h, otras: [] });
        else {
          igual.hora ??= h.hora;
          igual.inicio ??= h.inicio;
          if (igual.fuente !== h.fuente && !igual.otras.includes(h.fuente)) igual.otras.push(h.fuente);
        }
      }
      const limite = hoy + dias * DIA;
      const desde = vergangene ? hoy - 365 * DIA : hoy - 7 * DIA;
      const visibles = lista.filter((x) => x.dia >= desde && x.dia <= limite).sort((a, b) => a.dia - b.dia || (a.hora ?? "99").localeCompare(b.hora ?? "99"));
      const viejas = lista.filter((x) => x.dia < desde).length;
      const lejanas = lista.filter((x) => x.dia > limite).length;

      const MAX = 40;
      const linea = (x) =>
        `- ${FECHA.format(x.dia)}${x.hora ? `, ${x.hora}` : ""} (${enDias(Math.round((x.dia - hoy) / DIA))}) · ${x.clase}${x.inicio ? ` (ab ${FECHA.format(x.inicio)})` : ""} · ${nombreMateria(x.curso)}\n  „${x.cita}“ — ${x.fuente}${x.otras.length ? ` (auch: ${x.otras.slice(0, 2).join("; ")})` : ""}${x.sinAnio ? " · Jahr ergänzt" : ""}${x.raro ? " · ⚠ Wochentag passt nicht zum Datum, evtl. altes Semester" : ""}`;
      const partes = [`# Fristen · heute ist ${FECHA.format(hoy)}`];
      partes.push(visibles.length ? visibles.slice(0, MAX).map(linea).join("\n") : `Keine Frist mit Datum in den nächsten ${dias} Tagen gefunden.`);
      if (visibles.length > MAX) partes.push(`… und ${visibles.length - MAX} weitere: mit curso oder kleinerem dias eingrenzen.`);
      const vagos = sinFecha.filter((x, i) => sinFecha.findIndex((y) => y.cita === x.cita && y.curso.fullname === x.curso.fullname) === i);
      if (vagos.length) partes.push("", "## Ohne festes Datum", ...vagos.slice(0, 12).map((x) => `- ${nombreMateria(x.curso)}: „${x.cita}“ — ${x.fuente}`));
      if (vagos.length > 12) partes.push(`… und ${vagos.length - 12} weitere.`);

      partes.push("", "## Geprüft", `${cursos.length} Kurs${cursos.length === 1 ? "" : "e"}: ${cursos.map(nombreMateria).join(", ")}. Dateien: ${lectura.leidos.join(", ") || "keine"}.`);
      const fuera = c ? [] : todos.filter((x) => !cursos.includes(x));
      if (fuera.length) partes.push(`Nicht geprüft, weil älter: ${fuera.slice(0, 8).map(nombreMateria).join(", ")}${fuera.length > 8 ? ` und ${fuera.length - 8} weitere` : ""} (mit curso prüfbar).`);
      const visitados = fuera.filter((x) => (x.lastaccess ?? 0) > ahora - 14 * 86400);
      if (visitados.length) partes.push(`Davon kürzlich geöffnet: ${visitados.slice(0, 5).map((x) => `${nombreMateria(x)} [ID ${x.id}]`).join(", ")}. Steht dort noch eine Nachprüfung an, einzeln mit curso prüfen.`);
      partes.push(...avisosLectura(lectura, alle_dateien ? "" : " (curso + alle_dateien=true)"));
      if (viejas) partes.push(vergangene ? `${viejas} Daten liegen mehr als ein Jahr zurück.` : `${viejas} vergangene Fristen ausgeblendet (vergangene=true).`);
      if (lejanas) partes.push(`${lejanas} Fristen liegen später als ${dias} Tage (dias erhöhen).`);
      partes.push("Automatische Textsuche: Nenne die Quelle mit und behaupte nicht, dass es sonst keine Fristen gibt.");
      return partes.join("\n");
    },
  );
}
