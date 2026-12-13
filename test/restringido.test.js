// Modo restringido contra un Moodle SIMULADO: nunca se abre un intento real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Moodle } from "../src/moodle.js";
import { Confirmaciones, ejecutar } from "../src/escritura.js";
import { AVISO, RIESGOS, camposRespuesta, parsearPreguntaViva, registrarRestringido, restringidoActivo, vistaCiega } from "../src/restringido.js";
import { motivoFuncionNoPermitida } from "../src/seguridad.js";

// HTML con la estructura real de Moodle 5 (opción múltiple con aria-labelledby).
const multichoice = (marcada = -1) =>
  '<div class="que multichoice"><div class="info"><input type="checkbox" name="q9:3_:flagged" value="1" /></div><div class="content"><div class="formulation">' +
  '<input type="hidden" name="q9:3_:sequencecheck" value="1" /><div class="qtext"><p>¿Qué conectivo es la implicación?</p></div>' +
  '<fieldset class="ablock"><legend>Respuesta</legend><div class="answer">' +
  ["p ∨ q", "p ∧ q", "p → q"]
    .map(
      (t, i) =>
        `<div class="r${i % 2}"><input type="radio" name="q9:3_answer" value="${i}" id="q9:3_answer${i}" aria-labelledby="q9:3_answer${i}_label"${i === marcada ? ' checked="checked"' : ""} /><div class="d-flex w-auto" id="q9:3_answer${i}_label" data-region="answer-label"><span class="answernumber">${"abc"[i]}. </span><div class="flex-fill ms-1">${t}</div></div> </div>`,
    )
    .join(" ") +
  "</div></fieldset></div></div></div>";

const multirespuesta =
  '<input type="hidden" name="q9:4_:sequencecheck" value="2" /><div class="qtext">Elige los números pares</div><div class="ablock">' +
  ["2", "3", "4"]
    .map(
      (t, i) =>
        `<input type="hidden" name="q9:4_choice${i}" value="0" /><input type="checkbox" name="q9:4_choice${i}" value="1" id="q9:4_choice${i}" aria-labelledby="q9:4_choice${i}_label" /><div id="q9:4_choice${i}_label" data-region="answer-label"><span class="answernumber">${"abc"[i]}. </span><div>${t}</div></div> </div>`,
    )
    .join("") +
  "</div>";

test("restringidoActivo: alle drei Schlüssel nötig und remote nie nur damit", () => {
  const ok = { MOODLE_MODO_RESTRINGIDO: "1", MOODLE_ESCRITURA: "1", MOODLE_ACEPTO_RESPONSABILIDAD: "si" };
  assert.equal(restringidoActivo(ok), true);
  assert.equal(restringidoActivo({ ...ok, MOODLE_ACEPTO_RESPONSABILIDAD: "SI" }), true);
  assert.equal(restringidoActivo({ ...ok, MOODLE_ACEPTO_RESPONSABILIDAD: "" }), false);
  assert.equal(restringidoActivo({ ...ok, MOODLE_ESCRITURA: "0" }), false);
  assert.equal(restringidoActivo({ ...ok, MOODLE_MODO_RESTRINGIDO: "0" }), false);
  assert.equal(restringidoActivo(ok, { remoto: true }), false, "en remoto no basta con las tres llaves");
  assert.equal(restringidoActivo({ ...ok, MOODLE_REMOTO_RESTRINGIDO: "1" }, { remoto: true }), false, "también exige la escritura remota");
  assert.equal(restringidoActivo({ ...ok, MOODLE_REMOTO_RESTRINGIDO: "1", MOODLE_REMOTO_ESCRITURA: "1" }, { remoto: true }), true);
});

test("Sicherheit: Versuchsfunktionen nur im eingeschränkten Modus", () => {
  for (const f of ["mod_quiz_start_attempt", "mod_quiz_save_attempt", "mod_quiz_process_attempt", "mod_quiz_get_attempt_data"]) {
    assert.match(motivoFuncionNoPermitida(f, { escritura: true }), /eingeschränkten Modus/, f);
    assert.equal(motivoFuncionNoPermitida(f, { escritura: true, restringido: true }), null, f);
  }
});

test("parsearPreguntaViva: Antworten mit Buchstabe, Markierung, sequencecheck und ohne Flagge", () => {
  const p = parsearPreguntaViva(multichoice(1));
  assert.equal(p.enunciado, "¿Qué conectivo es la implicación?");
  assert.deepEqual(p.fijos, [{ name: "q9:3_:sequencecheck", value: "1" }]);
  assert.deepEqual(p.opciones.map((o) => [o.letra, o.texto, o.value, o.marcada]), [["a", "p ∨ q", "0", false], ["b", "p ∧ q", "1", true], ["c", "p → q", "2", false]]);
});

test("camposRespuesta: markiert genau das Genannte (Buchstabe oder Text) und lehnt Mehrdeutiges ab", () => {
  const p = parsearPreguntaViva(multichoice());
  assert.deepEqual(camposRespuesta(p, "c").campos, [{ name: "q9:3_:sequencecheck", value: "1" }, { name: "q9:3_answer", value: "2" }]);
  assert.equal(camposRespuesta(p, "C)").resumen, "c");
  assert.equal(camposRespuesta(p, "p ∧ q").campos.at(-1).value, "1");
  assert.throws(() => camposRespuesta(p, "p"), /Nicht eindeutig erkannt/);
  assert.throws(() => camposRespuesta(p, "q"), (e) => /\(a, b, c\)/.test(e.message) && !/p → q|p ∧ q|p ∨ q/.test(e.message), "sin coincidencias parciales ni opciones en el error");
  assert.throws(() => camposRespuesta(p, "   "), /leer/);
});

test("camposRespuesta: mehrere Antworten, Zuordnung und freier Text", () => {
  const m = parsearPreguntaViva(multirespuesta);
  const c = camposRespuesta(m, "a y c").campos;
  assert.deepEqual(c.filter((x) => /choice/.test(x.name)), [{ name: "q9:4_choice0", value: "1" }, { name: "q9:4_choice1", value: "0" }, { name: "q9:4_choice2", value: "1" }]);
  const sel = parsearPreguntaViva(
    '<input type="hidden" name="q9:5_:sequencecheck" value="1" /><div class="ablock"><select name="q9:5_sub0"><option value="0">Elegir…</option><option value="1">Agua</option><option value="2">Sal</option></select>' +
      '<select name="q9:5_sub1"><option value="0">Elegir…</option><option value="1">Agua</option><option value="2">Sal</option></select></div>',
  );
  assert.deepEqual(camposRespuesta(sel, "1=agua; 2=sal").campos.slice(1), [{ name: "q9:5_sub0", value: "1" }, { name: "q9:5_sub1", value: "2" }]);
  assert.throws(() => camposRespuesta(sel, "1=agua"), /jedes der 2/);
  const txt = parsearPreguntaViva('<input type="hidden" name="q9:6_:sequencecheck" value="1" /><div class="ablock"><input type="text" name="q9:6_answer" value="" /></div>');
  assert.deepEqual(camposRespuesta(txt, "Quito").campos.at(-1), { name: "q9:6_answer", value: "Quito" });
  assert.equal(camposRespuesta(txt, "Quito").resumen, "Text mit 5 Zeichen");
  assert.equal(camposRespuesta(sel, "1=agua; 2=sal").resumen, "Elemente: 1, 2 zugeordnet");
});

test("Blindmodus: die Ansicht enthält nie den Fragetext oder den Text der Antworten", () => {
  const v = vistaCiega({ slot: 3, number: 1, type: "multichoice", maxmark: 2 }, parsearPreguntaViva(multichoice(1)));
  assert.match(v, /Antworten: a, b, c \(eine\) · markiert: b/);
  assert.doesNotMatch(v, /implicación|p → q|p ∧ q|p ∨ q/);
  const sinLetras = parsearPreguntaViva('<input type="hidden" name="q1:1_:sequencecheck" value="1" /><div class="qtext">X</div><div class="ablock"><input type="radio" name="q1:1_answer" value="0" id="r0" /><label for="r0">Uno</label><input type="radio" name="q1:1_answer" value="1" id="r1" /><label for="r1">Dos</label></div>');
  assert.deepEqual(sinLetras.opciones.map((o) => o.letra), ["a", "b"], "letras por posición si Moodle no numera");
  const txt = parsearPreguntaViva('<div class="ablock"><textarea name="q1:2_answer">mi respuesta secreta</textarea></div>');
  assert.doesNotMatch(vistaCiega({ slot: 2, type: "essay" }, txt), /secreta/);
});

// ---------------- flujo completo contra Moodle simulado

function moodleQuiz() {
  const llamadas = [];
  let estado = "sin_iniciar";
  globalThis.fetch = async (_u, init) => {
    const p = new URLSearchParams(init.body);
    const fn = p.get("wsfunction");
    llamadas.push({ fn, p });
    const ok = (o) => Response.json(o);
    switch (fn) {
      case "core_webservice_get_site_info":
        return ok({ userid: 9 });
      case "core_enrol_get_users_courses":
        return ok([{ id: 5, fullname: "Lógica" }]);
      case "mod_quiz_get_quizzes_by_courses":
        return ok({ quizzes: [{ id: 30, coursemodule: 300, course: 5, name: "Prueba de práctica", timeopen: 0, timeclose: 0, timelimit: 600, attempts: 2, grade: 10 }] });
      case "mod_quiz_get_quiz_access_information":
        return ok({ canattempt: true, accessrules: ["Intentos permitidos: 2"], activerulenames: ["quizaccess_numattempts"], preventaccessreasons: [] });
      case "mod_quiz_get_user_quiz_attempts":
        return ok({ attempts: estado === "sin_iniciar" ? [] : [{ id: 900, state: estado === "enviado" ? "finished" : "inprogress", attempt: 1 }] });
      case "mod_quiz_start_attempt":
        estado = "en_curso";
        return ok({ attempt: { id: 900 }, warnings: [] });
      case "mod_quiz_get_attempt_summary":
        return ok({ questions: [{ slot: 3, page: 0, number: 1, state: "todo", status: "Sin responder aún" }] });
      case "mod_quiz_get_attempt_data":
        return ok({ attempt: { id: 900, quiz: 30 }, nextpage: -1, questions: [{ slot: 3, number: 1, type: "multichoice", maxmark: 2, html: multichoice() }] });
      case "mod_quiz_get_attempt_access_information":
        return ok({ endtime: Math.floor(Date.now() / 1000) + 300 });
      case "mod_quiz_save_attempt":
        return ok({ status: true, warnings: [] });
      case "mod_quiz_process_attempt":
        estado = "enviado";
        return ok({ state: "finished", warnings: [] });
      default:
        return ok({ exception: "x", errorcode: "nofunc", message: fn });
    }
  };
  return llamadas;
}

function herramientas(m) {
  const mapa = new Map();
  const confirmaciones = new Confirmaciones();
  const herramienta = (nombre, _d, _e, fn) => mapa.set(nombre, fn);
  const resolverCurso = async () => null;
  registrarRestringido({ herramienta, moodle: () => m, resolverCurso, confirmaciones });
  return { mapa, confirmaciones };
}

test("eingeschränkter Ablauf: ansehen → vorbereiten → Start bestätigen → Fragen ansehen → markieren → abgeben", async () => {
  const llamadas = moodleQuiz();
  const m = new Moodle({ url: "https://m.test", token: "t", escritura: true, restringido: true });
  const { mapa, confirmaciones } = herramientas(m);
  const nombres = () => llamadas.map((l) => l.fn);

  const ver = await mapa.get("restringido_ver_cuestionario")({ cuestionario: "practica" });
  assert.ok(ver.startsWith(AVISO), "toda salida empieza con el aviso");
  assert.match(ver, /Zeitbegrenzung: 10 min · Versuche: 0\/2/);

  const sinAceptar = await mapa.get("restringido_preparar_intento")({ cuestionario: "practica" });
  assert.doesNotMatch(sinAceptar, /Bestätigungscode/, "sin aceptar los riesgos no hay código");
  for (const r of RIESGOS) assert.ok(sinAceptar.includes(r), "muestra todos los riesgos completos");
  const prep = await mapa.get("restringido_preparar_intento")({ cuestionario: "practica", acepto_riesgos: true });
  assert.match(prep, /ein Versuch VERBRAUCHT/);
  assert.ok(!nombres().includes("mod_quiz_start_attempt"), "preparar no inicia nada");
  const codigo = prep.match(/Bestätigungscode: (\w{6})/)[1];
  const ini = await ejecutar(m, confirmaciones.tomar(codigo), {});
  assert.match(ini.texto, /Versuch gestartet \(ID 900\)/);

  const preg = await mapa.get("restringido_ver_preguntas")({ intento: 900 });
  assert.match(preg, /beantworte sie NICHT/);
  assert.match(preg, /Antworten: a, b, c/);
  assert.match(preg, /https:\/\/m\.test\/mod\/quiz\/attempt\.php\?attempt=900&page=0/);
  assert.doesNotMatch(preg, /implicación|p → q|p ∧ q|p ∨ q/, "el asistente no recibe la pregunta");

  const marc = await mapa.get("restringido_marcar")({ intento: 900, pregunta: 3, respuesta: "c" });
  assert.match(marc, /markiert „c“/);
  assert.doesNotMatch(marc, /p → q/);
  const guardado = llamadas.find((l) => l.fn === "mod_quiz_save_attempt").p;
  assert.equal(guardado.get("data[0][name]"), "q9:3_:sequencecheck");
  assert.equal(guardado.get("data[1][name]"), "q9:3_answer");
  assert.equal(guardado.get("data[1][value]"), "2");

  const env = await mapa.get("restringido_preparar_envio")({ intento: 900 });
  assert.match(env, /nicht beantwortet: 1/);
  assert.match(env, /ENDGÜLTIG/);
  assert.ok(!nombres().includes("mod_quiz_process_attempt"), "preparar envío no envía");
  const fin = await ejecutar(m, confirmaciones.tomar(env.match(/Bestätigungscode: (\w{6})/)[1]), {});
  assert.match(fin.texto, /abgegeben/);
  assert.equal(llamadas.find((l) => l.fn === "mod_quiz_process_attempt").p.get("finishattempt"), "1");
});

test("verweigert bei Safe Exam Browser und fehlendem Kennwort, ohne etwas zu starten", async () => {
  const llamadas = moodleQuiz();
  const fetchBase = globalThis.fetch;
  for (const [regla, re] of [["quizaccess_seb", /Safe Exam Browser/], ["quizaccess_password", /Kennwort/]]) {
    globalThis.fetch = async (u, init) => {
      const fn = new URLSearchParams(init.body).get("wsfunction");
      if (fn === "mod_quiz_get_quiz_access_information") return Response.json({ canattempt: true, accessrules: [], activerulenames: [regla], preventaccessreasons: [] });
      return fetchBase(u, init);
    };
    const m = new Moodle({ url: "https://m.test", token: "t", escritura: true, restringido: true });
    const { mapa } = herramientas(m);
    const r = await mapa.get("restringido_preparar_intento")({ cuestionario: "practica", acepto_riesgos: true });
    assert.match(r, re);
    assert.doesNotMatch(r, /Bestätigungscode/);
  }
  assert.ok(!llamadas.some((l) => l.fn === "mod_quiz_start_attempt"));
});

test("ohne eingeschränkten Modus startet der Client nie einen Versuch", async () => {
  const llamadas = moodleQuiz();
  const m = new Moodle({ url: "https://m.test", token: "t", escritura: true });
  await assert.rejects(ejecutar(m, { tipo: "quiz_iniciar", quizid: 30 }, {}), /eingeschränkten Modus/);
  assert.ok(!llamadas.some((l) => l.fn === "mod_quiz_start_attempt"));
});
