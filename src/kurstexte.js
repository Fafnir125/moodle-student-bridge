// Liest die Texte eines Kurses dort, wo Lehrende Wichtiges hinschreiben: Abschnittstexte, Infotextfelder, Aufgaben,
// Ankündigungen, Textseiten und Dateien. Grundlage für fristen_suchen und schwerpunkte_suchen.

import { extname } from "node:path";
import { paginasPdf } from "./archivos.js";
import { htmlATexto, textoOffice } from "./moodle.js";
import { nombreMateria } from "./organizacion.js";
import { enParalelo } from "./paralelo.js";
import { rutaArchivo } from "./texto.js";

// ------------------------------------------------------------------ Kurse und Dateien auswählen

/** Läuft der Kurs noch? Ohne Enddatum: begonnen in den letzten acht Monaten oder kürzlich besucht. */
export function cursoActivo(c, ahora = Date.now() / 1000) {
  if (c.enddate) return c.enddate > ahora - 30 * 86400;
  return !c.startdate || c.startdate > ahora - 240 * 86400 || (c.lastaccess ?? 0) > ahora - 45 * 86400;
}

const LEGIBLE = /\.(pdf|pptx|docx)$/i;
const ORGANIZATIVO = /organisat|orga(?!n)|einführ|einfuehr|einleitung|intro|kick.?off|semesterplan|seminarplan|ablauf|zeitplan|terminplan|termine|syllabus|modulbeschreib|kursplan|fristen|leistung|prüfung|pruefung|klausur|auftakt|willkommen|überblick|(?<!\d)01(?!\d)|^\D*1(?!\d)/i;

/** Syllabus, Seminarplan und Ähnliches: neben der ersten Präsentation die wichtigste Quelle. */
const SYLLABUS = /syllabus|sillabus|seminarplan|semesterplan|kursplan|veranstaltungsplan|modulbeschreib|modulhandbuch|kurs(?:struktur|programm|übersicht)|course ?(?:outline|plan|program|overview)/i;

/** Gerichtsurteile: voller Daten und „eingereicht“, aber nie mit Fristen des Kurses. Werden nicht gelesen. */
const URTEIL = /(?<!\p{L})(?:urteil|eugh|bverfg|bverwg|bgh)(?!\p{L})/iu;
const esUrteil = (x) => !/\.pptx$/i.test(x.f.filename) && URTEIL.test(x.texto) && !/folie|vorlesung|sitzung|klausur|prüfung|leitfaden|hinweis|aufgabe/i.test(x.texto);

/**
 * Dateien, in denen Fristen und Anforderungen am ehesten stehen: die erste Präsentation und alles, was nach Organisation
 * klingt. Mit `todos` auch die übrigen (höchstens 25), die passendsten zuerst: `antes` (Muster im Namen) und die
 * letzten beiden Dateien, denn Hinweise zur Klausur stehen oft in der letzten Sitzung.
 */
export function archivosProbables(secciones, { todos: alle = false, antes = null, max = alle ? 25 : 3 } = {}) {
  const todos = secciones.flatMap((s) =>
    s.modules
      .filter((x) => x.uservisible !== false)
      .flatMap((mod) => (mod.contents ?? []).filter((f) => f.type === "file" && LEGIBLE.test(f.filename)).map((f) => ({ f, mod, texto: `${f.filename} ${mod.name}` }))),
  );
  const unicos = todos.filter((x, i) => todos.findIndex((y) => y.f.fileurl === x.f.fileurl) === i);
  // „clave“ kennzeichnet die beiden wichtigsten Quellen: Syllabus und erste Präsentation.
  for (const x of unicos) if (SYLLABUS.test(x.texto)) x.clave = "Syllabus";
  const sesiones = unicos.filter((x) => !x.clave && !esUrteil(x));
  const primera = sesiones.find((x) => /\.pptx$/i.test(x.f.filename) || /folie|präsentation|praesentation|slides|vorlesung|lecture|\bvl|sitzung/i.test(x.texto)) ?? sesiones[0];
  if (primera) primera.clave = "erste Präsentation";
  const peso = (x) => (x.clave ? 0 : antes?.test(x.texto) ? 1 : ORGANIZATIVO.test(x.texto) ? 2 : unicos.indexOf(x) >= unicos.length - 2 ? 3 : 4);
  const elegidos = unicos.filter((x) => (x.clave || !esUrteil(x)) && (alle || peso(x) < 3)).sort((x, y) => peso(x) - peso(y));
  return { elegidos: elegidos.slice(0, max), total: unicos.length };
}

// ------------------------------------------------------------------ Texte lesen

const cache = new Map(); // gelesene Dateien: Adresse + Änderungszeit → Seiten

/** Text je Seite oder Folie: [{ lugar, texto }]. */
async function paginas(m, f) {
  const clave = `${f.fileurl}#${f.timemodified ?? ""}`;
  if (cache.has(clave)) return cache.get(clave);
  const datos = await m.bajar(f.fileurl);
  let r;
  if (extname(f.filename).toLowerCase() === ".pdf") r = (await paginasPdf(datos, 80)).map((texto, i) => ({ lugar: `S. ${i + 1}`, texto }));
  else {
    const t = textoOffice(datos, f.filename)?.texto ?? "";
    const trozos = t.split(/^--- (Folie \d+) ---$/m); // ["", "Folie 1", Text, "Folie 2", Text …]
    r = [];
    for (let i = 1; i < trozos.length; i += 2) r.push({ lugar: trozos[i], texto: trozos[i + 1] });
    if (!r.length) r = [{ lugar: "", texto: t }];
  }
  cache.set(clave, r);
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return r;
}

/**
 * Alle Texte der Kurse: { textos: [{ curso, texto, fuente, creado? }], contenidos, leidos, ilegibles, omitidos, fallos }.
 * Scheitert ein Teil, steht er in `fallos`; der Rest läuft weiter.
 */
export async function textosDeCursos(m, cursos, { todosArchivos = false, antes } = {}) {
  const ids = cursos.map((x) => x.id);
  const desde = Math.floor(Date.now() / 1000) - 240 * 86400;
  const fallos = [];
  const seguro = (p, que) => p.catch((e) => (fallos.push(`${que} (${e.message})`), null));
  const [crudos, tareas, anuncios] = await Promise.all([
    Promise.all(cursos.map((x) => seguro(m.contenidosCurso(x.id), `Kurs ${nombreMateria(x)}`))),
    seguro(m.tareas(ids), "Aufgaben"),
    seguro(
      m.foros(ids).then((fs) => m.discusiones(fs.filter((f) => f.type === "news" || /ankündig|nachricht|news|info|announce/i.test(f.name ?? "")), { desde, porForo: 25 })),
      "Ankündigungen",
    ),
  ]);

  // Namen kommen von Moodle mit HTML-Zeichen („Theorie &amp; Praxis“).
  const limpio = (x) => ({ ...x, name: htmlATexto(x.name ?? "") });
  const contenidos = crudos.map((ss) => ss?.map((s) => ({ ...limpio(s), modules: s.modules.map(limpio) })));

  const textos = [];
  cursos.forEach((curso, i) => {
    for (const s of contenidos[i] ?? []) {
      textos.push({ curso, texto: `${s.name ?? ""}\n${htmlATexto(s.summary ?? "")}`, fuente: `Abschnitt „${s.name}“` });
      for (const mod of s.modules) {
        if (mod.uservisible === false) continue;
        const info = mod.modname === "label"; // der Name eines Textfelds ist nur der Anfang seines Textes
        const cuerpo = htmlATexto(mod.description ?? "");
        textos.push({ curso, texto: info ? cuerpo || mod.name : `${mod.name}\n${cuerpo}`, fuente: info ? `Infotext in „${s.name}“` : `„${mod.name}“ [${mod.modname} · ID ${mod.id}]` });
      }
    }
  });
  for (const t of tareas ?? []) textos.push({ curso: cursos.find((x) => x.id === t.cursoId) ?? { fullname: t.curso }, texto: `${t.name}\n${htmlATexto(t.intro ?? "")}`, fuente: `„${t.name}“ [assign · ID ${t.cmid}]` });
  for (const d of anuncios ?? [])
    textos.push({ curso: cursos.find((x) => x.fullname === d.curso) ?? { fullname: d.curso }, texto: `${d.name}\n${htmlATexto(d.message ?? "")}`, fuente: `Ankündigung vom ${new Date((d.created || Date.now() / 1000) * 1000).toLocaleDateString("de", { timeZone: process.env.MOODLE_TZ || undefined, day: "2-digit", month: "2-digit", year: "numeric" })} [Diskussion ${d.discussion}]`, creado: d.created });

  const leidos = [];
  const claves = [];
  const ilegibles = [];
  let omitidos = 0;
  const cola = cursos.flatMap((curso, i) => {
    const secciones = contenidos[i] ?? [];
    const { elegidos, total } = archivosProbables(secciones, { todos: todosArchivos, antes });
    omitidos += total - elegidos.length;
    const paginasMoodle = secciones
      .flatMap((s) => s.modules.filter((x) => x.uservisible !== false && x.modname === "page"))
      .slice(0, todosArchivos ? 25 : 10)
      .flatMap((mod) => (mod.contents ?? []).filter((f) => f.filename === "index.html").map((f) => ({ f, mod, html: true })));
    return [...elegidos, ...paginasMoodle].map((x) => ({ ...x, curso }));
  });
  const resultados = await enParalelo(cola, 5, async ({ f, html }) => {
    try {
      if ((f.filesize ?? 0) > 60 * 1048576) return null;
      return html ? [{ lugar: "", texto: htmlATexto((await m.bajar(f.fileurl)).toString("utf8")) }] : await paginas(m, f);
    } catch {
      return null;
    }
  });
  cola.forEach(({ f, mod, html, curso, clave }, i) => {
    if (clave) claves.push({ tipo: clave, nombre: f.filename });
    const ps = resultados[i];
    const pagina = `Textseite „${mod.name}“ [ID ${mod.id}]`;
    if (!ps || (!html && ps.reduce((n, p) => n + p.texto.trim().length, 0) < 15 * ps.length)) {
      ilegibles.push(html ? pagina : `${f.filename} → ${rutaArchivo(f.fileurl, m.url)}`);
      if (!ps) return;
    } else if (!html) leidos.push(f.filename);
    for (const p of ps) textos.push({ curso, texto: p.texto, fuente: html ? pagina : `${f.filename}${p.lugar ? `, ${p.lugar}` : ""}`, clave, archivo: !html });
  });
  return { textos, contenidos, claves, leidos, ilegibles, omitidos, fallos };
}

/** Hinweise, was nicht geprüft werden konnte: Der Assistent soll Lücken nennen, statt sie zu verschweigen. */
export const avisosLectura = ({ ilegibles, fallos, omitidos }, pista = "") => [
  ...(ilegibles.length ? [`⚠ Ohne lesbaren Text (z. B. gescannt; mit leer_archivo ansehen): ${ilegibles.slice(0, 8).join("; ")}${ilegibles.length > 8 ? ` und ${ilegibles.length - 8} weitere` : ""}.`] : []),
  ...(fallos.length ? [`⚠ Nicht abrufbar: ${fallos.join("; ")}.`] : []),
  ...(omitidos > 0 ? [`${omitidos} weitere Dateien nicht gelesen${pista}.`] : []),
];
