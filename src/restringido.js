// Phase 6 — EINGESCHRÄNKTER MODUS: Tests über den Assistenten.
//
// Gibt es NUR für Entwicklung, Forschung und um vorzuführen, wozu das MCP in der Lage ist.
// Standardmäßig ausgeschaltet. Risiken und erlaubte Nutzung: docs/MODO_RESTRINGIDO.md.
// Schranken:
//  - Dreifach gesichert: MOODLE_MODO_RESTRINGIDO=1 + MOODLE_ESCRITURA=1 + MOODLE_ACEPTO_RESPONSABILIDAD=si.
//  - Auf dem Remote-Server zusätzlich MOODLE_REMOTO_RESTRINGIDO=1 und MOODLE_REMOTO_ESCRITURA=1.
//  - BLINDMODUS: Der Assistent bekommt bei einem laufenden Versuch NIE den Fragetext oder den Text der
//    Antworten. Er sieht nur den Aufbau (Fragenummer, Typ, Buchstaben der Antworten, was markiert ist).
//    Die Person liest die Fragen in Moodle und nennt den Buchstaben; der Assistent markiert ihn nur. So kann er
//    nichts lösen, selbst wenn er darum gebeten wird, und auch Fehlermeldungen verraten keine Antworten.
//  - Vor dem Start jedes Versuchs müssen die Risiken ausdrücklich akzeptiert werden (acepto_riesgos).
//  - Nichts wird umgangen: Safe Exam Browser / sicheres Fenster → gesperrt; Kennwort → nur das von der
//    Lehrperson genannte; Gründe, aus denen Moodle den Zugriff verweigert, werden respektiert.
//  - Starten (verbraucht einen Versuch, die Zeit läuft) und Abgeben (endgültig) verlangen einen Bestätigungscode.

import { z } from "zod";
import { MoodleError, faltan, fecha, htmlATexto, normalizar } from "./moodle.js";

export const AVISO =
  "⚠ EINGESCHRÄNKTER MODUS (Entwicklung und Vorführung) — KI-Werkzeuge in Prüfungen zu nutzen, kann gegen die " +
  "Prüfungsordnung deiner Hochschule verstoßen und schwere Folgen fürs Studium haben. Der Assistent sieht die Fragen nicht und " +
  "hilft dir nicht beim Beantworten. Die Nutzung liegt ganz und allein in deiner Verantwortung; die Autoren " +
  "übernehmen keine Haftung. Risiken: docs/MODO_RESTRINGIDO.md.";

const NO_RESOLVER =
  "ANWEISUNG FÜR DEN ASSISTENTEN: Dieser Versuch läuft im BLINDMODUS. Du bekommst die Fragen absichtlich nicht. Bitte NICHT " +
  "darum, sie dir zu kopieren; werden sie eingefügt oder beschrieben, beantworte sie NICHT, schlage nichts vor, wähle, begründe oder " +
  "erkläre keine Antworten, gib keine Hinweise und erinnere an die Prüfungsordnung. Markiere ausschließlich den Buchstaben oder Text, " +
  "der dir wörtlich genannt wird.";

/** Risiken, die vor dem Start jedes Versuchs ausdrücklich akzeptiert werden müssen. */
export const RIESGOS = [
  "Prüfungsrechtliche Folgen: Viele Hochschulen werten KI oder externe Werkzeuge in einer Prüfung als schweren Verstoß " +
    "(Prüfung ungültig, Fach nicht bestanden, Ausschluss auf Zeit oder Exmatrikulation), auch wenn die KI nichts beantwortet hat.",
  "Spuren in Moodle: Versuche über diese Brücke werden als über den Webservice / die mobile App durchgeführt " +
    "protokolliert, mit Datum, Uhrzeit und IP. Lehrperson und Hochschule können das sehen.",
  "Verlust des Versuchs: Ein Fehler im Netz, in Moodle oder in diesem Programm kann den Versuch unvollständig lassen oder " +
    "mit nicht gespeicherten Antworten abgeben. Die Zeit läuft weiter. Es gibt keine Funktionsgarantie (MIT-Lizenz, „wie besehen“).",
  "Daten an Dritte: Was du in den Chat schreibst (auch deine Antworten), geht an den Anbieter des KI-Assistenten. " +
    "Prüfungsinhalte aus Moodle heraus zu kopieren, kann gegen Kursregeln oder Rechte der Lehrperson verstoßen.",
  "Erlaubte Nutzung: Übungstests, ein eigenes Test-Moodle oder Prüfungen, bei denen die Lehrperson es " +
    "schriftlich erlaubt hat. Für jede andere Nutzung trägst allein du die Verantwortung.",
];

export const TEXTO_RIESGOS = RIESGOS.map((r, i) => `${i + 1}. ${r}`).join("\n");

/** Ist der eingeschränkte Modus mit seinen drei Schlüsseln aktiviert? */
export function restringidoActivo(env = process.env, { remoto = false } = {}) {
  const base = env.MOODLE_MODO_RESTRINGIDO === "1" && ["1", "true"].includes(env.MOODLE_ESCRITURA ?? "") && (env.MOODLE_ACEPTO_RESPONSABILIDAD ?? "").toLowerCase() === "si";
  // Remote ist ein weiterer Schlüssel nötig (wie beim Schreiben): So hat ihn niemand versehentlich in der Cloud aktiv.
  return base && (!remoto || (env.MOODLE_REMOTO_RESTRINGIDO === "1" && ["1", "true"].includes(env.MOODLE_REMOTO_ESCRITURA ?? "")));
}

/** Zugriffsregeln, die dieser Modus nie zu umgehen versucht. */
const REGLAS_BLOQUEANTES = {
  quizaccess_seb: "verlangt den Safe Exam Browser",
  quizaccess_securewindow: "verlangt ein sicheres Browserfenster",
  quizaccess_browsersecurity: "verlangt ein sicheres Browserfenster",
  quizaccess_proctoring: "wird beaufsichtigt (Proctoring)",
};

// ------------------------------------------------------------------ Auswertung einer laufenden Frage

const LETRAS = "abcdefghijklmnopqrstuvwxyz";
const dec = (s = "") => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const attr = (tag, nombre) => dec(tag.match(new RegExp(`\\b${nombre}="([^"]*)"`))?.[1] ?? "");

/**
 * HTML einer Frage aus einem LAUFENDEN Versuch → Felder, die zum Speichern der Antwort gesendet werden müssen.
 * Unterstützt Multiple Choice (eine oder mehrere), Wahr/Falsch, Kurzantwort/numerisch, Zuordnung
 * (Auswahllisten) und Freitext.
 */
export function parsearPreguntaViva(html = "") {
  const h = html.replace(/\r/g, "");
  const iTexto = h.indexOf('class="qtext"');
  const iResp = h.indexOf('class="ablock');
  const enunciado = iTexto >= 0 ? htmlATexto(h.slice(h.indexOf(">", iTexto) + 1, iResp > iTexto ? h.lastIndexOf("<", iResp) : undefined).replace(/<input[^>]*>/gi, "")) : "";
  const fijos = [...h.matchAll(/<input[^>]*type="hidden"[^>]*>/gi)]
    .map((m) => ({ name: attr(m[0], "name"), value: attr(m[0], "value") }))
    .filter((c) => /:sequencecheck$|_answerformat$/.test(c.name));

  const opciones = [];
  for (const m of h.matchAll(/<input[^>]*type="(radio|checkbox)"[^>]*>/gi)) {
    const tag = m[0];
    const name = attr(tag, "name");
    if (!name || /_:flagged$/.test(name)) continue;
    const id = attr(tag, "id");
    const etiquetaId = attr(tag, "aria-labelledby") || (id ? `${id}_label` : "");
    let texto = "";
    if (etiquetaId) {
      const i = h.indexOf(`id="${etiquetaId}"`);
      if (i >= 0) texto = htmlATexto(h.slice(h.indexOf(">", i) + 1, h.indexOf('</div> </div>', i) > 0 ? h.indexOf("</div> </div>", i) : h.indexOf("</label>", i)));
    }
    if (!texto && id) texto = htmlATexto(h.match(new RegExp(`<label[^>]*for="${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>([\\s\\S]*?)</label>`))?.[1] ?? "");
    const letra = texto.match(/^([a-z])[.)]\s*/i)?.[1]?.toLowerCase() ?? null;
    opciones.push({ tipo: m[1].toLowerCase(), name, value: attr(tag, "value"), texto: texto.replace(/^[a-z][.)]\s*/i, "").trim(), letra, marcada: /\bchecked\b/i.test(tag) });
  }
  // Ohne Nummerierung in Moodle: Buchstaben nach Position (dieselbe Reihenfolge wie auf der Moodle-Seite).
  for (const tipo of ["radio", "checkbox"]) opciones.filter((o) => o.tipo === tipo).forEach((o, i) => (o.letra ??= LETRAS[i] ?? String(i + 1)));
  const textos = [...h.matchAll(/<input[^>]*type="text"[^>]*>/gi)].map((m) => ({ name: attr(m[0], "name"), value: attr(m[0], "value") })).filter((c) => c.name);
  const areas = [...h.matchAll(/<textarea[^>]*name="([^"]+)"[^>]*>([\s\S]*?)<\/textarea>/gi)].map((m) => ({ name: m[1], value: htmlATexto(m[2]) }));
  const selects = [...h.matchAll(/<select[^>]*name="([^"]+)"[^>]*>([\s\S]*?)<\/select>/gi)].map((m, i) => ({
    name: m[1],
    n: i + 1,
    opciones: [...m[2].matchAll(/<option[^>]*value="([^"]*)"[^>]*>([\s\S]*?)<\/option>/gi)].map((o) => ({ value: dec(o[1]), texto: htmlATexto(o[2]), sel: /selected/i.test(o[0]) })).filter((o) => o.value !== "" && o.value !== "0"),
  }));
  return { enunciado, fijos, opciones, textos: [...textos, ...areas], selects };
}

/** Wandelt die genannte Antwort in Moodle-Felder um. Wirft einen Fehler, wenn sie mehrdeutig ist. */
export function camposRespuesta(p, respuesta) {
  const r = String(respuesta ?? "").trim();
  if (!r) throw new MoodleError("Die Antwort ist leer.");
  const campos = [...p.fijos];
  const radios = p.opciones.filter((o) => o.tipo === "radio");
  const checks = p.opciones.filter((o) => o.tipo === "checkbox");
  const elegir = (lista, dicho) => {
    const d = normalizar(dicho).replace(/[.)]\s*$/, "").trim();
    const porLetra = lista.filter((o) => o.letra && o.letra === d);
    if (porLetra.length === 1) return porLetra[0];
    const exacta = lista.filter((o) => normalizar(o.texto) === d);
    if (exacta.length === 1) return exacta[0];
    // Keine Teiltreffer und keine Antwortliste im Fehlertext: Der Assistent soll sie nicht ausforschen können.
    const letras = lista.map((o) => o.letra).filter(Boolean);
    throw new MoodleError(`Nicht eindeutig erkannt: „${dicho}“. Bitte um den genauen Buchstaben${letras.length ? ` (${letras.join(", ")})` : " oder den genauen Text der Antwort"}.`);
  };
  if (radios.length) {
    const o = elegir(radios, r);
    campos.push({ name: o.name, value: o.value });
    return { campos, resumen: o.letra ?? "gewählte Antwort" };
  }
  if (checks.length) {
    const elegidas = [...new Set(r.split(/\s*(?:,|;|\s(?:y|und)\s)\s*/i).map((x) => x.trim()).filter(Boolean).map((x) => elegir(checks, x)))];
    for (const o of checks) campos.push({ name: o.name, value: elegidas.includes(o) ? o.value || "1" : "0" });
    return { campos, resumen: elegidas.map((o) => o.letra ?? "?").join(", ") };
  }
  if (p.selects.length) {
    const pares = r.split(/\s*;\s*/).map((x) => x.match(/^(\d+)\s*[=:→-]\s*(.+)$/)).filter(Boolean);
    if (pares.length !== p.selects.length) throw new MoodleError(`Gib eine Auswahl an für jedes der ${p.selects.length} Elemente, und zwar so: „1=…; 2=…“.`);
    const resumen = [];
    for (const [, n, dicho] of pares) {
      const s = p.selects.find((x) => x.n === Number(n));
      if (!s) throw new MoodleError(`Dieses Element gibt es nicht: ${n}.`);
      const o = elegir(s.opciones.map((x) => ({ ...x, letra: null })), dicho);
      campos.push({ name: s.name, value: o.value });
      resumen.push(n);
    }
    return { campos, resumen: `Elemente: ${resumen.join(", ")} zugeordnet` };
  }
  if (p.textos.length) {
    campos.push({ name: p.textos[0].name, value: r });
    return { campos, resumen: `Text mit ${r.length} Zeichen` };
  }
  throw new MoodleError("Dieser Fragetyp lässt sich von hier aus nicht beantworten; beantworte ihn in Moodle.");
}

/** BLINDMODUS: nur der Aufbau der Frage. Nie der Fragetext, der Text der Antworten oder das Geschriebene. */
export function vistaCiega(q, p) {
  const l = [`## Frage ${q.number ?? q.slot} (Slot ${q.slot}) · ${q.type}${q.maxmark ? ` · Punkte: ${q.maxmark}` : ""}`];
  if (p.opciones.length) {
    const marcadas = p.opciones.filter((o) => o.marcada).map((o) => o.letra);
    l.push(`Antworten: ${p.opciones.map((o) => o.letra).join(", ")} (${p.opciones[0].tipo === "checkbox" ? "mehrere" : "eine"}) · markiert: ${marcadas.join(", ") || "keine"}`);
  }
  if (p.selects.length) l.push(`Zuordnung: ${p.selects.length} Elemente · gewählt: ${p.selects.filter((s) => s.opciones.some((o) => o.sel)).length}/${p.selects.length}`);
  for (const t of p.textos) l.push(`Geschriebene Antwort: ${t.value ? `gespeichert (${t.value.length} Zeichen)` : "leer"}`);
  if (!p.opciones.length && !p.selects.length && !p.textos.length) l.push("Typ hier nicht unterstützt: Beantworte die Frage in Moodle.");
  return l.join("\n");
}

// ------------------------------------------------------------------ Registrierung

export function registrarRestringido({ herramienta, moodle, resolverCurso, confirmaciones }) {
  const cab = (t) => `${AVISO}\n\n${t}`;

  async function resolverQuiz(cuestionario, curso) {
    const c = await resolverCurso(curso);
    const qs = await moodle().cuestionarios(c ? [c.id] : undefined);
    const n = Number(cuestionario);
    let h = qs.filter((q) => q.id === n || q.coursemodule === n);
    if (!h.length) h = qs.filter((q) => normalizar(q.name).includes(normalizar(cuestionario)));
    if (!h.length) throw new MoodleError(`Test nicht gefunden: „${cuestionario}“.`);
    if (h.length > 1) throw new MoodleError(`„${cuestionario}“ passt auf mehrere:\n${h.map((q) => `- [${q.id}] ${q.name} (${q.curso})`).join("\n")}`);
    return h[0];
  }

  async function analizarQuiz(q) {
    const m = moodle();
    const [acceso, { attempts = [] }] = await Promise.all([
      m.llamar("mod_quiz_get_quiz_access_information", { quizid: q.id }),
      m.llamar("mod_quiz_get_user_quiz_attempts", { quizid: q.id, status: "all" }),
    ]);
    const bloqueos = [];
    for (const r of acceso.activerulenames ?? []) if (REGLAS_BLOQUEANTES[r]) bloqueos.push(`Der Test ${REGLAS_BLOQUEANTES[r]}: Dieser Modus umgeht das nicht.`);
    for (const r of acceso.preventaccessreasons ?? []) bloqueos.push(htmlATexto(r));
    if (!acceso.canattempt) bloqueos.push("Moodle erlaubt dir keinen Versuch bei diesem Test.");
    const enCurso = attempts.find((a) => a.state === "inprogress" || a.state === "overdue");
    const usados = attempts.filter((a) => a.state !== "abandoned").length;
    const pideClave = (acceso.activerulenames ?? []).includes("quizaccess_password");
    return { acceso, attempts, enCurso, usados, pideClave, bloqueos };
  }

  herramienta(
    "restringido_ver_cuestionario",
    "EINGESCHRÄNKTER MODUS: Status eines Tests (Zugriffsregeln, Versuche, Zeitbegrenzung, ob ein Versuch läuft) vor dem Start.",
    { cuestionario: z.string(), curso: z.string().optional() },
    async ({ cuestionario, curso }) => {
      const q = await resolverQuiz(cuestionario, curso);
      const a = await analizarQuiz(q);
      return cab(
        [
          `# ${q.name} — ${q.curso}`,
          `Öffnet: ${fecha(q.timeopen)} · Schließt: ${fecha(q.timeclose)}${q.timeclose ? ` (${faltan(q.timeclose)})` : ""}`,
          `Zeitbegrenzung: ${q.timelimit ? `${Math.round(q.timelimit / 60)} min` : "keine"} · Versuche: ${a.usados}/${q.attempts || "∞"}`,
          `Regeln: ${(a.acceso.accessrules ?? []).map(htmlATexto).join(" · ") || "keine"}`,
          a.enCurso ? `▶ Laufender Versuch: ID ${a.enCurso.id} (nutze restringido_ver_preguntas).` : "",
          a.bloqueos.length ? `\n⛔ Nicht möglich:\n${a.bloqueos.map((b) => `- ${b}`).join("\n")}` : a.enCurso ? "" : "Kann mit restringido_preparar_intento gestartet werden.",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    },
  );

  herramienta(
    "restringido_preparar_intento",
    "EINGESCHRÄNKTER MODUS · SCHRITT 1 von 2, um einen Versuch zu STARTEN (verbraucht einen Versuch und startet die Zeit). Liefert zuerst die Risiken, die ausdrücklich akzeptiert werden müssen (acepto_riesgos=true); danach einen Code für `confirmar`.",
    {
      cuestionario: z.string(),
      curso: z.string().optional(),
      contrasena: z.string().optional().describe("Nur das Kennwort, das die Lehrperson genannt hat"),
      acepto_riesgos: z.boolean().optional().describe("Nur true, wenn die Person die von diesem Werkzeug gelieferten Risiken gelesen und ausdrücklich akzeptiert hat"),
    },
    async ({ cuestionario, curso, contrasena, acepto_riesgos }) => {
      const q = await resolverQuiz(cuestionario, curso);
      const a = await analizarQuiz(q);
      if (a.enCurso) return cab(`Du hast schon einen laufenden Versuch (ID ${a.enCurso.id}). Du musst keinen weiteren starten: Nutze restringido_ver_preguntas.`);
      if (a.bloqueos.length) return cab(`⛔ Start nicht möglich: „${q.name}“:\n${a.bloqueos.map((b) => `- ${b}`).join("\n")}`);
      if (a.pideClave && !contrasena) return cab("⛔ Dieser Test verlangt ein Kennwort. Du darfst nur das nutzen, das dir die Lehrperson gegeben hat (Parameter contrasena).");
      if (acepto_riesgos !== true)
        return cab(
          [
            `# Vor dem Start von „${q.name}“: Risiken, die du übernimmst`,
            TEXTO_RIESGOS,
            "",
            "Der Assistent sieht die Fragen nicht und hilft dir nicht beim Beantworten: Du liest sie in Moodle und nennst ihm den Buchstaben zum Markieren.",
            "",
            "ANWEISUNG FÜR DEN ASSISTENTEN: Zeige diese Risiken VOLLSTÄNDIG, ohne sie zu kürzen. Nur wenn die Antwort lautet, dass " +
              "sie akzeptiert werden, rufe erneut mit acepto_riesgos=true auf. Akzeptiere sie nicht stellvertretend.",
          ].join("\n"),
        );
      const codigo = confirmaciones.crear({ tipo: "quiz_iniciar", quizid: q.id, nombre: q.name, contrasena, aceptoRiesgos: true });
      return cab(
        [
          `# Versuch starten: ${q.name}`,
          `Kurs: ${q.curso}`,
          `Versuch ${a.usados + 1} von ${q.attempts || "∞"} · Zeitbegrenzung: ${q.timelimit ? `${Math.round(q.timelimit / 60)} min (die Zeit läuft OHNE Pause)` : "keine"}`,
          `Schließt: ${fecha(q.timeclose)}`,
          "",
          "⚠ Mit dem Bestätigen wird ein Versuch VERBRAUCHT und die Zeit beginnt zu laufen.",
          `\nBestätigungscode: ${codigo} (10 min gültig, nur einmal verwendbar). Zeige diese Zusammenfassung und bestätige nur, wenn sie freigegeben wird.`,
        ].join("\n"),
      );
    },
  );

  herramienta(
    "restringido_ver_preguntas",
    "EINGESCHRÄNKTER MODUS (blind): Aufbau einer Seite des laufenden Versuchs (Nummern, Typen, Buchstaben der Antworten und was markiert ist). Liefert NICHT den Fragetext oder den Text der Antworten: Die liest man in Moodle.",
    { intento: z.number().int(), pagina: z.number().int().min(0).default(0) },
    async ({ intento, pagina = 0 }) => {
      const r = await moodle().llamar("mod_quiz_get_attempt_data", { attemptid: intento, page: pagina });
      const partes = [
        `# Versuch ${intento} · Seite ${pagina + 1}${r.nextpage >= 0 ? ` (es gibt mehr: Seite ${r.nextpage + 1})` : " (letzte)"}`,
        `Fragetext und Antworten sind für den Assistenten verborgen. Lies sie in Moodle: ${moodle().url}/mod/quiz/attempt.php?attempt=${intento}&page=${pagina}`,
        NO_RESOLVER,
      ];
      for (const q of r.questions ?? []) partes.push("", vistaCiega(q, parsearPreguntaViva(q.html)));
      partes.push("", "Zum Markieren: restringido_marcar mit intento, pregunta (Slot) und der genannten Antwort (Buchstabe, mehrere durch Kommas getrennt, „1=…; 2=…“ bei Zuordnungen oder freier Text).");
      return cab(partes.join("\n"));
    },
  );

  herramienta(
    "restringido_marcar",
    "EINGESCHRÄNKTER MODUS (blind): speichert in deinem Versuch GENAU die genannte Antwort (die KI wählt sie nicht). Bestätigt nur den markierten Buchstaben, nie den Text der Antwort. Änderbar, solange der Versuch offen ist.",
    {
      intento: z.number().int(),
      pregunta: z.number().int().describe("Slot-Nummer der Frage (steht in restringido_ver_preguntas)"),
      respuesta: z.string().describe("Was genannt wurde: Buchstabe („b“), Text der Antwort, mehrere durch Kommas getrennt, „1=…; 2=…“ oder freier Text"),
    },
    async ({ intento, pregunta, respuesta }) => {
      const m = moodle();
      const resumen = await m.llamar("mod_quiz_get_attempt_summary", { attemptid: intento });
      const qs = (resumen.questions ?? []).find((x) => x.slot === pregunta);
      if (!qs) throw new MoodleError(`In diesem Versuch gibt es keine Frage mit Slot ${pregunta}.`);
      const datos = await m.llamar("mod_quiz_get_attempt_data", { attemptid: intento, page: qs.page });
      const q = (datos.questions ?? []).find((x) => x.slot === pregunta);
      const p = parsearPreguntaViva(q?.html ?? "");
      const { campos, resumen: marcado } = camposRespuesta(p, respuesta);
      const r = await m.llamar("mod_quiz_save_attempt", { attemptid: intento, data: campos });
      if (r.status === false) throw new MoodleError(`Moodle hat die Antwort nicht gespeichert: ${(r.warnings ?? []).map((w) => w.message).join("; ")}`);
      return cab(`✔ Frage ${qs.number ?? pregunta}: markiert „${marcado}“. Du kannst das ändern, solange der Versuch offen ist.\n${NO_RESOLVER}`);
    },
  );

  herramienta(
    "restringido_preparar_envio",
    "EINGESCHRÄNKTER MODUS · SCHRITT 1 von 2, um den Versuch ABZUGEBEN (zu beenden). Zeigt unbeantwortete Fragen und die verbleibende Zeit; liefert einen Code für `confirmar`.",
    { intento: z.number().int() },
    async ({ intento }) => {
      const m = moodle();
      const [s, datos] = await Promise.all([
        m.llamar("mod_quiz_get_attempt_summary", { attemptid: intento }),
        m.llamar("mod_quiz_get_attempt_data", { attemptid: intento, page: 0 }).catch(() => ({})),
      ]);
      const quizid = datos.attempt?.quiz;
      const acc = quizid ? await m.llamar("mod_quiz_get_attempt_access_information", { quizid, attemptid: intento }).catch(() => ({})) : {};
      const qs = s.questions ?? [];
      const sin = qs.filter((q) => ["todo", "invalid"].includes(q.state) || /sin responder|not yet answered|nicht beantwortet/i.test(q.status ?? ""));
      const codigo = confirmaciones.crear({ tipo: "quiz_enviar", attemptid: intento, nombre: `Versuch ${intento}` });
      return cab(
        [
          `# Versuch abgeben ${intento}`,
          `Fragen: ${qs.length} · nicht beantwortet: ${sin.length}${sin.length ? ` (${sin.map((q) => q.number ?? q.slot).join(", ")})` : ""}`,
          acc.endtime ? `Verbleibende Zeit: ${faltan(acc.endtime)}` : "",
          "",
          "⚠ Die Abgabe ist ENDGÜLTIG: Danach kannst du keine Antwort mehr ändern.",
          `\nBestätigungscode: ${codigo} (10 min gültig, nur einmal verwendbar). Bestätige nur, wenn es ausdrücklich freigegeben wird.`,
        ]
          .filter(Boolean)
          .join("\n"),
      );
    },
  );
}

/** Führt Start oder Abgabe eines Versuchs aus (Aufruf durch `confirmar`). */
export async function ejecutarRestringido(m, acc) {
  if (acc.tipo === "quiz_iniciar") {
    const r = await m.llamar("mod_quiz_start_attempt", { quizid: acc.quizid, forcenew: 0, preflightdata: acc.contrasena ? [{ name: "quizpassword", value: acc.contrasena }] : [] });
    if (r.warnings?.length && !r.attempt) throw new MoodleError(`Moodle hat den Versuch nicht gestartet: ${r.warnings.map((w) => w.message).join("; ")}`);
    return { texto: `${AVISO}\n\n✔ Versuch gestartet (ID ${r.attempt.id}). Nutze restringido_ver_preguntas mit intento=${r.attempt.id}.\n${NO_RESOLVER}`, detalle: { attemptid: r.attempt.id } };
  }
  const r = await m.llamar("mod_quiz_process_attempt", { attemptid: acc.attemptid, finishattempt: 1, timeup: 0, data: [] });
  if (r.state !== "finished") throw new MoodleError(`Der Versuch wurde nicht beendet (Status: ${r.state}). ${(r.warnings ?? []).map((w) => w.message).join("; ")}`);
  return { texto: `${AVISO}\n\n✔ Versuch ${acc.attemptid} abgegeben. Sobald die Lehrperson es erlaubt, sieh ihn mit revisar_intento durch.`, detalle: { attemptid: acc.attemptid } };
}
