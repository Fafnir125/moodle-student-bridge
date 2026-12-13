// Geschwindigkeit: doppelte Abfragen teilen, nur nötige PDF-Seiten lesen, Aliase vorfiltern.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { enParalelo, limitador } from "../src/paralelo.js";
import { Moodle } from "../src/moodle.js";
import { Anonimizador, aliasDe } from "../src/privacidad.js";

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function conMoodle(responder, fn) {
  const llamadas = [];
  const srv = createServer(async (req, res) => {
    let cuerpo = "";
    for await (const t of req) cuerpo += t;
    const f = new URLSearchParams(cuerpo).get("wsfunction") ?? req.url;
    llamadas.push(f);
    await dormir(20);
    responder(f, res, llamadas);
  }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const m = new Moodle({ url: `http://127.0.0.1:${srv.address().port}`, token: "t" });
  try {
    await fn(m, llamadas);
  } finally {
    srv.closeAllConnections();
    srv.close();
  }
}
const json = (res, v) => res.setHeader("content-type", "application/json").end(JSON.stringify(v));

test("limitador: nie mehr als n gleichzeitig, auch nach Fehlern", async () => {
  const turno = limitador(3);
  let activos = 0;
  let maximo = 0;
  const r = await Promise.allSettled(
    Array.from({ length: 20 }, (_, i) =>
      turno(async () => {
        maximo = Math.max(maximo, ++activos);
        await dormir(2);
        activos--;
        if (i % 4 === 0) throw new Error("x");
        return i;
      }),
    ),
  );
  assert.equal(maximo, 3);
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 15);
  assert.deepEqual(await enParalelo([3, 1, 2], 2, async (x) => (await dormir(x), x * 2)), [6, 2, 4], "Reihenfolge bleibt");
});

test("gleichzeitige gleiche Abfragen gehen nur einmal an Moodle", async () => {
  await conMoodle((f, res) => json(res, f.includes("site_info") ? { userid: 1 } : [{ id: 5 }]), async (m, llamadas) => {
    const rs = await Promise.all([m.cursos(), m.cursos(), m.cursos(), m.sitio()]);
    assert.deepEqual(rs[0], [{ id: 5 }]);
    assert.equal(llamadas.length, 2);
    m.limpiarCache();
    await m.cursos();
    assert.equal(llamadas.length, 3, "nach dem Leeren wird neu gefragt");
  });
});

test("ein während des Schreibens veraltetes Ergebnis landet nicht im Zwischenspeicher", async () => {
  let n = 0;
  await conMoodle((f, res) => json(res, { n: ++n }), async (m) => {
    const vieja = m.llamarCache("core_course_get_contents", { courseid: 1 });
    m.limpiarCache();
    await vieja;
    await m.llamarCache("core_course_get_contents", { courseid: 1 });
    assert.equal(n, 2);
  });
});

test("nach einem Fehler wird es beim nächsten Mal neu versucht", async () => {
  await conMoodle((f, res, ll) => (ll.length === 1 ? ((res.statusCode = 500), res.end()) : json(res, { userid: 9 })), async (m) => {
    await assert.rejects(m.sitio(), /HTTP 500/);
    assert.equal((await m.sitio()).userid, 9);
  });
});

test("zuletzt gelesene Dateien werden nicht erneut heruntergeladen", async () => {
  await conMoodle((f, res) => res.setHeader("content-type", "application/pdf").end("abc"), async (m, llamadas) => {
    const url = `${m.url}/pluginfile.php/1/a.pdf`;
    assert.equal((await m.bajarReciente(url)).datos.toString(), "abc");
    assert.equal((await m.bajarReciente(url)).tipo, "application/pdf");
    assert.equal(llamadas.length, 1);
    await m.bajar(url);
    assert.equal(llamadas.length, 2, "bajar() fragt immer neu");
  });
});

test("Aliase: Groß-/Kleinschreibung, Sonderzeichen und Wortgrenzen", () => {
  const gente = [
    ["Juan", "Pérez García"], ["José", "Müller"], ["Pérez", "García López"], ["Groß", "Weiß"], ["İpek", "Yılmaz"], ["Nikos", "Παπαδόπουλος"], ["Anne-Marie", "O'Neil"], ["'Abd", "al-Rahman"],
  ].map(([firstname, lastname], i) => ({ id: i + 1, firstname, lastname, fullname: `${firstname} ${lastname}`, email: `p${i}.x@uni.test` }));
  const a = new Anonimizador({ activo: true, semilla: "s" });
  a.cargar(gente);
  const A = (id) => aliasDe(id, "s");
  for (const [t, esperado] of [
    ["Juan Pérez García und JOSÉ MÜLLER", `${A(1)} und ${A(2)}`],
    ["GROẞ WEIẞ, groß weiß", `${A(4)}, ${A(4)}`],
    ["İpek Yılmaz", A(5)],
    ["nikos ΠΑΠΑΔΌΠΟΥΛΟΣ", A(6)],
    ["(anne-marie o'neil) schrieb P6.X@UNI.TEST", `(${A(7)}) schrieb ${A(7)}`],
    ["xJuan Pérez", "xJuan Pérez"],
    ["hier steht niemand", "hier steht niemand"],
    ["'Abd al-Rahman!", `'${A(8)}!`],
    ["_Juan Pérez_", `_${A(1)}_`],
  ])
    assert.equal(a.aplicar(t), esperado, t);
});

test("Aliase: lange Texte mit vielen Teilnehmenden bleiben schnell", () => {
  const a = new Anonimizador({ activo: true, semilla: "s" });
  a.cargar(Array.from({ length: 2000 }, (_, i) => ({ id: i + 1, firstname: `Mira${i % 50}x`, lastname: `Test${i}mann`, fullname: `Mira${i % 50}x Test${i}mann` })));
  const t = "Das ist ein langer Text über Mira7x und Test7mann, Mira7x Test7mann. ".repeat(2000);
  const t0 = Date.now();
  assert.ok(!a.aplicar(t).includes("Mira7x Test7mann"));
  assert.ok(Date.now() - t0 < 3000);
});
