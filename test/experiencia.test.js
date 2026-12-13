import { test } from "node:test";
import assert from "node:assert/strict";
import { Sitios, leerSitios } from "../src/sitios.js";
import { Anonimizador, aliasDe, variantesNombre } from "../src/privacidad.js";
import { PROMPTS } from "../src/prompts.js";

// ---------------- varios Moodle

test("leerSitios: Hauptseite und weitere mit Namen", () => {
  const s = leerSitios({
    MOODLE_URL: "https://uni.edu",
    MOODLE_TOKEN: "a".repeat(32),
    MOODLE_URL_INST: "https://inst.edu",
    MOODLE_TOKEN_INST: "b".repeat(32),
    MOODLE_NOMBRE_INST: "instituto",
    MOODLE_URL_2: "https://otro.edu",
    MOODLE_TOKEN_2: "c".repeat(32),
  });
  assert.deepEqual(s.map((x) => [x.nombre, x.url]), [["principal", "https://uni.edu"], ["2", "https://otro.edu"], ["instituto", "https://inst.edu"]]);
  assert.throws(() => leerSitios({ MOODLE_URL: "x", MOODLE_TOKEN: "y", MOODLE_NOMBRE: "uni", MOODLE_URL_B: "z", MOODLE_TOKEN_B: "w", MOODLE_NOMBRE_B: "Uni" }), /zwei Moodle-Seiten/);
});

test("Sitios: ein Seitenwechsel erzeugt einen neuen Client und benachrichtigt die Abonnenten", () => {
  const s = new Sitios([{ nombre: "uni", url: "https://uni.edu", token: "t1" }, { nombre: "instituto", url: "https://inst.edu", token: "t2" }]);
  let avisos = 0;
  s.alCambiar.push(() => avisos++);
  assert.equal(s.actual().url, "https://uni.edu");
  s.usar("inst");
  assert.equal(s.actual().url, "https://inst.edu");
  s.usar("instituto"); // mismo sitio: no avisa otra vez
  assert.equal(avisos, 1);
  assert.deepEqual(s.tokens(), ["t1", "t2"]);
  assert.throws(() => s.usar("colegio"), /Es gibt keine Seite/);
});

test("Sitios gibt den Schreibmodus an jeden Client weiter", () => {
  const s = new Sitios([{ nombre: "uni", url: "https://uni.edu", token: "t" }], { escritura: true });
  assert.equal(s.actual().escritura, true);
});

// ---------------- modo anónimo

const ana = { id: 11, fullname: "PÉREZ GÓMEZ ANA LUCÍA", firstname: "ANA LUCÍA", lastname: "PÉREZ GÓMEZ", email: "aperez@uni.edu" };
const luis = { id: 12, fullname: "MORA LUIS", firstname: "LUIS", lastname: "MORA" };

test("aliasDe ist stabil, pro Person verschieden und hängt vom Startwert ab", () => {
  assert.equal(aliasDe(11, "s"), aliasDe(11, "s"));
  assert.notEqual(aliasDe(11, "s"), aliasDe(12, "s"));
  assert.notEqual(aliasDe(11, "s"), aliasDe(11, "otra"));
  assert.match(aliasDe(11, "s"), /^Studi-[A-Z2-9]{4}$/);
});

test("variantesNombre: vollständig, beide Reihenfolgen, Vor- und Nachname und E-Mail; nie ein einzelnes Wort", () => {
  const v = variantesNombre(ana);
  for (const x of ["PÉREZ GÓMEZ ANA LUCÍA", "ANA LUCÍA PÉREZ GÓMEZ", "ANA PÉREZ", "PÉREZ ANA", "aperez@uni.edu"]) assert.ok(v.includes(x), x);
  assert.ok(v.every((x) => x.includes(" ") || x.includes("@")));
});

test("Anonimizador ersetzt Namen von Mitstudierenden in jedem Text, ohne einzelne Wörter anzufassen", () => {
  const a = new Anonimizador({ activo: true, semilla: "s" });
  a.cargar([ana, luis]);
  const A = aliasDe(11, "s");
  const L = aliasDe(12, "s");
  const t = a.aplicar("- PÉREZ GÓMEZ ANA LUCÍA · Estudiante\nGracias Ana Pérez! Escríbele a aperez@uni.edu. Luis Mora respondió. Ana dijo hola. Moral alta.");
  assert.ok(t.includes(A) && t.includes(L));
  assert.doesNotMatch(t, /PÉREZ|Pérez|aperez|Luis Mora/);
  assert.match(t, /Ana dijo hola/, "un nombre suelto no se toca (evita falsos positivos)");
  assert.match(t, /Moral alta/, "no reemplaza dentro de otras palabras");
  assert.deepEqual(a.resolver(`mándale a ${A.toLowerCase()}`), { id: 11, fullname: ana.fullname });
});

test("ausgeschalteter Anonimizador ändert nichts", () => {
  const a = new Anonimizador({ activo: false });
  a.cargar([ana]);
  assert.equal(a.aplicar("PÉREZ GÓMEZ ANA LUCÍA"), "PÉREZ GÓMEZ ANA LUCÍA");
  assert.equal(a.resolver("Studi-ABCD"), null);
});

test("Anonimizador.preparar lässt Lehrende und das eigene Konto aus", async () => {
  const m = {
    sitio: async () => ({ userid: 1 }),
    cursos: async () => [{ id: 5 }],
    participantes: async () => [
      { id: 1, fullname: "YO MISMO", roles: [{ shortname: "student" }] },
      { id: 2, fullname: "PROFE TITULAR", roles: [{ shortname: "editingteacher" }] },
      { ...luis, roles: [{ shortname: "student" }] },
    ],
  };
  const a = new Anonimizador({ activo: true, semilla: "s" });
  await a.preparar(m);
  assert.equal(a.aplicar("YO MISMO, PROFE TITULAR y MORA LUIS"), `YO MISMO, PROFE TITULAR y ${aliasDe(12, "s")}`);
});

// ---------------- prompts

test("Prompts: alle erzeugen Anweisungen mit echten Werkzeugen, und die zum Lernen verlangen Ehrlichkeit", () => {
  const herramientas = ["fristen_suchen", "schwerpunkte_suchen", "resumen_semanal", "calendario", "asistencia", "resumen_notas", "novedades", "cuestionarios", "revisar_intento", "ver_tarea"];
  for (const [nombre, p] of Object.entries(PROMPTS)) {
    const t = p.texto({ curso: "Física", tarea: "Guía 6", tema: "Ohm", horas: "24" });
    assert.ok(t.length > 100, nombre);
    assert.ok(herramientas.some((h) => t.includes(h)), `${nombre} usa herramientas`);
  }
  assert.match(PROMPTS["preparar-examen"].texto({ curso: "x" }), /schreibe die Arbeit nicht für mich/);
  assert.match(PROMPTS["revisar-tarea"].texto({ tarea: "x" }), /Gib nichts ab/);
  assert.match(PROMPTS["ponme-al-dia"].texto({ horas: "24" }), /letzten 24 Stunden/);
});
