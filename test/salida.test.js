// Die KI bekommt den kurzen Text, das Widget seine Daten. Alles mit erfundenen Kursen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import vm from "node:vm";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CLAVE_DATOS, conDatos, modoDatos } from "../src/salida.js";
import { htmlWidget } from "../src/widgets.js";

const TOKEN = "f".repeat(32);
const LANG = "Das ist ein erfundener Absatz über Beispiele und Übungen. ".repeat(40);

function moodleErfunden() {
  const ahora = Math.floor(Date.now() / 1000);
  const srv = createServer(async (req, res) => {
    let cuerpo = "";
    for await (const t of req) cuerpo += t;
    const fn = new URLSearchParams(cuerpo).get("wsfunction");
    const base = `http://127.0.0.1:${srv.address().port}`;
    const r = {
      core_webservice_get_site_info: { userid: 9, fullname: "Testkonto", sitename: "Erfundenes Moodle", release: "4.5", functions: [] },
      core_enrol_get_users_courses: Array.from({ length: 12 }, (_, i) => ({ id: i + 1, fullname: `Beispielkurs ${i + 1}`, shortname: `BK${i + 1}`, progress: 40, lastaccess: ahora })),
      core_course_get_contents: Array.from({ length: 10 }, (_, s) => ({
        name: `Woche ${s + 1}`,
        summary: `<p>${LANG}</p>`,
        modules: Array.from({ length: 5 }, (_, i) => ({
          id: s * 10 + i, name: `Material ${s + 1}.${i + 1}`, modname: "resource", url: `${base}/mod/resource/view.php?id=${s * 10 + i}`,
          description: `<p>${LANG}</p>`, completiondata: { state: i % 2 },
          contents: [{ type: "file", filename: `folien-${i}.pdf`, filepath: "/", filesize: 1000, fileurl: `${base}/webservice/pluginfile.php/${i}/folien-${i}.pdf` }],
        })),
      })),
      mod_forum_get_forums_by_courses: [{ id: 3, course: 1, name: "Ankündigungen", type: "news" }],
      mod_forum_get_forum_discussions: {
        discussions: Array.from({ length: 8 }, (_, i) => ({ discussion: 100 + i, name: `Hinweis ${i + 1}`, message: `<p>${LANG} ${TOKEN}</p>`, userfullname: "Lehrperson Beispiel", created: ahora - i * 3600, timemodified: ahora - i * 3600, numreplies: 0 })),
      },
      core_message_get_conversations: { conversations: [{ id: 4, name: "", members: [{ id: 8, fullname: "Person Beispiel" }], messages: [{ text: "Bis morgen", useridfrom: 9, timecreated: ahora }] }] },
    }[fn];
    res.setHeader("content-type", "application/json").end(JSON.stringify(r ?? { exception: "x", errorcode: "nofunc", message: `nicht simuliert: ${fn}` }));
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok({ srv, url: `http://127.0.0.1:${srv.address().port}` })));
}

async function conCliente(nombre, fn, env = {}) {
  const { srv, url } = await moodleErfunden();
  const c = new Client({ name: nombre, version: "0" });
  await c.connect(new StdioClientTransport({
    command: process.execPath, args: [`${process.env.MSB_RAIZ ?? "."}/src/index.js`], stderr: "ignore",
    env: { PATH: process.env.PATH, HOME: process.env.HOME, MOODLE_URL: url, MOODLE_TOKEN: TOKEN, MOODLE_WIDGETS: "", ...env },
  }));
  try {
    return await fn((name, args = {}) => c.callTool({ name, arguments: args }));
  } finally {
    await c.close().catch(() => {});
    srv.closeAllConnections();
    srv.close();
  }
}

/** Was Claude Code der KI gibt: structuredContent, sonst den Text. */
const fuerClaudeCode = (r) => (r.structuredContent !== undefined ? JSON.stringify(r.structuredContent) : r.content.map((x) => x.text).join("\n"));
const LLAMADAS = [["ver_curso", { curso: "1" }], ["anuncios", {}], ["listar_cursos", {}]];

test("modoDatos: _meta als Standard, structuredContent für ChatGPT und Cursor, MOODLE_WIDGETS geht vor", () => {
  for (const c of ["claude-code", "claude-ai", "Visual Studio Code", "unbekannt", undefined]) assert.equal(modoDatos(c, ""), "meta", c);
  for (const c of ["openai-mcp", "ChatGPT", "cursor-vscode"]) assert.equal(modoDatos(c, ""), "structured", c);
  assert.equal(modoDatos("openai-mcp", "meta"), "meta");
  assert.equal(modoDatos("claude-code", "structured"), "structured");
  assert.equal(modoDatos("claude-code", "0"), "0");
  assert.equal(modoDatos("claude-code", "quatsch"), "meta");
});

test("conDatos ändert das Ergebnis nicht, wenn es keine Daten gibt oder sie abgeschaltet sind", () => {
  const r = { content: [{ type: "text", text: "a" }] };
  assert.deepEqual(conDatos(r, undefined, "meta"), r);
  assert.deepEqual(conDatos(r, { a: 1 }, "0"), r);
  assert.deepEqual(conDatos({ ...r, _meta: { x: 1 } }, { a: 1 }, "meta")._meta, { x: 1, [CLAVE_DATOS]: { a: 1 } });
});

test("Claude Code: Die KI bekommt den kurzen Text, das Widget alle Daten, nirgends steht das Token", async () => {
  await conCliente("claude-code", async (llamar) => {
    for (const [n, a] of LLAMADAS) {
      const r = await llamar(n, a);
      assert.ok(!r.isError, `${n}: ${r.content[0].text}`);
      assert.equal(r.structuredContent, undefined, n);
      const daten = JSON.stringify(r._meta[CLAVE_DATOS]);
      assert.ok(!JSON.stringify(r).includes(TOKEN), n);
      if (process.env.MSB_MESSEN) console.log(n, "Text", fuerClaudeCode(r).length, "Daten", daten.length);
      assert.ok(fuerClaudeCode(r).length < daten.length * 0.7, `${n}: ${fuerClaudeCode(r).length} von ${daten.length}`);
    }
  });
});

test("Text: Erledigtes, gekürzte Ankündigungen und eigene Nachrichten sind erkennbar", async () => {
  await conCliente("claude-code", async (llamar) => {
    const curso = (await llamar("ver_curso", { curso: "1" })).content[0].text;
    assert.match(curso, /\[resource · ID 0\] ○ Material 1\.1/);
    assert.match(curso, /\[resource · ID 1\] ✓ Material 1\.2/);
    const an = await llamar("anuncios");
    assert.match(an.content[0].text, /…\n/);
    assert.match(an.content[0].text, /ganz mit ver_discusion/);
    const [d] = an._meta[CLAVE_DATOS].discusiones;
    assert.ok(d.texto.length > 2000, "das Widget hat den langen Text");
    assert.ok(!("extracto" in d), "nichts doppelt");
    assert.match((await llamar("mensajes")).content[0].text, /: Du: Bis morgen/);
  });
});

test("ChatGPT bekommt structuredContent, MOODLE_WIDGETS=0 schaltet die Daten ab", async () => {
  await conCliente("openai-mcp", async (llamar) => {
    const r = await llamar("listar_cursos");
    assert.equal(r.structuredContent.cursos.length, 12);
    assert.equal(r._meta, undefined);
  });
  await conCliente("claude-ai", async (llamar) => {
    const r = await llamar("listar_cursos");
    assert.equal(r.structuredContent, undefined);
    assert.equal(r._meta, undefined);
    assert.match(r.content[0].text, /Beispielkurs 12/);
  }, { MOODLE_WIDGETS: "0" });
});

test("Widget zeichnet mit Daten aus _meta, structuredContent oder ChatGPT und zeigt sonst den Text", () => {
  // Nur der Code des Widgets: Die Bibliothek wird durch eine Attrappe ersetzt.
  const codigo = htmlWidget("cursos").match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  const propio = codigo.slice(codigo.indexOf("const { App, applyDocumentTheme"));
  const pintar = (resultado, openai) => {
    const nodos = {};
    const nodo = (id) => (nodos[id] ??= { innerHTML: "", addEventListener() {}, dataset: {} });
    let app;
    class App { constructor() { app = this; } connect() { return Promise.resolve(); } getHostContext() {} }
    vm.runInNewContext(propio, { MCPAPPS: { App, applyDocumentTheme() {}, applyHostFonts() {} }, document: { getElementById: nodo, documentElement: nodo("html") }, window: { openai } });
    app.ontoolresult(resultado);
    return nodos.raiz.innerHTML + (nodos.lista?.innerHTML ?? "");
  };
  const datos = { cursos: [{ id: 1, nombre: "Beispielkurs", corto: "BK", progreso: null, ultimoAcceso: null, url: "https://moodle.example/1" }] };
  const content = [{ type: "text", text: "nur Text" }];
  assert.match(pintar({ content, _meta: { [CLAVE_DATOS]: datos } }), /Meine Kurse[\s\S]*Beispielkurs/);
  assert.match(pintar({ content, structuredContent: datos }), /Beispielkurs/);
  assert.match(pintar({ content }, { toolResponseMetadata: { [CLAVE_DATOS]: datos } }), /Beispielkurs/);
  assert.match(pintar({ content }), /nur Text/);
});
