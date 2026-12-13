import { test } from "node:test";
import assert from "node:assert/strict";
import { Moodle } from "../src/moodle.js";
import { ejecutarAsistencia, evaluarAsistencia, parsearFormularioAsistencia, parsearVistaAsistencia } from "../src/asistencia.js";
import { clasesPorEmpezar } from "../src/recordar.js";
import { motivoFuncionNoPermitida } from "../src/seguridad.js";

// HTML con la misma estructura que devuelve mod_attendance a la app móvil.
const fila = (clave, valor) =>
  `<ion-row> <ion-col size="9" class="text-left ion-text-wrap"> {{ 'plugin.mod_attendance.${clave}' | translate }} </ion-col> <ion-col size="2" class="text-left"> ${valor} </ion-col> </ion-row>`;
const vistaHtml = ({ abierta = true, registradas = 10, pct = "100,0%", pts = "20 / 20", total = 15, maxpts = "30 / 30", maxpct = "100,0%" } = {}) =>
  `<div class="attendance_mobile_view_page"> <core-course-module-info description="&lt;p&gt;Registra tu asistencia&lt;/p&gt;" component="mod_attendance"></core-course-module-info>` +
  (abierta
    ? ` <ion-item> <ion-label> <h2>vie 20 nov 2026 9AM - 9:10AM</h2> <h3></h3> <ion-button core-site-plugins-new-content component="mod_attendance" method="mobile_user_form" [args]="{cmid: 10661, courseid: 185, sessid: 15546, timestamp: 1795156653}"> x </ion-button> </ion-label> </ion-item>`
    : "") +
  ` <ion-grid>${fila("sessionscompleted", registradas)}${fila("pointssessionscompleted", pts)}${fila("percentagesessionscompleted", pct)}${fila("sessionstotal", total)}${fila("maxpossiblepoints", maxpts)}${fila("maxpossiblepercentage", maxpct)}</ion-grid></div>`;

const formHtml =
  '<div class="attendance_mobile_user_form"> <core-course-module-description description="x"></core-course-module-description> <ion-radio-group [(ngModel)]="status" name="status">' +
  ' <ion-item class="ion-text-wrap"> <ion-label>Presente</ion-label> <ion-radio slot="end" value="2241"></ion-radio> </ion-item>' +
  ' <ion-item class="ion-text-wrap"> <ion-label>Falta Justificada</ion-label> <ion-radio slot="end" value="2244"></ion-radio> </ion-item> </ion-radio-group></div>';

test("parsearVistaAsistencia: offene Termine, Statistik und Beschreibung", () => {
  const v = parsearVistaAsistencia(vistaHtml());
  assert.deepEqual(v.sesiones, [{ cuando: "vie 20 nov 2026 9AM - 9:10AM", sessid: 15546 }]);
  assert.equal(v.stats.sessionscompleted, "10");
  assert.equal(v.stats.maxpossiblepoints, "30 / 30");
  assert.equal(v.descripcion, "Registra tu asistencia");
  assert.deepEqual(parsearVistaAsistencia(vistaHtml({ abierta: false })).sesiones, []);
});

test("parsearFormularioAsistencia: Status und Kennwort", () => {
  const f = parsearFormularioAsistencia(formHtml);
  assert.deepEqual(f.estados, [{ id: 2241, nombre: "Presente" }, { id: 2244, nombre: "Falta Justificada" }]);
  assert.equal(f.requiereClave, false);
  assert.equal(parsearFormularioAsistencia(formHtml.replace("</ion-radio-group>", '</ion-radio-group><ion-input name="studentpass"></ion-input>')).requiereClave, true);
});

test("evaluarAsistencia: erlaubte Fehlzeiten gegenüber 80 %", () => {
  const s = parsearVistaAsistencia(vistaHtml()).stats;
  assert.deepEqual(evaluarAsistencia(s, 80), { registradas: 10, total: 15, restantes: 5, actual: 100, maxPct: 100, faltasPermitidas: 3, estado: "ok" });
  // 81,8 %: 11 de 17, máximo 15/17 sesiones → solo 1 falta más
  const justo = evaluarAsistencia({ sessionscompleted: "11", pointssessionscompleted: "18 / 22", percentagesessionscompleted: "81,8%", sessionstotal: "17", maxpossiblepoints: "30 / 34", maxpossiblepercentage: "88,2%" }, 80);
  assert.equal(justo.faltasPermitidas, 1);
  assert.equal(justo.estado, "justo");
  const perdida = evaluarAsistencia({ sessionscompleted: "16", pointssessionscompleted: "22 / 32", percentagesessionscompleted: "68,8%", sessionstotal: "16", maxpossiblepoints: "22 / 32", maxpossiblepercentage: "68,8%" }, 80);
  assert.equal(perdida.estado, "perdida");
  assert.equal(evaluarAsistencia({ sessionscompleted: "0", sessionstotal: "0", percentagesessionscompleted: "0,0%", maxpossiblepercentage: "0,0%" }).estado, "vacia");
  assert.equal(evaluarAsistencia({ sessionscompleted: "8", pointssessionscompleted: "12 / 16", percentagesessionscompleted: "75,0%", sessionstotal: "10", maxpossiblepoints: "16 / 20", maxpossiblepercentage: "80,0%" }, 80).estado, "riesgo");
});

test("Sicherheit: tool_mobile_get_content nur für Anwesenheit, Erfassen verlangt den Schreibmodus", () => {
  const p = (component, method, args = {}) => ({ component, method, args: Object.entries(args).map(([name, value]) => ({ name, value })) });
  assert.equal(motivoFuncionNoPermitida("tool_mobile_get_content", { params: p("mod_attendance", "mobile_view_activity", { cmid: 1 }) }), null);
  assert.equal(motivoFuncionNoPermitida("tool_mobile_get_content", { params: p("mod_attendance", "mobile_user_form", { sessid: 1 }) }), null);
  assert.match(motivoFuncionNoPermitida("tool_mobile_get_content", { params: p("mod_attendance", "mobile_view_activity", { status: 2 }) }), /Schreibmodus/);
  assert.equal(motivoFuncionNoPermitida("tool_mobile_get_content", { escritura: true, params: p("mod_attendance", "mobile_view_activity", { status: 2 }) }), null);
  assert.ok(motivoFuncionNoPermitida("tool_mobile_get_content", { escritura: true, params: p("mod_attendance", "mobile_user_form", { status: 2 }) }));
  assert.ok(motivoFuncionNoPermitida("tool_mobile_get_content", { escritura: true, params: p("mod_quiz", "mobile_course_view") }));
  assert.ok(motivoFuncionNoPermitida("tool_mobile_get_content", { escritura: true, params: p("mod_attendance", "mobile_take") }));
});

function moodleAsistencia({ registrar = true, abierta = true } = {}) {
  const llamadas = [];
  let marcada = false;
  globalThis.fetch = async (_u, init) => {
    const p = new URLSearchParams(init.body);
    const fn = p.get("wsfunction");
    const args = Object.fromEntries([...p.entries()].filter(([k]) => /^args\[\d+\]\[name\]$/.test(k)).map(([k, v]) => [v, p.get(k.replace("[name]", "[value]"))]));
    llamadas.push({ fn, method: p.get("method"), args });
    if (fn === "core_webservice_get_site_info") return Response.json({ userid: 9 });
    if (args.status && registrar) marcada = true;
    const html = marcada ? vistaHtml({ abierta: false, registradas: 11 }) : vistaHtml({ abierta });
    return Response.json({ templates: [{ id: "main", html }] });
  };
  return llamadas;
}

const acc = { tipo: "asistencia", cmid: 10661, courseid: 185, sessid: 15546, statusid: 2241, estado: "Presente", nombre: "Lógica · Segundo Parcial" };

test("ejecutarAsistencia erfasst und prüft, dass der Zähler steigt", async () => {
  const llamadas = moodleAsistencia();
  const r = await ejecutarAsistencia(new Moodle({ url: "https://m.test", token: "t", escritura: true }), acc);
  assert.match(r.texto, /✔ Anwesenheit erfasst: Presente/);
  const marcado = llamadas.find((l) => l.args.status);
  assert.deepEqual(marcado.args, { cmid: "10661", courseid: "185", sessid: "15546", status: "2241" });
});

test("ejecutarAsistencia bricht ab, wenn der Termin schon geschlossen ist, ohne zu erfassen", async () => {
  const llamadas = moodleAsistencia({ abierta: false });
  await assert.rejects(ejecutarAsistencia(new Moodle({ url: "https://m.test", token: "t", escritura: true }), acc), /nicht mehr zum Erfassen offen/);
  assert.ok(!llamadas.some((l) => l.args.status));
});

test("ejecutarAsistencia meldet, wenn Moodle nichts erfasst hat", async () => {
  moodleAsistencia({ registrar: false });
  await assert.rejects(ejecutarAsistencia(new Moodle({ url: "https://m.test", token: "t", escritura: true }), acc), /nicht erfasst/);
});

test("ohne Schreibmodus sendet der Client nie eine Erfassung", async () => {
  const llamadas = moodleAsistencia();
  await assert.rejects(ejecutarAsistencia(new Moodle({ url: "https://m.test", token: "t" }), acc), /Schreibmodus/);
  assert.ok(!llamadas.some((l) => l.args.status));
});

test("clasesPorEmpezar: nur Termine mit Anwesenheit im Zeitfenster", () => {
  const ahora = 1000;
  const ev = [
    { eventtype: "attendance", timestart: 1000 + 30 * 60 },
    { eventtype: "attendance", timestart: 1000 + 90 * 60 },
    { eventtype: "due", modulename: "assign", timestart: 1000 + 10 * 60 },
    { eventtype: "attendance", timestart: 900 },
  ];
  assert.equal(clasesPorEmpezar(ev, { ahora, intervaloMin: 60 }).length, 1);
});

test("Mindestanwesenheit: standardmäßig 70 % und einstellbar mit MOODLE_ASISTENCIA_MINIMA", async () => {
  const { asistenciaMinima } = await import("../src/asistencia.js");
  const antes = process.env.MOODLE_ASISTENCIA_MINIMA;
  try {
    delete process.env.MOODLE_ASISTENCIA_MINIMA;
    assert.equal(asistenciaMinima(), 70);
    const s = { sessionscompleted: "8", pointssessionscompleted: "12 / 16", percentagesessionscompleted: "75,0%", sessionstotal: "10", maxpossiblepoints: "16 / 20", maxpossiblepercentage: "80,0%" };
    assert.notEqual(evaluarAsistencia(s).estado, "riesgo", "75 % ya cumple el 70 %");
    process.env.MOODLE_ASISTENCIA_MINIMA = "80";
    assert.equal(asistenciaMinima(), 80);
    assert.equal(evaluarAsistencia(s).estado, "riesgo");
    process.env.MOODLE_ASISTENCIA_MINIMA = "abc";
    assert.equal(asistenciaMinima(), 70);
  } finally {
    if (antes === undefined) delete process.env.MOODLE_ASISTENCIA_MINIMA;
    else process.env.MOODLE_ASISTENCIA_MINIMA = antes;
  }
});

test("Gesamtanwesenheit: Mittelwert der Teile, nur eine Anwesenheit und ohne Minimum", async () => {
  const { totalAsistencia, asistenciaMinima } = await import("../src/asistencia.js");
  const dos = [{ porcentaje: 95, maximo: 95 }, { porcentaje: 60, maximo: 80 }];
  assert.deepEqual(totalAsistencia(dos, 70), { porcentaje: 77.5, maximo: 87.5, partes: 2, estado: "pasa" });
  assert.equal(totalAsistencia([{ porcentaje: 60, maximo: 75 }], 70).estado, "riesgo");
  assert.equal(totalAsistencia([{ porcentaje: 60, maximo: 65 }], 70).estado, "perdida");
  assert.equal(totalAsistencia([{ porcentaje: 40, maximo: 40 }], 0).estado, "sinminimo");
  assert.equal(totalAsistencia([{ porcentaje: null }], 70), null);
  const antes = process.env.MOODLE_ASISTENCIA_MINIMA;
  process.env.MOODLE_ASISTENCIA_MINIMA = "0";
  assert.equal(asistenciaMinima(), 0, "0 = la institución no exige mínimo");
  if (antes === undefined) delete process.env.MOODLE_ASISTENCIA_MINIMA;
  else process.env.MOODLE_ASISTENCIA_MINIMA = antes;
});
