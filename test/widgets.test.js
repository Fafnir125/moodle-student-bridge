import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { UI, htmlWidget, metaUi, sanear, vistaPrevia } from "../src/widgets.js";

test("jedes Widget ist ein HTML mit einem gültigen Modul-Skript", () => {
  const dir = mkdtempSync(join(tmpdir(), "msb-widgets-"));
  for (const clave of Object.keys(UI)) {
    const html = htmlWidget(clave);
    const scripts = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)];
    assert.equal(scripts.length, 1, clave);
    assert.ok(!/export\s*\{[^}]*\};?\s*$/.test(scripts[0][1].trim()), "sin export suelto al final");
    const f = join(dir, `${clave}.mjs`);
    writeFileSync(f, scripts[0][1]);
    execFileSync(process.execPath, ["--check", f]); // lanza si hay error de sintaxis
  }
});

test("metaUi liefert den neuen und den alten Schlüssel", () => {
  assert.deepEqual(metaUi("notas"), { ui: { resourceUri: UI.notas }, "ui/resourceUri": UI.notas });
  assert.throws(() => metaUi("nada"));
});

test("sanear durchläuft Objekte und Listen und ändert nur Texte", () => {
  const r = sanear({ a: "x-TOKEN", b: [1, "TOKEN", { c: null, d: "TOKEN!" }], e: true }, (t) => t.replaceAll("TOKEN", "***"));
  assert.deepEqual(r, { a: "x-***", b: [1, "***", { c: null, d: "***!" }], e: true });
});

test("vistaPrevia trennt Felder, Hinweise und Sperren und zeigt nie den Code", () => {
  const listo = vistaPrevia(["# Mitteilung senden", "An: Ana", "Texto:\nHola,\n\nsegundo párrafo", "\n⚠ El destinatario recibirá una notificación.", "\n\nBestätigungscode: ABC123 (válido 10 min, un solo uso).", "Es wurde noch NICHTS geändert."].join("\n"));
  assert.equal(listo.titulo, "Mitteilung senden");
  assert.deepEqual(listo.filas, [["An", "Ana"], ["Texto", "Hola,\n\nsegundo párrafo"]]);
  assert.deepEqual(listo.notas, ["El destinatario recibirá una notificación."]);
  assert.equal(listo.listo, true);
  assert.ok(!JSON.stringify(listo).includes("ABC123"), "el código no llega al widget");
  const bloqueada = vistaPrevia(["# Preparar entrega: Informe", "Curso: Física", "\nSo wird es danach aussehen:", "- Archivos (1): a.pdf", "\n⚠ Avisos:", "- ⚠ Ya fue calificada.", "\n⛔ No se puede hacer:", "- La entrega quedaría vacía.", "\nEs wurde kein Bestätigungscode erzeugt."].join("\n"));
  assert.deepEqual(bloqueada.bloques.map((b) => [b.tipo, b.items]), [["lista", ["Archivos (1): a.pdf"]], ["aviso", ["Ya fue calificada."]], ["bloqueo", ["La entrega quedaría vacía."]]]);
  assert.equal(bloqueada.listo, false);
  assert.equal(vistaPrevia("⛔ No puedes responder en esta discusión.").bloques[0].tipo, "bloqueo");
});
