// Tests de las acciones de escritura contra un Moodle SIMULADO (no tocan ningún Moodle real).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Moodle } from "../src/moodle.js";
import { Confirmaciones, analizarTarea, ejecutar, tiposPermitidos, validarContenido } from "../src/escritura.js";

const AHORA = Math.floor(Date.now() / 1000);
const dir = await mkdtemp(join(tmpdir(), "msb-test-"));
process.env.MOODLE_HISTORIAL = join(dir, "historial.jsonl");
const dirArchivos = await mkdtemp(join(tmpdir(), "msb-archivos-"));
const zip = join(dirArchivos, "tarea.zip");
await writeFile(zip, Buffer.alloc(2048, 1));

// ---------------- Moodle simulado

function tareaBase(extra = {}) {
  return {
    id: 50, cmid: 500, name: "Guía 6", curso: "Prog", course: 1,
    duedate: AHORA + 86400, cutoffdate: AHORA + 86400, allowsubmissionsfromdate: AHORA - 86400,
    submissiondrafts: 0, teamsubmission: 0, attemptreopenmethod: "manual", maxattempts: -1, timelimit: 0,
    configs: [
      { subtype: "assignsubmission", plugin: "file", name: "enabled", value: "1" },
      { subtype: "assignsubmission", plugin: "file", name: "maxfilesubmissions", value: "1" },
      { subtype: "assignsubmission", plugin: "file", name: "maxsubmissionsizebytes", value: "1000000" },
      { subtype: "assignsubmission", plugin: "file", name: "filetypeslist", value: "archive,.zip" },
    ],
    ...extra,
  };
}

function estado({ status = "new", canedit = true, locked = false, submissionsenabled = true, files = [], graded = false } = {}) {
  return {
    lastattempt: {
      submissionsenabled, locked, canedit, graded, gradingstatus: graded ? "graded" : "notgraded",
      submission: { status, attemptnumber: 0, plugins: [{ type: "file", fileareas: [{ area: "submission_files", files }] }] },
    },
  };
}

let llamadas, subidas, escenario;
beforeEach(() => {
  llamadas = [];
  subidas = [];
  escenario = { tarea: tareaBase(), estado: estado() };
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes("/webservice/upload.php")) {
      subidas.push(init.body.get("file_1").name);
      return Response.json([{ itemid: 777, filename: init.body.get("file_1").name }]);
    }
    if (u.includes("/webservice/pluginfile.php")) return new Response(Buffer.from("viejo"), { headers: { "content-type": "application/zip" } });
    const p = new URLSearchParams(init.body);
    const fn = p.get("wsfunction");
    llamadas.push({ fn, p });
    const r = {
      core_webservice_get_site_info: { userid: 9, usermaxuploadfilesize: 5_000_000 },
      core_enrol_get_users_courses: [{ id: 1, fullname: "Prog" }],
      mod_assign_get_assignments: { courses: [{ id: 1, fullname: "Prog", shortname: "p", assignments: [escenario.tarea] }] },
      mod_assign_get_submission_status: escenario.estado,
      core_files_get_unused_draft_itemid: { itemid: 555 },
      mod_assign_save_submission: escenario.guardar ?? [],
      mod_assign_submit_for_grading: [],
      mod_assign_remove_submission: { status: true, warnings: [] },
      core_message_send_messages_to_conversation: [{ id: 1 }],
      core_message_send_instant_messages: [{ msgid: 3 }],
    }[fn];
    if (r === undefined) throw new Error(`función no simulada: ${fn}`);
    return Response.json(r);
  };
});

const m = () => new Moodle({ url: "https://m.test", token: "t", escritura: true });
const resolverTarea = async () => escenario.tarea;
const nombres = () => llamadas.map((l) => l.fn).filter((f) => !/site_info|get_users_courses|get_assignments|get_submission_status/.test(f));

// ---------------- confirmaciones

test("Confirmaciones: nur einmal nutzbar, laufen ab, Groß-/Kleinschreibung egal", () => {
  let t = 0;
  const c = new Confirmaciones(() => t);
  const cod = c.crear({ tipo: "x" });
  assert.match(cod, /^[A-Z2-9]{6}$/);
  assert.equal(c.tomar(cod.toLowerCase()).tipo, "x");
  assert.throws(() => c.tomar(cod), /unbekannt oder schon benutzt/);
  const cod2 = c.crear({ tipo: "y" });
  t = 11 * 60_000;
  assert.throws(() => c.tomar(cod2), /abgelaufen/);
});

// ---------------- reglas

test("tiposPermitidos löst Moodle-Gruppen auf", () => {
  const t = tiposPermitidos("archive,.pdf");
  assert.ok(t.extensiones.has(".zip") && t.extensiones.has(".rar") && t.extensiones.has(".pdf"));
  assert.equal(tiposPermitidos(""), null);
  assert.deepEqual(tiposPermitidos("raro_grupo").desconocidos, ["raro_grupo"]);
});

test("analizarTarea: ohne Online-Abgabe (Fall 'Sellos 2')", async () => {
  escenario.tarea = tareaBase({ configs: [{ subtype: "assignsubmission", plugin: "comments", name: "enabled", value: "1" }] });
  escenario.estado = estado({ submissionsenabled: false, canedit: false });
  const a = await analizarTarea(m(), escenario.tarea, AHORA);
  assert.match(a.disponibilidad, /online nichts abgeben/);
  assert.equal(a.bloqueos.length, 1);
});

test("analizarTarea: offen und bearbeitbar (Fall 'Guía APE 6')", async () => {
  const a = await analizarTarea(m(), escenario.tarea, AHORA);
  assert.deepEqual(a.bloqueos, []);
  assert.match(a.disponibilidad, /Offen/);
  assert.ok(a.avisos.some((x) => /nutzt KEINE Entwürfe/.test(x)));
});

test("analizarTarea: geschlossen, gesperrt, noch nicht offen und abgegeben ohne Bearbeitung", async () => {
  const casos = [
    [tareaBase({ cutoffdate: AHORA - 1 }), estado(), /Geschlossen/],
    [tareaBase(), estado({ locked: true }), /gesperrt/],
    [tareaBase({ allowsubmissionsfromdate: AHORA + 3600 }), estado(), /noch nicht möglich/],
    [tareaBase({ submissiondrafts: 1 }), estado({ status: "submitted", canedit: false }), /nur die Lehrperson kann sie wieder öffnen/],
  ];
  for (const [t, e, re] of casos) {
    escenario.tarea = t;
    escenario.estado = e;
    const a = await analizarTarea(m(), t, AHORA);
    assert.match(a.bloqueos.join(" "), re);
  }
});

test("analizarTarea: warnt bei verspätet, Gruppe, bewertet und Zeitbegrenzung", async () => {
  escenario.tarea = tareaBase({ duedate: AHORA - 60, cutoffdate: 0, teamsubmission: 1, timelimit: 1800, requiresubmissionstatement: 1, submissionstatement: "Es mi trabajo" });
  escenario.estado = estado({ graded: true });
  escenario.estado.lastattempt.usergroups = [3];
  escenario.estado.lastattempt.teamsubmission = escenario.estado.lastattempt.submission;
  const a = await analizarTarea(m(), escenario.tarea, AHORA);
  const txt = a.avisos.join("\n");
  for (const re of [/VERSPÄTETE/, /GRUPPENABGABE/, /SCHON BEWERTET/, /STARTET die Zeit/, /Es mi trabajo/]) assert.match(txt, re);
  assert.deepEqual(a.bloqueos, []);
});

test("validarContenido: Anzahl, Typ, Größe, leer und Ersetzen", async () => {
  const a = await analizarTarea(m(), escenario.tarea, AHORA);
  a.archivosActuales = [{ filename: "viejo.zip", filesize: 10 }];
  const v1 = validarContenido(a, { archivosNuevos: [{ nombre: "a.txt", tamano: 5 }, { nombre: "b.zip", tamano: 0 }] });
  assert.match(v1.problemas.join(" "), /höchstens 1/);
  assert.match(v1.problemas.join(" "), /\.txt nicht erlaubt/);
  assert.match(v1.problemas.join(" "), /leer/);
  const v2 = validarContenido(a, { archivosNuevos: [{ nombre: "n.zip", tamano: 2_000_000 }] });
  assert.match(v2.problemas.join(" "), /zu groß/);
  const v3 = validarContenido(a, { archivosNuevos: [{ nombre: "n.zip", tamano: 100 }] });
  assert.deepEqual(v3.problemas, []);
  assert.match(v3.avisos.join(" "), /GELÖSCHT.*viejo\.zip/);
  const v4 = validarContenido(a, { archivosNuevos: [{ nombre: "n.zip", tamano: 100 }], modo: "agregar" });
  assert.match(v4.problemas.join(" "), /wären aber 2/);
});

// ---------------- ejecución (Moodle simulado)

test("Abgabe: lädt die Datei hoch und speichert (ohne Entwürfe kein submit_for_grading)", async () => {
  const r = await ejecutar(m(), { tipo: "entrega", assignid: 50, archivos: [zip], modo: "reemplazar", enviar: false }, { resolverTarea });
  assert.deepEqual(subidas, ["tarea.zip"]);
  assert.deepEqual(nombres(), ["mod_assign_save_submission"]);
  const p = llamadas.find((l) => l.fn === "mod_assign_save_submission").p;
  assert.equal(p.get("plugindata[files_filemanager]"), "777");
  assert.match(r.texto, /✔ Abgabe gespeichert/);
});

test("Abgabe mit Entwürfen + enviar: speichert und gibt danach zur Bewertung ab", async () => {
  escenario.tarea = tareaBase({ submissiondrafts: 1 });
  await ejecutar(m(), { tipo: "entrega", assignid: 50, archivos: [zip], modo: "reemplazar", enviar: true }, { resolverTarea });
  assert.deepEqual(nombres(), ["mod_assign_save_submission", "mod_assign_submit_for_grading"]);
});

test("Abgabe im Modus agregar lädt vorhandene Dateien erneut hoch", async () => {
  escenario.tarea = tareaBase({ configs: tareaBase().configs.map((c) => (c.name === "maxfilesubmissions" ? { ...c, value: "5" } : c)) });
  escenario.estado = estado({ files: [{ filename: "viejo.zip", filesize: 5, fileurl: "https://m.test/webservice/pluginfile.php/1/viejo.zip" }] });
  await ejecutar(m(), { tipo: "entrega", assignid: 50, archivos: [zip], modo: "agregar", enviar: false }, { resolverTarea });
  assert.deepEqual(subidas, ["viejo.zip", "tarea.zip"]);
});

test("Abgabe: schließt die Aufgabe zwischen Vorbereiten und Bestätigen, wird ohne Hochladen abgebrochen", async () => {
  escenario.tarea = tareaBase({ cutoffdate: Math.floor(Date.now() / 1000) - 10 });
  await assert.rejects(
    ejecutar(m(), { tipo: "entrega", assignid: 50, archivos: [zip], modo: "reemplazar", enviar: false }, { resolverTarea }),
    /Abgebrochen, es wurde nichts gesendet/,
  );
  assert.deepEqual(subidas, []);
  assert.deepEqual(nombres(), []);
});

test("Abgabe: verlangt die Zustimmung zur Erklärung, wenn die Aufgabe sie fordert", async () => {
  await assert.rejects(
    ejecutar(m(), { tipo: "entrega", assignid: 50, archivos: [zip], modo: "reemplazar", requiereDeclaracion: true }, { resolverTarea }),
    /Eigenständigkeitserklärung/,
  );
  assert.deepEqual(subidas, []);
});

test("Abgabe: Warnungen von Moodle beim Speichern werden als Fehler gemeldet", async () => {
  escenario.guardar = [{ item: "x", message: "Archivo inválido" }];
  await assert.rejects(
    ejecutar(m(), { tipo: "entrega", assignid: 50, archivos: [zip], modo: "reemplazar" }, { resolverTarea }),
    /Archivo inválido/,
  );
});

test("Abgabe löschen: prüft erneut und ruft remove_submission auf", async () => {
  escenario.estado = estado({ status: "submitted", files: [{ filename: "a.zip" }] });
  const r = await ejecutar(m(), { tipo: "borrar_entrega", assignid: 50, nombre: "Guía 6" }, { resolverTarea });
  assert.deepEqual(nombres(), ["mod_assign_remove_submission"]);
  assert.equal(llamadas.find((l) => l.fn === "mod_assign_remove_submission").p.get("userid"), "9");
  assert.match(r.texto, /gelöscht/);
});

test("Mitteilung: an eine Unterhaltung oder an ein Konto", async () => {
  await ejecutar(m(), { tipo: "mensaje", conversacion: 12, texto: "hola" });
  await ejecutar(m(), { tipo: "mensaje", usuario: 4, texto: "hola" });
  assert.deepEqual(nombres(), ["core_message_send_messages_to_conversation", "core_message_send_instant_messages"]);
  assert.equal(llamadas[0].p.get("messages[0][text]"), "hola");
});

test("der Verlauf enthält nie das Token", async () => {
  const { registrar } = await import("../src/escritura.js");
  await registrar({ accion: "prueba", objetivo: "x", resultado: "ok" });
  const h = await readFile(process.env.MOODLE_HISTORIAL, "utf8");
  assert.ok(h.includes('"accion":"prueba"'));
  assert.ok(!h.includes('"t"') && !/token/i.test(h));
});
