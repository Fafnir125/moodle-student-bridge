import { test } from "node:test";
import assert from "node:assert/strict";
import { Sitios, leerSitios } from "../src/sitios.js";
import { Anonimizador, aliasDe } from "../src/privacidad.js";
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

// Alle Namen sind erfunden.
const mira = { id: 21, firstname: "Mira Lotte", lastname: "Testmann Beispiel", fullname: "Mira Lotte Testmann Beispiel" };
const soloNombre = ({ id, fullname }) => ({ id, fullname }); // manche Moodle liefern nur den Anzeigenamen
const con = (usuarios, protegidos) => {
  const a = new Anonimizador({ activo: true, semilla: "s" });
  a.cargar(usuarios, protegidos);
  return (t) => a.aplicar(t);
};
const X = (id) => aliasDe(id, "s");

for (const [modo, u] of [["Vor- und Nachname getrennt", mira], ["nur Anzeigename", soloNombre(mira)]])
  test(`anonym: Teilformen eines Namens ohne Rest (${modo})`, () => {
    const f = con([u]);
    for (const t of [
      "Mira Lotte Testmann Beispiel", "Mira Testmann Beispiel", "Mira Testmann", "Lotte Testmann", "Mira Lotte Testmann", "Mira Beispiel",
      "Testmann Beispiel, Mira", "Testmann, Mira Lotte", "TESTMANN BEISPIEL Mira Lotte", "Mira-Lotte Testmann-Beispiel", "Mira L. Testmann",
      "Mira Testmann  Beispiel", "Mira\nLotte Testmann\nBeispiel", "Mira Test­mann", "mira testmann",
    ])
      assert.equal(f(`Gruppe 1: ${t}; Thema A`), `Gruppe 1: ${X(21)}; Thema A`, t);
    assert.equal(f("**Mira** Testmann, **Referat**"), `**${X(21)}**, **Referat**`);
    assert.equal(f("Mira kommt. Beispiel 3, Testmann-Skala."), "Mira kommt. Beispiel 3, Testmann-Skala.");
    assert.equal(f("Mira Testma… [mehr]"), `${X(21)}… [mehr]`);
  });

test("anonym: zusätzlicher Vor- oder Nachname, der in Moodle fehlt", () => {
  for (const u of [{ id: 22, firstname: "Mira", lastname: "Testmann", fullname: "Mira Testmann" }, { id: 22, fullname: "Mira Testmann" }]) {
    const f = con([u, { id: 23, firstname: "Jaro", lastname: "Probst", fullname: "Jaro Probst" }, { id: 24, firstname: "Nele", lastname: "Freitag", fullname: "Nele Freitag" }]);
    assert.equal(f("Mira Testmann-Beispiel, Anna-Mira Testmann, Mira Lotte Testmann"), `${X(22)}, ${X(22)}, ${X(22)}`);
    assert.equal(f("Mira Testmann Probst und Jaro Probst"), `${X(22)} und ${X(23)}`, "Nachname aus dem Kurs");
    assert.equal(f("Mira Testmann Jaro Probst"), `${X(22)} ${X(23)}`);
    assert.equal(f("Mira Testmann Freitag 10 Uhr"), `${X(22)} Freitag 10 Uhr`, "Wochentag bleibt");
    assert.equal(f("Mira Testmann Referat"), `${X(22)} Referat`);
    // Bekannte Grenze (PRIVACY.md): Dieser Nachname steht in keiner Teilnehmerliste.
    assert.equal(f("Mira Testmann Beispiel"), `${X(22)} Beispiel`);
  }
});

test("anonym: Umlaute, Akzente und zerlegte Zeichen", () => {
  const f = con([{ id: 25, firstname: "Jörg", lastname: "Müßler", fullname: "Jörg Müßler" }, { id: 26, firstname: "Zoé", lastname: "Aehrig", fullname: "Zoé Aehrig" }]);
  for (const t of ["Joerg Muessler", "Jorg Mussler", "Jörg Müßler".normalize("NFD"), "JÖRG MÜSSLER"]) assert.equal(f(t), X(25), t);
  assert.equal(f("Zoe Ährig"), X(26));
});

test("anonym: Partikel, Listen und Tabellen", () => {
  const f = con([mira, { id: 27, firstname: "Ida", lastname: "von der Probe", fullname: "Ida von der Probe" }, { id: 28, firstname: "Jaro", lastname: "Muster", fullname: "Jaro Muster" }]);
  assert.equal(f("Ida von der Probe, Ida Probe, von der Probe, Ida"), `${X(27)}, ${X(27)}, ${X(27)}`);
  assert.equal(f("Die Arbeit von der Gruppe. von Ida Probe"), `Die Arbeit von der Gruppe. von ${X(27)}`);
  assert.equal(f("| Testmann Beispiel | Mira |\n| Jaro | Muster |"), `| ${X(21)} | ${X(21)} |\n| ${X(28)} | ${X(28)} |`);
  assert.equal(f("Uwe Muster, Jaro Anders"), "Uwe Muster, Jaro Anders", "zwei andere Personen");
  assert.equal(f("Uwe Testmann\nMira Testmann\nJaro Muster"), `Uwe Testmann\n${X(21)}\n${X(28)}`);
  assert.equal(f("https://uni.test/mira-testmann.pdf"), "https://uni.test/mira-testmann.pdf", "Links bleiben benutzbar");
});

test("anonym: E-Mail-Adressen mit Vor- und Nachname", () => {
  const f = con([mira], [{ id: 2, firstname: "Olga", lastname: "Lehrprobe", fullname: "Olga Lehrprobe", email: "olga.lehrprobe@uni.test" }]);
  assert.equal(f("mira.testmann2@uni.test, olga.lehrprobe@uni.test, info@uni.test"), `${X(21)}, olga.lehrprobe@uni.test, info@uni.test`);
});

test("anonym: Lehrende mit ähnlichem Namen bleiben stehen", () => {
  const f = con([{ id: 31, firstname: "Timo Werner", lastname: "Muster", fullname: "Timo Werner Muster" }], [{ id: 2, firstname: "Timo", lastname: "Muster", fullname: "Timo Muster" }]);
  assert.equal(f("Dozent: Timo Muster, Referat: Timo Werner Muster"), `Dozent: Timo Muster, Referat: ${X(31)}`);
});

test("anonym: nur Anzeigename mit zwei Vornamen trifft keine andere Person halb", () => {
  const f = con([{ id: 32, fullname: "Johann Sebastian Muster" }]);
  assert.equal(f("Johann Sebastian Bach"), "Johann Sebastian Bach");
});

test("anonym: Anzeigename mit Zusätzen", () => {
  const f = con([{ id: 33, firstname: "Mira", lastname: "Testmann", fullname: "Mira (Mimi) Testmann" }, { id: 34, fullname: "Muster, Jaro (12345)" }]);
  assert.equal(f("- Mira (Mimi) Testmann\n- Muster, Jaro (12345)\n- Jaro Muster"), `- ${X(33)}\n- ${X(34)}\n- ${X(34)}`);
});

test("anonym: nicht lesbare Teilnehmerlisten werden gezählt und früher neu versucht", async () => {
  const a = new Anonimizador({ activo: true, semilla: "s" });
  await a.preparar({
    sitio: async () => ({ userid: 1 }),
    cursos: async () => [{ id: 5 }, { id: 6 }],
    participantes: async (id) => { if (id === 6) throw new Error("gesperrt"); return [mira]; },
  });
  assert.equal(a.sinLista, 1);
  assert.ok(a.listoHasta < Date.now() + 6 * 60_000);
  assert.equal(a.aplicar("Mira Testmann"), X(21));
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
