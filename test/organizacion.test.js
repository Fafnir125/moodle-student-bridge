import { test } from "node:test";
import assert from "node:assert/strict";
import { categoriaEvento, generarIcs, nombreMateria } from "../src/organizacion.js";
import { enParalelo } from "../src/paralelo.js";
import { motivoFuncionNoPermitida } from "../src/seguridad.js";

test("nombreMateria entfernt Präfixe und Gruppenbuchstaben", () => {
  assert.equal(nombreMateria({ fullname: "(SOF) FISICA - A" }), "FISICA");
  assert.equal(nombreMateria({ fullname: "Cálculo I" }), "Cálculo I");
  assert.equal(nombreMateria({ fullname: "", shortname: "fis101" }), "fis101");
});

test("categoriaEvento unterscheidet Abgaben, Prüfungen und Unterricht", () => {
  assert.equal(categoriaEvento({ eventtype: "due", modulename: "assign" }), "entregas");
  assert.equal(categoriaEvento({ eventtype: "close", modulename: "quiz" }), "examenes");
  assert.equal(categoriaEvento({ eventtype: "attendance", modulename: "attendance" }), "clases");
  assert.equal(categoriaEvento({ eventtype: "site" }), "otros");
});

test("generarIcs: RFC 5545 mit Escapes, UTC, Erinnerungen und umbrochenen Zeilen", () => {
  const ics = generarIcs(
    [
      { id: 1, name: "Guía 6, parte A; final", eventtype: "due", modulename: "assign", courseid: 7, timestart: Date.UTC(2026, 10, 22, 4, 59) / 1000, timeduration: 0, description: "<p>Línea 1</p><p>" + "á".repeat(80) + "</p>" },
      { id: 2, name: "Clase", eventtype: "attendance", modulename: "attendance", courseid: 7, timestart: Date.UTC(2026, 10, 23, 12) / 1000, timeduration: 7200 },
    ],
    { host: "moodle.test", cursos: new Map([[7, { fullname: "(SOF) FISICA - A" }]]), ahora: Date.UTC(2026, 10, 20) / 1000 },
  );
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
  assert.match(ics, /UID:moodle-1@moodle\.test/);
  assert.match(ics, /DTSTART:20261122T045900Z/);
  assert.match(ics, /DTEND:20261122T051400Z/, "las entregas duran 15 min para que se vean en el calendario");
  assert.match(ics, /DTEND:20261123T140000Z/);
  assert.match(ics, /SUMMARY:\[FISICA\] Guía 6\\, parte A\\; final/);
  assert.equal((ics.match(/BEGIN:VALARM/g) ?? []).length, 2, "avisos solo para la entrega, no para la clase");
  for (const linea of ics.split("\r\n")) assert.ok(Buffer.byteLength(linea) <= 75, `línea de ${Buffer.byteLength(linea)} bytes`);
  assert.ok(!/�/.test(ics), "no parte caracteres UTF-8 al plegar");
});

test("enParalelo hält die Parallelitätsgrenze und die Reihenfolge ein", async () => {
  let activos = 0;
  let maximo = 0;
  const r = await enParalelo([5, 1, 4, 2, 3, 6, 7], 3, async (x) => {
    activos++;
    maximo = Math.max(maximo, activos);
    await new Promise((ok) => setTimeout(ok, x * 3));
    activos--;
    return x * 10;
  });
  assert.deepEqual(r, [50, 10, 40, 20, 30, 60, 70]);
  assert.ok(maximo <= 3);
});

test("die Funktionen der Phase 3 lesen nur", () => {
  for (const f of ["core_calendar_get_calendar_events", "core_calendar_get_calendar_export_token", "gradereport_overview_get_course_grades", "core_message_get_conversation_messages"])
    assert.equal(motivoFuncionNoPermitida(f), null, f);
  assert.ok(motivoFuncionNoPermitida("core_message_mark_all_conversation_messages_as_read", { escritura: true }), "marcar como leído no está permitido");
});
