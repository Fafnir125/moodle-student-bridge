import { test } from "node:test";
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";
import { Moodle, MoodleError, aplanar, esProfesor, hace, htmlATexto, nombreRol, normalizar, textoOffice } from "../src/moodle.js";

test("hace: relative Zeit des letzten Zugriffs", () => {
  const ahora = 1_000_000;
  assert.equal(hace(0, ahora), "nie");
  assert.equal(hace(ahora - 20, ahora), "gerade eben");
  assert.equal(hace(ahora - 180, ahora), "vor 3 min");
  assert.equal(hace(ahora - 13 * 3600, ahora), "vor 13 h");
  assert.equal(hace(ahora - 4 * 86400, ahora), "vor 4 Tagen");
});

test("Rollen: lesbare Namen und Erkennung von Lehrenden", () => {
  assert.equal(nombreRol({ name: "", shortname: "editingteacher" }), "Trainer/in");
  assert.equal(nombreRol({ name: "Tutor", shortname: "x" }), "Tutor");
  assert.equal(esProfesor({ roles: [{ shortname: "teacher" }] }), true);
  assert.equal(esProfesor({ roles: [{ shortname: "student" }] }), false);
});

test("Moodle.gruposDelCurso ignoriert 'Alle Teilnehmer/innen' und verträgt fehlende Rechte", async () => {
  globalThis.fetch = async (_u, init) => {
    const fn = new URLSearchParams(init.body).get("wsfunction");
    if (fn === "core_group_get_groups_for_selector")
      return Response.json({ groups: [{ id: "0", name: "Todos" }, { id: "25", name: "5" }] });
    return Response.json({ exception: "x", errorcode: "nopermissions", message: "no" });
  };
  const m = new Moodle({ url: "https://m.test", token: "t" });
  assert.deepEqual(await m.gruposDelCurso(1), [{ id: 25, name: "5" }]);
});
import { nombreEvento, pendiente } from "../src/resumen.js";
import { avisosPendientes, notificacionesNuevas } from "../src/recordar.js";

test("aplanar baut verschachtelte Parameter im Moodle-Stil", () => {
  const p = aplanar({ courseids: [3, 5], opt: { a: true, b: null }, wsfunction: "x" });
  assert.equal(p.toString(), "courseids%5B0%5D=3&courseids%5B1%5D=5&opt%5Ba%5D=1&wsfunction=x");
});

test("htmlATexto: Listen, Entities, Tabellen und Leerzeichen", () => {
  const html = "<p>Hola&nbsp;&aacute;rbol &ndash; ok</p>\r\n<ul><li>uno</li>\r\n<li>dos</li></ul>" +
    "<table><tr>\r\n<td><p>A</p></td>\r\n<td>B</td></tr><tr><td>1</td><td>2</td></tr></table>";
  assert.equal(htmlATexto(html), "Hola árbol – ok\n- uno\n- dos\n\n| A | B |\n| --- | --- |\n| 1 | 2 |");
  assert.equal(htmlATexto('<a href="https://x.y">link</a>'), "link (https://x.y)");
  assert.equal(htmlATexto("&#241;&#x41;"), "ñA");
});

test("normalizar entfernt Akzente und Großschreibung", () => {
  assert.equal(normalizar("FÍSICA Ñandú"), "fisica nandu");
});

test("textoOffice liest docx und ignoriert Zeichnungspositionen", () => {
  const doc = '<w:document><w:body><w:p><w:r><wp:posOffset>145732</wp:posOffset><w:t>Hola</w:t></w:r><w:r><w:t xml:space="preserve"> mundo</w:t></w:r></w:p>' +
    "<w:p><w:r><w:t>x &amp; y</w:t></w:r><m:r><m:t>a+b</m:t></m:r></w:p></w:body></w:document>";
  const zip = zipSync({ "word/document.xml": strToU8(doc) });
  assert.deepEqual(textoOffice(zip), { tipo: "docx", texto: "Hola mundo\nx & ya+b" });
});

test("textoOffice liest pptx in der richtigen Reihenfolge mit Notizen", () => {
  const slide = (t) => strToU8(`<p:sld><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:sld>`);
  const zip = zipSync({
    "ppt/slides/slide10.xml": slide("Diez"),
    "ppt/slides/slide2.xml": slide("Dos"),
    "ppt/notesSlides/notesSlide2.xml": slide("nota"),
  });
  const r = textoOffice(zip);
  assert.equal(r.tipo, "pptx");
  assert.ok(r.texto.indexOf("Dos") < r.texto.indexOf("Diez"));
  assert.match(r.texto, /\[Notizen\] nota/);
});

test("textoOffice liefert null, wenn es kein ZIP ist", () => {
  assert.equal(textoOffice(Buffer.from("%PDF-1.4")), null);
});

function moodleFalso(respuestas) {
  const llamadas = [];
  globalThis.fetch = async (url, init) => {
    const params = new URLSearchParams(init.body);
    const fn = params.get("wsfunction");
    llamadas.push({ fn, params });
    const r = respuestas[fn];
    return new Response(JSON.stringify(typeof r === "function" ? r(params) : r), { headers: { "content-type": "application/json" } });
  };
  return llamadas;
}

test("Moodle.llamar macht aus Ausnahmen einen MoodleError mit Code", async () => {
  moodleFalso({ core_webservice_get_site_info: { exception: "x", errorcode: "invalidtoken", message: "Token no válido" } });
  const m = new Moodle({ url: "https://m.test/", token: "t" });
  await assert.rejects(m.sitio(), (e) => e instanceof MoodleError && e.codigo === "invalidtoken");
});

test("Moodle.tareas fragt alle Kurse ab und nutzt den Cache", async () => {
  const llamadas = moodleFalso({
    core_webservice_get_site_info: { userid: 7 },
    core_enrol_get_users_courses: [{ id: 1, fullname: "Física" }, { id: 2, fullname: "Cálculo" }],
    mod_assign_get_assignments: {
      courses: [{ id: 1, fullname: "Física", shortname: "fis", assignments: [{ id: 10, name: "Proyecto" }] }],
    },
  });
  const m = new Moodle({ url: "https://m.test", token: "t" });
  const t = await m.tareas();
  await m.tareas();
  assert.deepEqual(t.map((x) => [x.id, x.curso]), [[10, "Física"]]);
  const asig = llamadas.filter((l) => l.fn === "mod_assign_get_assignments");
  assert.equal(asig.length, 1, "la segunda llamada sale de la caché");
  assert.equal(asig[0].params.get("courseids[1]"), "2");
  assert.equal(asig[0].params.get("wstoken"), "t");
});

test("Moodle.urlArchivo läuft über webservice/pluginfile mit Token", () => {
  const m = new Moodle({ url: "https://m.test", token: "abc" });
  assert.equal(m.urlArchivo("https://m.test/pluginfile.php/1/a.pdf").href, "https://m.test/webservice/pluginfile.php/1/a.pdf?token=abc");
  assert.equal(
    m.urlArchivo("https://m.test/webservice/pluginfile.php/1/a.pdf?forcedownload=1").href,
    "https://m.test/webservice/pluginfile.php/1/a.pdf?forcedownload=1&token=abc",
  );
});

test("nombreEvento entfernt Zusätze von Moodle", () => {
  assert.equal(nombreEvento({ name: "Sellos 2 is due" }), "Sellos 2");
  assert.equal(nombreEvento({ name: "Protokoll 2 ist fällig." }), "Protokoll 2");
  assert.equal(nombreEvento({ name: "Aufgabe 3 ist zur Bewertung fällig." }), "Aufgabe 3");
  assert.equal(nombreEvento({ name: "Test 1 endet" }), "Test 1");
  assert.equal(nombreEvento({ name: "Vencimiento de Guía APE 6" }), "Guía APE 6");
});

const ev = (horas, actionable = true) => ({ name: `e${horas}`, timesort: 1_000_000 + horas * 3600, action: { actionable, name: "Agregar entrega" } });

test("avisosPendientes: jede Erinnerung fällt in genau einen Durchlauf", () => {
  const ahora = 1_000_000;
  const horas = [3, 24];
  const eventos = [ev(23.5), ev(24.5), ev(2.1), ev(3), ev(1.9), ev(23.9, false)];
  const r = avisosPendientes(eventos, { ahora, horas, intervaloMin: 60 });
  assert.deepEqual(r.map((a) => [a.evento.name, a.horas]), [["e23.5", 24], ["e2.1", 3], ["e3", 3]]);
});

test("avisosPendientes: bei 48 stündlichen Durchläufen meldet sich jede Abgabe genau 2-mal", () => {
  const vence = 1_000_000 + 30 * 3600 + 1234;
  const e = { name: "x", timesort: vence, action: { actionable: true } };
  let total = 0;
  for (let h = 0; h < 48; h++) total += avisosPendientes([e], { ahora: 1_000_000 + h * 3600, horas: [3, 24], intervaloMin: 60 }).length;
  assert.equal(total, 2);
});

test("pendiente nur, wenn Moodle eine Aktion anbietet", () => {
  assert.equal(pendiente(ev(1)), true);
  assert.equal(pendiente(ev(1, false)), false);
  assert.equal(pendiente({}), false);
});

test("notificacionesNuevas filtert nach Zeitfenster und Bewertungen", () => {
  const ahora = 10_000;
  const n = [
    { subject: "Calificación publicada", timecreated: ahora - 60, read: false },
    { subject: "Nuevo inicio de sesión", timecreated: ahora - 60, read: false },
    { subject: "Calificación vieja", timecreated: ahora - 7200, read: false },
    { subject: "Retroalimentación", timecreated: ahora - 60, read: true },
  ];
  assert.deepEqual(notificacionesNuevas(n, { ahora, intervaloMin: 60 }).map((x) => x.subject), ["Calificación publicada"]);
});

test("htmlATexto lässt Tabellen als Markdown, extracto glättet sie ohne Trennzeilen", async () => {
  const { htmlATexto, extracto } = await import("../src/moodle.js");
  const html = "<p>Nota</p><table><tr><td>Ejercicio</td><td>Calificación</td></tr><tr><td>1</td><td>0,5</td></tr><tr><td></td><td></td></tr></table><p>Buen trabajo</p>";
  assert.equal(htmlATexto(html), "Nota\n\n| Ejercicio | Calificación |\n| --- | --- |\n| 1 | 0,5 |\n\nBuen trabajo");
  assert.equal(extracto(html, 200), "Nota | Ejercicio | Calificación | | 1 | 0,5 | Buen trabajo");
});
