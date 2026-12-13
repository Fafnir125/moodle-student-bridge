// Flujo completo del modo remoto con archivos, contra un Moodle FALSO levantado en el propio test:
// descargar por enlace → enlace de entrega de Moodle (el estudiante sube ahí) → nada pasa por el servidor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { unzipSync, strFromU8 } from "fflate";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { generarClave } from "../src/remoto.js";
import { CLAVE_DATOS } from "../src/salida.js";

const PDF = Buffer.from("%PDF-1.4 apuntes de prueba");
const TOKEN = "e".repeat(32);

/** Moodle mínimo: lo justo para un curso con un PDF y una tarea que acepta 1 .pdf. */
function moodleFalso({ funciones = [] } = {}) {
  const recibido = { subidas: [], guardado: null, pluginfileConToken: 0 };
  let entregado = false;
  const srv = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const cuerpo = await new Promise((ok) => {
      const p = [];
      req.on("data", (c) => p.push(c));
      req.on("end", () => ok(Buffer.concat(p)));
    });
    const json = (o) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(o));
    };
    if (url.pathname.startsWith("/webservice/pluginfile.php")) {
      if (url.searchParams.get("token") === TOKEN) recibido.pluginfileConToken++;
      res.writeHead(200, { "content-type": "application/pdf" });
      return res.end(PDF);
    }
    if (url.pathname === "/webservice/upload.php") {
      const nombre = cuerpo.toString("latin1").match(/filename="([^"]+)"/)?.[1];
      recibido.subidas.push({ nombre, tieneContenido: cuerpo.includes(Buffer.from("informe final")) });
      return json([{ itemid: 4321, filename: nombre }]);
    }
    const p = new URLSearchParams(cuerpo.toString());
    const fn = p.get("wsfunction");
    const tarea = {
      id: 77, cmid: 700, name: "Informe final", course: 5, duedate: Math.floor(Date.now() / 1000) + 86400, cutoffdate: 0,
      allowsubmissionsfromdate: 0, submissiondrafts: 0, teamsubmission: 0, timelimit: 0, attemptreopenmethod: "none",
      configs: [
        { subtype: "assignsubmission", plugin: "file", name: "enabled", value: "1" },
        { subtype: "assignsubmission", plugin: "file", name: "maxfilesubmissions", value: "1" },
        { subtype: "assignsubmission", plugin: "file", name: "maxsubmissionsizebytes", value: "1048576" },
        { subtype: "assignsubmission", plugin: "file", name: "filetypeslist", value: ".pdf" },
      ],
    };
    const r = {
      core_webservice_get_site_info: { userid: 9, fullname: "Estudiante Prueba", sitename: "Moodle falso", usermaxuploadfilesize: 1048576, release: "4.1", functions: funciones.map((name) => ({ name })) },
      core_enrol_get_users_courses: [{ id: 5, fullname: "Física", shortname: "fis" }],
      core_course_get_contents: [{ name: "Unidad 1", modules: [{ id: 50, name: "Apuntes", modname: "resource", contents: [{ type: "file", filename: "apuntes.pdf", filepath: "/", filesize: PDF.length, mimetype: "application/pdf", fileurl: `http://127.0.0.1:${srv.address().port}/webservice/pluginfile.php/1/mod_resource/content/1/apuntes.pdf` }] }] }],
      mod_assign_get_assignments: { courses: [{ id: 5, fullname: "Física", shortname: "fis", assignments: [tarea] }] },
      mod_assign_get_submission_status: { lastattempt: { submissionsenabled: true, canedit: true, locked: false, submission: { status: entregado ? "submitted" : "new", plugins: [{ type: "file", fileareas: [{ area: "submission_files", files: entregado ? [{ filename: "informe.pdf" }] : [] }] }] } } },
      core_files_get_unused_draft_itemid: { itemid: 1 },
      core_calendar_get_action_events_by_timesort: {
        events: [
          { name: "Informe final is due", modulename: "assign", eventtype: "due", timesort: tarea.duedate, course: { fullname: "Física" },
            url: `http://127.0.0.1:${srv.address().port}/mod/assign/view.php?id=700`, action: { name: "Agregar entrega", actionable: true } },
          { name: "Prueba 1 closes", modulename: "quiz", eventtype: "close", timesort: tarea.duedate + 3600, course: { fullname: "Física" },
            url: `http://127.0.0.1:${srv.address().port}/mod/quiz/view.php?id=701`, action: { name: "Intentar", actionable: true } },
        ],
      },
      gradereport_overview_get_course_grades: { grades: [{ courseid: 5, grade: `7,50 ${TOKEN}`, rawgrade: "7.5", rank: 3 }] },
    }[fn];
    if (fn === "mod_assign_save_submission") {
      recibido.guardado = Object.fromEntries(p);
      entregado = true;
      return json([]);
    }
    if (r === undefined) return json({ exception: "x", errorcode: "nofunc", message: `no simulada: ${fn}` });
    json(r);
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok({ srv, url: `http://127.0.0.1:${srv.address().port}`, recibido })));
}

async function arrancarRemoto(moodleUrl) {
  const clave = generarClave();
  const puerto = 41000 + Math.floor(Math.random() * 2000);
  const srv = spawn(process.execPath, ["src/index.js", "--http"], {
    env: {
      ...process.env, MOODLE_URL: moodleUrl, MOODLE_TOKEN: TOKEN, MOODLE_REMOTO_CLAVE: clave, PORT: String(puerto),
      MOODLE_REMOTO_URL_PUBLICA: `http://127.0.0.1:${puerto}`, MOODLE_ESCRITURA: "1", MOODLE_REMOTO_ESCRITURA: "1",
      MOODLE_HISTORIAL: `${process.env.TEMP ?? "/tmp"}/msb-remoto-historial.jsonl`,
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  await new Promise((ok, mal) => {
    let log = "";
    const t = setTimeout(() => mal(new Error(log)), 15_000);
    srv.stderr.on("data", (d) => {
      log += d;
      if (log.includes("lauscht auf")) {
        clearTimeout(t);
        ok();
      }
    });
  });
  const c = new Client({ name: "claude-movil", version: "0" });
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${puerto}/mcp/${clave}`)));
  return { srv, c, base: `http://127.0.0.1:${puerto}` };
}

const texto = (r) => r.content.map((x) => x.text).join("\n");
const enlace = (t, re) => t.match(re)?.[1];

test("Remote mit Dateien: über Link herunterladen und mit dem Moodle-Link abgeben", async () => {
  const moodle = await moodleFalso();
  const { srv, c, base } = await arrancarRemoto(moodle.url);
  try {
    // 1. Descargar materiales → ZIP y archivo suelto, enlaces de un solo uso sin token
    const d = texto(await c.callTool({ name: "descargar_materiales", arguments: { curso: "fisica" } }));
    const zipUrl = enlace(d, /\[Alles als ZIP herunterladen\]\(([^)]+)\)/);
    const pdfUrl = enlace(d, /\[apuntes\.pdf\]\(([^)]+)\)/);
    assert.ok(zipUrl && pdfUrl, d);
    assert.ok(!d.includes(TOKEN) && !zipUrl.includes("token"), "el token no aparece en los enlaces");
    const zip = await fetch(zipUrl);
    assert.equal(zip.status, 200);
    assert.match(zip.headers.get("content-disposition"), /attachment; filename="fis\.zip"/);
    const contenido = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    assert.equal(strFromU8(Object.values(contenido)[0]), PDF.toString());
    assert.equal((await fetch(zipUrl)).status, 404, "un solo uso");
    assert.equal(Buffer.from(await (await fetch(pdfUrl)).arrayBuffer()).toString(), PDF.toString());
    assert.ok(moodle.recibido.pluginfileConToken >= 2, "el servidor pidió los archivos a Moodle con el token");

    // 2. Entregar: el estudiante sube el archivo en la propia página de Moodle (modo entrega)
    const entregar = "/mod/assign/view.php?id=700&action=editsubmission";
    const v = texto(await c.callTool({ name: "ver_tarea", arguments: { tarea: "informe" } }));
    assert.ok(v.includes(`📤 In Moodle abgeben oder bearbeiten (lade dort deine Datei hoch): ${moodle.url}${entregar}`), v);
    const l = texto(await c.callTool({ name: "listar_tareas", arguments: {} }));
    assert.ok(l.includes("Modul 700"), l);
    assert.ok(!l.includes(TOKEN), "el enlace de entrega no lleva el token");

    // 3. Ya no existe la página de subida del servidor
    assert.ok(!(await c.listTools()).tools.some((t) => t.name === "preparar_subida"));
    assert.equal((await fetch(`${base}/subir/${"a".repeat(24)}`)).status, 404);

    // 4. Pedir archivos del dispositivo en remoto lleva al enlace de Moodle, sin subir nada
    const r = await c.callTool({ name: "preparar_entrega", arguments: { tarea: "informe", archivos: ["C:/informe.pdf"] } });
    assert.equal(r.isError, true);
    assert.ok(texto(r).includes(`${moodle.url}${entregar}`), texto(r));
    assert.equal(moodle.recibido.subidas.length, 0);
  } finally {
    await c.close().catch(() => {});
    srv.kill();
    moodle.srv.close();
  }
});

test("Kompatibilität: nicht unterstützte Werkzeuge werden ausgeblendet, und estado_conexion erklärt es", async () => {
  // Este Moodle no tiene el informe de calificaciones ni la mensajería habilitados para la app.
  const funciones = ["core_webservice_get_site_info", "core_enrol_get_users_courses", "core_course_get_contents", "mod_assign_get_assignments", "mod_assign_get_submission_status", "core_calendar_get_action_events_by_timesort", "mod_assign_save_submission"];
  const moodle = await moodleFalso({ funciones });
  const { srv, c } = await arrancarRemoto(moodle.url);
  try {
    // El ajuste se hace al conectar, sin bloquear: se espera a que llegue la lista definitiva.
    let nombres = [];
    for (let i = 0; i < 50; i++) {
      nombres = (await c.listTools()).tools.map((t) => t.name);
      if (!nombres.includes("calificaciones")) break;
      await new Promise((ok) => setTimeout(ok, 100));
    }
    assert.ok(!nombres.includes("calificaciones") && !nombres.includes("mensajes") && !nombres.includes("preparar_mensaje"), nombres.join(", "));
    assert.ok(nombres.includes("listar_tareas") && nombres.includes("preparar_entrega") && nombres.includes("estado_conexion"));
    const e = texto(await c.callTool({ name: "estado_conexion", arguments: {} }));
    assert.match(e, /## In diesem Moodle ausgeblendete Werkzeuge/);
    assert.match(e, /- calificaciones · es fehlt gradereport_user_get_grade_items/);
  } finally {
    await c.close().catch(() => {});
    srv.kill();
    moodle.srv.close();
  }
});

test("Widgets: Fristen und Noten liefern Widget, Daten dafür und den üblichen Text", async () => {
  const moodle = await moodleFalso();
  const { srv, c } = await arrancarRemoto(moodle.url);
  try {
    const { tools } = await c.listTools();
    const uri = (n) => tools.find((t) => t.name === n)?._meta?.ui?.resourceUri;
    assert.equal(uri("proximos_vencimientos"), "ui://moodle-student-bridge/vencimientos.html");
    assert.equal(uri("resumen_notas"), "ui://moodle-student-bridge/notas.html");
    assert.equal(uri("quien_soy"), undefined, "las demás herramientas siguen sin widget");
    assert.equal(uri("listar_cursos"), "ui://moodle-student-bridge/cursos.html");
    assert.equal(uri("asistencia"), "ui://moodle-student-bridge/asistencia.html");
    for (const [h, w] of [["resumen_semanal", "inicio"], ["trabajos_atrasados", "atrasados"], ["ver_curso", "curso"], ["anuncios", "anuncios"], ["ver_discusion", "discusion"], ["mis_grupos", "grupos"], ["archivos_privados", "archivos"]])
      assert.equal(uri(h), `ui://moodle-student-bridge/${w}.html`, h);
    for (const t of tools.filter((t) => t.name.startsWith("preparar_"))) assert.equal(uri(t.name), "ui://moodle-student-bridge/previa.html", t.name);

    const { resources } = await c.listResources();
    for (const u of [uri("proximos_vencimientos"), uri("resumen_notas")]) {
      assert.ok(resources.some((r) => r.uri === u), u);
      const html = (await c.readResource({ uri: u })).contents[0];
      assert.equal(html.mimeType, "text/html;profile=mcp-app");
      assert.match(html.text, /^<!doctype html>/);
      assert.ok(html.text.includes("const MCPAPPS"), "la librería del widget va incrustada");
    }

    const v = await c.callTool({ name: "proximos_vencimientos", arguments: { dias: 7 } });
    assert.ok(texto(v).includes("/mod/assign/view.php?id=700"), "el texto de respaldo no cambia");
    const [tarea, quiz] = v._meta[CLAVE_DATOS].eventos;
    assert.equal(tarea.nombre, "Informe final");
    assert.equal(tarea.tipo, "Aufgabe");
    assert.equal(tarea.entregar, `${moodle.url}/mod/assign/view.php?id=700&action=editsubmission`);
    assert.equal(quiz.tipo, "Test");
    assert.equal(quiz.entregar, null, "los cuestionarios no tienen botón de entrega");

    const n = await c.callTool({ name: "resumen_notas", arguments: {} });
    assert.ok(texto(n).includes("Física"));
    const [materia] = n._meta[CLAVE_DATOS].materias;
    assert.equal(materia.num, 7.5);
    assert.equal(materia.url, `${moodle.url}/grade/report/user/index.php?id=5`);
    assert.ok(!JSON.stringify(n).includes(TOKEN), "el token tampoco sale en los datos del widget");
  } finally {
    await c.close().catch(() => {});
    srv.kill();
    moodle.srv.close();
  }
});
