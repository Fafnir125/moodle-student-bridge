import { test } from "node:test";
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";
import { Moodle, textoOffice } from "../src/moodle.js";
import { crearBuscador, nombreSeguro, parsearPregunta } from "../src/estudio.js";
import { motivoFuncionNoPermitida } from "../src/seguridad.js";

test("parsearPregunta: Multiple Choice mit der markierten Antwort", () => {
  const html =
    '<div class="que"><div class="info"><input type="checkbox" name="flag" value="1" /></div><div class="content">' +
    '<div class="formulation"><div class="qtext"><p>¿Cuánto es 2+2?</p></div>' +
    '<fieldset class="ablock"><legend>Respuesta</legend><div class="answer">' +
    '<div class="r0"><input type="radio" name="a" value="0" /><span class="answernumber">a. </span><div>3</div></div>' +
    '<div class="r1"><input type="radio" name="a" value="1" checked="checked" /><span class="answernumber">b. </span><div>4</div></div>' +
    '</div></fieldset></div>' +
    '<div class="outcome"><h4 class="accesshide">Retroalimentación</h4><div class="rightanswer">La respuesta correcta es: 4</div></div>' +
    "</div></div><script>x()</script>";
  const r = parsearPregunta(html);
  assert.equal(r.enunciado, "¿Cuánto es 2+2?");
  assert.match(r.respuesta, /\[ \] a\. 3/);
  assert.match(r.respuesta, /\[x\] b\. 4/);
  assert.doesNotMatch(r.respuesta, /fieldset|Respuesta/);
  assert.match(r.retro, /La respuesta correcta es: 4/);
});

test("parsearPregunta: geschriebene Antworten und Auswahllisten", () => {
  const html =
    '<div class="qtext">Capital de Ecuador</div><div class="ablock"><input type="text" name="x" value="Quito" />' +
    '<select><option value="1">Lima</option><option value="2" selected="selected">Quito</option></select></div>';
  const r = parsearPregunta(html);
  assert.equal(r.enunciado, "Capital de Ecuador");
  assert.match(r.respuesta, /«Quito»/);
  assert.doesNotMatch(r.respuesta, /Lima/);
  assert.equal(r.retro, "");
});

test("crearBuscador: zuerst die ganze Wortfolge, ohne Akzente und Füllwörter", () => {
  const b = crearBuscador("Ley de Ohm");
  assert.equal(b.coincide("Tema 5: LEY DE OHM y resistencias"), 2);
  assert.equal(b.coincide("La ley que formuló Ohm"), 1);
  assert.equal(b.coincide("Leyes de Newton"), 0);
  assert.deepEqual(b.terminos, ["ley", "ohm"]);
  assert.match(b.fragmento("x ".repeat(200) + "Ley de Ohm: V = I·R"), /Ley de Ohm: V = I·R/);
  assert.equal(crearBuscador("Física").coincide("fisica general"), 2);
});

test("nombreSeguro verhindert gefährliche Pfade und reservierte Namen", () => {
  const n = nombreSeguro("../../etc/passwd");
  assert.ok(!/[\\/]/.test(n) && !n.startsWith("."), n);
  assert.ok(!nombreSeguro("..").startsWith("."));
  assert.equal(nombreSeguro("con"), "_con");
  assert.equal(nombreSeguro("tarea final. "), "tarea final");
  assert.equal(nombreSeguro('a<b>:"c"|?*'), "a_b___c____");
  assert.ok(!/[\\/]/.test(nombreSeguro("C:\\Windows\\System32")));
});

test("textoOffice liest Excel: Blätter, gemeinsamer Text, Zahlen und leere Zellen", () => {
  const zip = zipSync({
    "xl/workbook.xml": strToU8('<workbook><sheets><sheet name="Notas" sheetId="1"/></sheets></workbook>'),
    "xl/sharedStrings.xml": strToU8("<sst><si><t>Nombre</t></si><si><t>Nota</t></si><si><r><t>Ana </t></r><r><t>P&amp;Q</t></r></si></sst>"),
    "xl/worksheets/sheet1.xml": strToU8(
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
        '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>9.5</v></c></row></sheetData></worksheet>',
    ),
  });
  const r = textoOffice(zip, "notas.xlsx");
  assert.equal(r.tipo, "xlsx");
  assert.equal(r.texto, "## Blatt: Notas\n\n| Nombre | Nota |  |\n| --- | --- | --- |\n| Ana P&Q |  | 9.5 |");
});

test("das Token geht nie an eine andere Domain oder außerhalb von pluginfile", () => {
  const m = new Moodle({ url: "https://moodle.uni.edu", token: "secreto123456" });
  assert.throws(() => m.urlArchivo("https://evil.example/pluginfile.php/1/a.pdf"), /nur Dateien des eigenen Moodle heruntergeladen/);
  assert.throws(() => m.urlArchivo("https://moodle.uni.edu/login/index.php"), /nur Dateien des eigenen Moodle/);
  assert.match(m.urlArchivo("https://moodle.uni.edu/pluginfile.php/1/a.pdf").href, /^https:\/\/moodle\.uni\.edu\/webservice\/pluginfile\.php/);
});

test("die Funktionen der Phase 2 lesen nur", () => {
  for (const f of ["mod_quiz_get_attempt_review", "mod_quiz_get_combined_review_options", "core_course_get_updates_since"])
    assert.equal(motivoFuncionNoPermitida(f), null, f);
  for (const f of ["mod_quiz_start_attempt", "mod_quiz_process_attempt", "mod_quiz_save_attempt"])
    assert.ok(motivoFuncionNoPermitida(f, { escritura: true }), `${f} debe seguir bloqueada (es de la fase 6)`);
});
