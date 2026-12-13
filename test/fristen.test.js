// Fristensuche: Termine in Infotexten, Ankündigungen und Präsentationen; dazu gekürzte Ausgaben.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { strToU8, zipSync } from "fflate";
import { enZona, fechasEn, fristenEn, registrarFristen } from "../src/fristen.js";
import { archivosProbables, cursoActivo } from "../src/kurstexte.js";
import { pasajes, registrarSchwerpunkte } from "../src/schwerpunkte.js";
import { contenidoArchivo } from "../src/archivos.js";
import { Moodle } from "../src/moodle.js";
import { acortar, lineaArchivo, rutaArchivo, textoPorLectura, trozo, urlCompleta } from "../src/texto.js";

const REF = Date.UTC(2026, 11, 13); // Sonntag, 13.12.2026
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const eins = (t) => fechasEn(t, REF).map((f) => `${iso(f.dia)}${f.hora ? ` ${f.hora}` : ""}`);

test("Datum: übliche Schreibweisen, deutsch und englisch", () => {
  assert.deepEqual(eins("bis 15.12.2026, 23:59 Uhr"), ["2026-12-15 23:59"]);
  assert.deepEqual(eins("bis 15.12.26 um 14 Uhr"), ["2026-12-15 14:00"]);
  assert.deepEqual(eins("bis 15.12. 14 Uhr"), ["2026-12-15 14:00"], "die Uhrzeit ist kein Jahr");
  assert.deepEqual(eins("bis 15.12. 18.30 Uhr"), ["2026-12-15 18:30"]);
  assert.deepEqual(eins("Abgabe am 3. März"), ["2027-03-03"], "ohne Jahr: das nächste passende");
  assert.deepEqual(eins("bis zum 31. Januar 2027"), ["2027-01-31"]);
  assert.deepEqual(eins("due December 18, 2026 at 23:59"), ["2026-12-18 23:59"]);
  assert.deepEqual(eins("Deadline 2027-02-28"), ["2027-02-28"]);
  assert.deepEqual(eins("spätestens 10.2 abgeben"), [], "ohne Punkt nur nach „bis“, „am“ …");
  assert.deepEqual(eins("bis 10.2 abgeben"), ["2027-02-10"]);
  assert.deepEqual(eins("vom 1.2. bis 15.2.2027"), ["2027-02-01", "2027-02-15"]);
  assert.deepEqual(eins("um 24:00 Uhr am 20.12.2026 24:00"), ["2026-12-20 23:59"]);
});

test("Datum: was keins ist", () => {
  for (const t of ["31.2.2026", "Version 1.2.3", "Kapitel 1.2. lesen", "99.99.", "192.168.1.1", "Note 1,3", "Seiten 10-12", "Raum 2.12"]) assert.deepEqual(eins(t), [], t);
});

test("Datum: der Wochentag verrät alte Folien", () => {
  assert.equal(fechasEn("Abgabe: Dienstag, 15.12.", REF)[0].raro, false);
  assert.equal(fechasEn("Abgabe: Freitag, 15.12.", REF)[0].raro, true);
  assert.equal(fechasEn("also so 15.12.", REF)[0].raro, false, "„so“ ist hier kein Sonntag");
});

test("Frist: nur mit Stichwort, auch in Tabellen und Nachbarzeilen", () => {
  const f = (t) => fristenEn(t, REF).fechas.map((x) => `${iso(x.dia)} ${x.clase}`);
  assert.deepEqual(f("Die Hausarbeit ist bis zum 15.3.2027 einzureichen."), ["2027-03-15 Abgabe"]);
  assert.deepEqual(f("Die Vorlesung fällt am 16.12.2026 aus."), []);
  assert.deepEqual(f("Klausur\n10.2.2027"), ["2027-02-10 Prüfung"]);
  assert.deepEqual(f("| 7.1. | Theorie |\n| 14.1. | Abgabe Exposé |\n| 21.1. | Praxis |"), ["2027-01-14 Abgabe"]);
  assert.deepEqual(f("7.1.\nTheorie\n14.1.\nAbgabe Exposé\n21.1.\nPraxis"), ["2027-01-14 Abgabe"], "Tabelle in PowerPoint");
  assert.deepEqual(f("Anmeldung bis 20.12.2026, Klausur am 5.2.2027"), ["2026-12-20 Anmeldung", "2027-02-05 Prüfung"]);
  assert.deepEqual(fristenEn("Abgabe zwei Wochen nach der letzten Sitzung", REF).sinFecha, ["Abgabe zwei Wochen nach der letzten Sitzung"]);
});

test("Kurse und Dateien: laufende Kurse, erste Präsentation und Organisatorisches", () => {
  const ahora = REF / 1000;
  assert.equal(cursoActivo({ startdate: ahora - 70 * 86400 }, ahora), true);
  assert.equal(cursoActivo({ startdate: ahora - 800 * 86400 }, ahora), false);
  assert.equal(cursoActivo({ startdate: ahora - 800 * 86400, lastaccess: ahora - 86400 }, ahora), true);
  assert.equal(cursoActivo({ startdate: ahora - 70 * 86400, enddate: ahora - 60 * 86400 }, ahora), false);
  const s = [{ modules: ["Literatur.pdf", "VL_01.pptx", "VL_02.pptx", "Semesterplan.docx", "bild.png"].map((filename, i) => ({ name: filename, modname: "resource", contents: [{ type: "file", filename, fileurl: `u${i}` }] })) }];
  const r = archivosProbables(s);
  assert.deepEqual(r.elegidos.map((x) => x.f.filename), ["VL_01.pptx", "Semesterplan.docx"]);
  assert.equal(r.total, 4);
  assert.deepEqual(r.elegidos.map((x) => x.clave), ["erste Präsentation", "Syllabus"]);
  const nurPdf = ["Syllabus_WiSe.pdf", "Grundlagen.pdf", "Klausurhinweise.pdf", "Vertiefung.pdf"].map((filename, i) => ({ name: "x", modname: "resource", contents: [{ type: "file", filename, fileurl: `v${i}` }] }));
  assert.deepEqual(
    archivosProbables([{ modules: nurPdf }], { todos: true, antes: /klausur/i }).elegidos.map((x) => x.f.filename),
    ["Syllabus_WiSe.pdf", "Grundlagen.pdf", "Klausurhinweise.pdf", "Vertiefung.pdf"],
    "Syllabus und erste Präsentation zuerst, dann passende Namen",
  );
  assert.equal(archivosProbables(s, { todos: true }).elegidos.length, 4);
});

test("Datum: Zeiträume, Uhrzeit von–bis und alte Jahreszahlen", () => {
  const z = fechasEn("Einschreibung 7. – 18. Januar", REF);
  assert.deepEqual(z.map((f) => [iso(f.inicio), iso(f.dia)]), [["2027-01-07", "2027-01-18"]], "Anfang und Ende");
  assert.equal(fechasEn("Week 3 - 15 January", REF)[0].inicio, null, "die Nummer der Woche ist kein Anfang");
  assert.deepEqual(eins("am 12.01.2027, 10 - 12 Uhr"), ["2027-01-12 10:00"], "es zählt der Beginn");
  assert.deepEqual(eins("Urteil vom 4. Februar 1985"), ["1985-02-04"], "kein ergänztes Jahr");
  assert.deepEqual(eins("Urteil vom 04.02.1985"), ["1985-02-04"]);
  assert.deepEqual(fristenEn("Antrag eingereicht am 4. Februar\n1985 beim Gericht", REF).fechas.map((f) => iso(f.dia)), ["1985-02-04"], "Zeilenumbruch vor dem Jahr");
});

test("Frist: Überschrift mit Datum, zweiter Zeitraum und falsche Nachbarzeilen", () => {
  const f = (t) => fristenEn(t, REF).fechas.map((x) => `${iso(x.dia)} ${x.clase}`);
  assert.deepEqual(f("20. Januar: Lernen und Erinnern im höheren Lebensalter\nReferat: Gruppe 4"), ["2027-01-20 Vortrag"], "auch lange Überschriften");
  assert.deepEqual(f("Registration is from 11-15 January and 1 - 5 February via the portal"), ["2027-01-15 Anmeldung", "2027-02-05 Anmeldung"]);
  assert.deepEqual(f("Die Klausur findet am 08.02.2027 um 10:30 Uhr bzw. am 22.03.2027 um 10:30 Uhr statt."), ["2027-02-08 Prüfung", "2027-03-22 Prüfung"]);
  assert.deepEqual(f("Klausur: 60 Minuten\nOnline-Vorlesung (u. a. am 12. Januar 2027)"), [], "das Datum gehört zur Vorlesung");
  assert.deepEqual(f("• Betriebe müssen eine Erklärung abgeben\n• Stand: Die neue Regel gilt ab dem 20.1.2027 für große Betriebe"), [], "zwei getrennte Punkte");
  assert.deepEqual(f("Überprüfung der Regel bis 20.1.2027"), []);
  assert.deepEqual(f("Klausur-Fall zum Beschluss vom 20.1.2027"), []);
  assert.deepEqual(f("Abgabe\nSeminararbeit: 15.3.2027"), ["2027-03-15 Abgabe"]);
});

test("Frist ohne Datum: Prüfungszeitraum, auch mitten in langen Absätzen", () => {
  const lang = `Anforderungen: ${"Regelmäßige Teilnahme und Lektüre werden erwartet, ".repeat(5)}dazu ein Referat. Die Hausarbeit ist spätestens zum Ende des zweiten Prüfungszeitraums abzugeben. Viel Erfolg!`;
  const [s] = fristenEn(lang, REF).sinFecha;
  assert.match(s, /^Die Hausarbeit ist spätestens zum Ende des zweiten Prüfungszeitraums/);
  assert.equal(fristenEn("Abgabe zum Ende der Prüfungszeiträume", REF).sinFecha.length, 1);
});

test("Dateien: Kursplan zählt als Syllabus, Gerichtsurteile werden nicht gelesen", () => {
  const s = (namen) => [{ modules: namen.map((filename, i) => ({ name: filename, modname: "resource", contents: [{ type: "file", filename, fileurl: `w${i}` }] })) }];
  const clave = (n) => archivosProbables(s([n])).elegidos[0].clave;
  for (const n of ["Course Plan.pdf", "Überblick und Kursstruktur.docx", "Kursprogramm.pdf"]) assert.equal(clave(n), "Syllabus", n);
  const r = archivosProbables(s(["Woche1.pdf", "EuGH_Muster_1985.pdf", "Urteil Beispiel.pdf", "Beurteilung.pdf", "Vorlesung Urteil.pdf"]), { todos: true });
  assert.deepEqual(r.elegidos.map((x) => x.f.filename).sort(), ["Beurteilung.pdf", "Vorlesung Urteil.pdf", "Woche1.pdf"]);
  assert.equal(r.total, 5, "ausgelassene Dateien werden mitgezählt");
});

// ------------------------------------------------------------------ nachgebautes Semester

const HOY = enZona(Math.floor(Date.now() / 1000)).dia;
const mas = (n) => {
  const d = new Date(HOY + n * 86_400_000);
  return { corto: `${d.getUTCDate()}.${d.getUTCMonth() + 1}.`, largo: `${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}`, sal: `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}` };
};
const pptx = (folien) =>
  Buffer.from(zipSync(Object.fromEntries(folien.map((ls, i) => [`ppt/slides/slide${i + 1}.xml`, strToU8(`<p:sld>${ls.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join("")}</p:sld>`)]))));

async function semester(cambios = {}) {
  const ahora = Math.floor(Date.now() / 1000);
  const pedidos = [];
  const srv = createServer(async (req, res) => {
    let cuerpo = "";
    for await (const t of req) cuerpo += t;
    const p = new URLSearchParams(cuerpo);
    const fn = p.get("wsfunction");
    const base = `http://127.0.0.1:${srv.address().port}`;
    if (!fn || req.url.includes("pluginfile")) {
      pedidos.push(decodeURIComponent(req.url.split("?")[0].split("/").pop()));
      res.setHeader("content-type", "application/octet-stream");
      return res.end(pptx([["Willkommen"], ["Termine", "Prüfungsleistung: Portfolio", `Abgabe: ${mas(60).largo}, 12:00 Uhr`], ["Inhalt", "Kapitel 1.2. Grundlagen"]]));
    }
    const datei = (filename) => [{ type: "file", filename, fileurl: `${base}/webservice/pluginfile.php/9/mod_resource/content/1/${encodeURIComponent(filename)}?forcedownload=1`, timemodified: 1 }];
    const r = {
      core_webservice_get_site_info: { userid: 1 },
      core_enrol_get_users_courses: [
        { id: 1, fullname: "Pädagogik", startdate: ahora - 60 * 86400 },
        { id: 2, fullname: "Alter Kurs", startdate: ahora - 900 * 86400 },
      ],
      core_course_get_contents: [
        { name: "Allgemeines", summary: "<p>Willkommen!</p>", modules: [
          { id: 10, modname: "label", name: "Bitte beachten: Das Exposé …", description: `<p>Bitte beachten:</p><p>Das Exposé ist bis <b>${mas(5).corto}</b> um 18 Uhr abzugeben.</p>` },
          { id: 11, modname: "resource", name: "Sitzung 1", contents: datei("01 Einführung.pptx") },
          { id: 12, modname: "resource", name: "Text von Dewey", contents: datei("Dewey.pdf") },
          { id: 13, modname: "label", name: "x", uservisible: false, description: `Abgabe ${mas(3).corto}` },
        ] },
      ],
      mod_assign_get_assignments: { courses: [] },
      mod_forum_get_forums_by_courses: [{ id: 7, course: 1, type: "news", name: "Ankündigungen" }],
      mod_forum_get_forum_discussions: { discussions: [{ discussion: 70, name: "Klausur verlegt", created: ahora - 86400, timemodified: ahora - 86400, message: `<p>Die Klausur findet am ${mas(30).largo} um 10:15 Uhr statt.</p>` }] },
      core_calendar_get_action_events_by_timesort: { events: [] },
      ...cambios,
    }[fn];
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(typeof r === "function" ? r(p) : r ?? { exception: "x", errorcode: "nofunc", message: `fehlt: ${fn}` }));
  }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const m = new Moodle({ url: `http://127.0.0.1:${srv.address().port}`, token: "t" });
  const werkzeuge = {};
  const ctx = {
    herramienta: (n, _d, _e, fn) => (werkzeuge[n] = fn),
    moodle: () => m,
    resolverCurso: async (c) => (c === undefined ? null : (await m.cursos()).find((x) => x.fullname === c)),
  };
  registrarFristen(ctx);
  registrarSchwerpunkte(ctx);
  return { m, pedidos, werkzeug: werkzeuge.fristen_suchen, schwerpunkte: werkzeuge.schwerpunkte_suchen, cerrar: () => (srv.closeAllConnections(), srv.close()) };
}

test("fristen_suchen: findet Infotext, Ankündigung und erste Präsentation ohne Kalendereintrag", async () => {
  const s = await semester();
  try {
    const t = await s.werkzeug({});
    const zeilen = t.split("\n").filter((l) => /^- \p{L}{2}\.?, /u.test(l));
    assert.equal(zeilen.length, 3, t);
    assert.ok(zeilen[0].includes(`${mas(5).sal}, 18:00 (in 5 Tagen) · Abgabe · Pädagogik`), t);
    assert.ok(zeilen[1].includes(`${mas(30).sal}, 10:15 (in 30 Tagen) · Prüfung`), t);
    assert.ok(zeilen[2].includes(`${mas(60).sal}, 12:00 (in 60 Tagen) · Abgabe`), t);
    assert.match(t, /Infotext in „Allgemeines“ · Jahr ergänzt/);
    assert.match(t, /Ankündigung vom .* \[Diskussion 70\]/);
    assert.match(t, /01 Einführung\.pptx, Folie 2/);
    assert.match(t, /Nicht geprüft, weil älter: Alter Kurs/);
    assert.match(t, /1 weitere Dateien nicht gelesen/);
    assert.ok(!t.includes(mas(3).sal), "verborgene Texte bleiben verborgen");
    assert.deepEqual(s.pedidos, ["01 Einführung.pptx"]);
    await s.werkzeug({});
    assert.equal(s.pedidos.length, 1, "gelesene Präsentationen werden nicht erneut geladen");
    assert.ok(t.length < 2000, `kurz: ${t.length}`);
  } finally {
    s.cerrar();
  }
});

test("fristen_suchen: Namen ohne HTML-Zeichen, Textfeld ohne Text, kürzlich geöffnete alte Kurse", async () => {
  const ahora = Math.floor(Date.now() / 1000);
  const s = await semester({
    core_enrol_get_users_courses: [
      { id: 1, fullname: "Pädagogik", startdate: ahora - 60 * 86400 },
      { id: 2, fullname: "Didaktik", startdate: ahora - 250 * 86400, enddate: ahora - 70 * 86400, lastaccess: ahora - 3 * 86400 },
    ],
    core_course_get_contents: [{ name: `${mas(9).corto}: Theorie &amp; Praxis`, summary: "<p>Referat: Gruppe 2</p>", modules: [{ id: 20, modname: "label", name: "Gruppenarbeit Thema A", description: "<p></p>" }] }],
  });
  try {
    const t = await s.werkzeug({});
    assert.match(t, /Abschnitt „.*Theorie & Praxis“/);
    assert.match(t, /kürzlich geöffnet: Didaktik \[ID 2\]/);
    assert.match(await s.schwerpunkte({ curso: "Pädagogik", anlass: "gruppenarbeit" }), /Gruppenarbeit Thema A/);
  } finally {
    s.cerrar();
  }
});

test("fristen_suchen: meldet, was nicht ging, und bricht nicht ab", async () => {
  const s = await semester({ mod_forum_get_forums_by_courses: undefined, core_calendar_get_action_events_by_timesort: undefined });
  try {
    const t = await s.werkzeug({ curso: "Pädagogik", alle_dateien: true });
    assert.match(t, /Nicht abrufbar: .*Ankündigungen/);
    assert.match(t, /Moodle-Kalender/);
    assert.match(t, /Ohne lesbaren Text.*Dewey\.pdf → \/pluginfile\.php/, "kein echtes PDF: wird genannt statt verschwiegen");
    assert.ok(t.includes(mas(5).sal));
    await assert.rejects(s.werkzeug({ alle_dateien: true }), /nur zusammen mit curso/);
  } finally {
    s.cerrar();
  }
});

test("Kalender: mehr als 50 Fristen gehen nicht verloren", async () => {
  const alle = Array.from({ length: 120 }, (_, i) => ({ id: i + 1, name: `A${i}`, timesort: 1e9 + i }));
  const s = await semester({
    core_calendar_get_action_events_by_timesort: (p) => {
      const tras = Number(p.get("aftereventid") ?? 0);
      return { events: alle.filter((e) => e.id > tras).slice(0, 50) };
    },
  });
  try {
    assert.equal((await s.m.vencimientos({})).length, 120);
  } finally {
    s.cerrar();
  }
});

// ------------------------------------------------------------------ Schwerpunkte

test("Textstellen: Ausdrückliches zuerst, bloße Erwähnungen nur als Notlösung", () => {
  const textos = [
    { texto: "Die Klausur ist am 10.2.", fuente: "A" },
    { texto: "Theorien des Lernens\nBehaviorismus", fuente: "B" },
    { texto: "Klausur: Schwerpunkte\n- Dewey\n- Humboldt\nDauer: 90 Minuten", fuente: "C" },
    { texto: "Konstruktivismus (klausurrelevant!)", fuente: "D" },
  ];
  const r = pasajes(textos, "klausur").map((x) => x.fuente);
  assert.equal(r[0], "C");
  assert.ok(r.includes("D") && !r.includes("B") && !r.includes("A"), r.join());
  assert.deepEqual(pasajes(textos.slice(0, 2), "klausur").map((x) => x.fuente), ["A"]);
  const s = pasajes([...textos, { texto: "Leistungsnachweis\nPortfolio, 10 Seiten", fuente: "S", clave: "Syllabus" }], "praesentation");
  assert.deepEqual(s.map((x) => x.fuente), ["S"], "der Syllabus zählt auch ohne das genaue Stichwort");
  const g = pasajes([{ texto: "Gruppenarbeit\nMax. 4 Personen, Bewertungskriterien: Inhalt, Form", fuente: "G" }, ...textos], "gruppenarbeit");
  assert.deepEqual(g.map((x) => x.fuente), ["G"]);
  assert.ok(pasajes([{ texto: `Klausurthemen\n${"lang ".repeat(2000)}`, fuente: "L" }], "klausur")[0].cita.length < 1300);
});

test("Textstellen: englische Prüfungsfragen ja, Literatur und Lebensläufe nein", () => {
  const buch = { archivo: true, fuente: "Kapitel 4.pdf, S. 7", texto: "Die Ergebnisse werden hier mit einem Schwerpunkt auf Lern-\nprozessen präsentiert, wie sie in der Forschung seit lan-\ngem beschrieben sind und weiter untersucht werden." };
  const textos = [
    buch,
    { fuente: "Woche 2", texto: "Oral and written exam questions covered in today's lesson:\n– What is memory?" },
    { fuente: "Plan", clave: "Syllabus", archivo: true, texto: "Final Test (50 p)\nReading: 20 marks\nEssay: 30 marks" },
    { fuente: "Person", clave: "erste Präsentation", archivo: true, texto: "Beispielperson\nPsychologie mit Schwerpunkt im Bereich Lernen; Umsetzung fachlicher Anforderungen\nVorträge" },
    { fuente: "Schluss", clave: "erste Präsentation", archivo: true, texto: "Schluss\nBewertung: die Ergebnisse einordnen" },
  ];
  assert.deepEqual(pasajes(textos, "klausur").map((x) => x.fuente).sort(), ["Plan", "Woche 2"]);
  assert.ok(!pasajes(textos, "praesentation").some((x) => x.fuente === buch.fuente));
  assert.equal(pasajes([{ ...buch, fuente: "Leitfaden Präsentation.pdf" }], "praesentation").length, 1, "der Dateiname passt");
  assert.equal(pasajes([{ archivo: true, fuente: "Hinweise Hausarbeit.pptx, Folie 3", texto: "Umfang und Aufbau\n2.000 Wörter, 8 Seiten" }], "hausarbeit").length, 1, "das Stichwort steht nur im Dateinamen");
  assert.equal(pasajes([{ fuente: "Woche 3", texto: "Possible oral questions for today:\n– What is learning?" }], "klausur").length, 1);
  const [lang] = pasajes([{ fuente: "S", clave: "Syllabus", texto: `Schwerpunkt: Grundlagen\n${"Thema einer Woche\n".repeat(80)}Hausarbeit: 10 Seiten` }], "hausarbeit");
  assert.match(lang.cita, /Hausarbeit: 10 Seiten/, "der Ausschnitt zeigt die Stelle zum Anlass");
});

test("schwerpunkte_suchen: Textstellen mit Quelle, Themenliste und Lücken", async () => {
  const s = await semester();
  try {
    const t = await s.schwerpunkte({ curso: "Pädagogik", anlass: "klausur" });
    assert.match(t, /Ankündigung vom .* \[Diskussion 70\]/);
    assert.match(t, /01 Einführung\.pptx, Folie 2/);
    assert.match(t, /## Themen im Kurs[\s\S]*Text von Dewey/);
    assert.match(t, /Ohne lesbaren Text.*Dewey\.pdf/);
    assert.match(t, /abgeleitet/);
    const p = await s.schwerpunkte({ curso: "Pädagogik", anlass: "praesentation" });
    assert.match(p, /Folie 2 \(erste Präsentation\)\nTermine\nPrüfungsleistung: Portfolio/);
    assert.match(p, /Syllabus: nicht gefunden · Erste Präsentation: 01 Einführung\.pptx/);
  } finally {
    s.cerrar();
  }
});

// ------------------------------------------------------------------ Token sparen

test("lange Texte: erst der Anfang, dann gezielt weiter, ohne Lücke", async () => {
  const texto = Array.from({ length: 4000 }, (_, i) => `Zeile ${i}`).join("\n");
  const erst = trozo(texto);
  assert.ok(erst.length < 15_300);
  const desde = Number(erst.match(/desde=(\d+)/)[1]);
  const rest = trozo(texto, desde);
  assert.equal(erst.split("\n\n[Gekürzt")[0] + rest, texto);
  assert.equal(trozo(texto, 0), texto, "desde=0: gleich viel Text");
  assert.equal(trozo("x".repeat(16_000)).length, 16_000, "ein kleiner Rest kommt gleich mit");
  assert.match(trozo("abc", 10), /endet bei Zeichen 3/);
  assert.equal(textoPorLectura({ MOODLE_TEXTO_POR_LECTURA: "999999" }), 60_000);
  assert.equal(textoPorLectura({ MOODLE_TEXTO_POR_LECTURA: "x" }), 15_000);
  const r = await contenidoArchivo({ datos: Buffer.from(texto), nombre: "a.txt", desde });
  assert.equal(r.texto, rest);
});

test("kurze Dateipfade lassen sich wieder zur vollen Adresse machen", () => {
  const base = "https://m.test/moodle";
  const voll = `${base}/webservice/pluginfile.php/1/mod_resource/content/1/Skript.pdf?forcedownload=1`;
  assert.equal(rutaArchivo(voll, base), "/pluginfile.php/1/mod_resource/content/1/Skript.pdf");
  assert.equal(urlCompleta(rutaArchivo(voll, base), base), `${base}/pluginfile.php/1/mod_resource/content/1/Skript.pdf`);
  assert.equal(new URL(urlCompleta("//boese.test/x", base)).host, "m.test", "kein Wechsel zu fremden Seiten");
  assert.equal(lineaArchivo({ filename: "Übung.pdf", fileurl: `${base}/pluginfile.php/1/%C3%9Cbung.pdf` }, base), "Übung.pdf → /pluginfile.php/1/%C3%9Cbung.pdf");
  assert.equal(acortar("eins zwei drei vier", 10), "eins zwei…");
});
