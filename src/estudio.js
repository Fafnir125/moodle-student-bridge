// Phase 2: Werkzeuge zum Lernen (alle lesen Moodle nur).
//   revisar_intento · ver_actividad · novedades · descargar_materiales · buscar

import { mkdir, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { zipSync } from "fflate";
import { enlaces } from "./enlaces.js";
import { z } from "zod";
import { textoPdf } from "./archivos.js";
import { MoodleError, fecha, hace, htmlATexto, normalizar, textoOffice } from "./moodle.js";
import { enParalelo } from "./paralelo.js";
import { dentroDe } from "./seguridad.js";
import { MAX_TEXTO, lineaArchivo, rutaArchivo, textoPorLectura, trozo } from "./texto.js";

const recortar = (t, max = MAX_TEXTO) => (t.length > max ? `${t.slice(0, max)}\n\n[Gekürzt]` : t);

// ------------------------------------------------------------------ Testversuche durchsehen

/**
 * Wandelt das HTML einer durchgesehenen Frage in Text um: Fragetext, Antworten mit der gewählten als [x],
 * geschriebene Antworten und das Feedback, das die Lehrperson sichtbar macht.
 */
export function parsearPregunta(html = "") {
  const h = html.replace(/\r/g, "");
  const iTexto = h.indexOf('class="qtext"');
  const iResp = h.indexOf('class="ablock');
  const iOutcome = h.search(/class="(outcome|im-feedback)/);
  const iFin = h.search(/<script/i);
  // Schneidet vom Ende des Tags, das `a` enthält, bis zum Anfang des Tags, das `b` enthält.
  const corte = (a, b) => (a < 0 ? "" : h.slice(h.indexOf(">", a) + 1, b > a ? h.lastIndexOf("<", b) : undefined));

  const enunciado = htmlATexto(corte(iTexto, iResp > 0 ? iResp : iOutcome).replace(/<input[^>]*>/gi, ""));
  const marcarRespuestas = (s) =>
    s
      .replace(/<legend[\s\S]*?<\/legend>/gi, "")
      .replace(/<input[^>]*type="(?:radio|checkbox)"[^>]*>/gi, (m) => (/checked/i.test(m) ? "\n[x] " : "\n[ ] "))
      .replace(/<input[^>]*type="text"[^>]*value="([^"]*)"[^>]*>/gi, " «$1» ")
      .replace(/<input[^>]*>/gi, "")
      .replace(/<option[^>]*selected[^>]*>([\s\S]*?)<\/option>/gi, " «$1» ")
      .replace(/<option[^>]*>[\s\S]*?<\/option>/gi, "")
      .replace(/<i[^>]*title="([^"]+)"[^>]*>(?:<\/i>)?/gi, " ($1)")
      .replace(/<span class="answernumber">([^<]*)<\/span>/gi, "$1");
  const respuesta = iResp >= 0 ? htmlATexto(marcarRespuestas(corte(iResp, iOutcome > iResp ? iOutcome : iFin))).replace(/\n{2,}/g, "\n") : "";
  const retro = iOutcome >= 0 ? htmlATexto(corte(iOutcome, iFin).replace(/<h4[^>]*accesshide[^>]*>[\s\S]*?<\/h4>/gi, "")) : "";
  return { enunciado, respuesta, retro };
}

// ------------------------------------------------------------------ Hilfen für Module

async function modulosDe(m, cursos) {
  const salida = [];
  await Promise.all(
    cursos.map(async (c) => {
      const secciones = await m.contenidosCurso(c.id);
      secciones.forEach((s, i) => s.modules.forEach((mod) => salida.push({ ...mod, curso: c, seccion: s.name?.trim() || `Abschnitt ${i}`, nseccion: i })));
    }),
  );
  return salida;
}

/** Sicherer Ordner-/Dateiname für Windows, macOS und Linux. */
export function nombreSeguro(s = "", max = 120) {
  const limpio = String(s)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/^\.+/, "_")
    .replace(/[. ]+$/, "")
    .trim()
    .slice(0, max);
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(limpio) || !limpio ? `_${limpio}` : limpio;
}

/** Text einer Moodle-Datei (PDF, Office, HTML, Text) zum Lesen oder Durchsuchen. */
async function textoDeArchivo(m, f) {
  const datos = await m.bajar(f.fileurl);
  const ext = extname(f.filename ?? "").toLowerCase();
  if (ext === ".pdf" || /pdf/.test(f.mimetype ?? "")) return textoPdf(datos);
  const office = textoOffice(datos, f.filename);
  if (office) return office.texto;
  if (/^\.(html?|txt|md|csv|json|xml|java|py|c|cpp|js)$/.test(ext) || /^text\//.test(f.mimetype ?? ""))
    return ext.startsWith(".htm") ? htmlATexto(datos.toString("utf8")) : datos.toString("utf8");
  return null;
}

// ------------------------------------------------------------------ Suche

const VACIAS = new Set("de del la las el los y o a en un una unos unas para por con sin que se su sus al lo es como mas más the of and to in der die das den dem des ein eine einen einem einer und oder im am an auf für von vom zu zum zur mit ohne ist sind wie bei über".split(" "));

/**
 * Suche, die Akzente und Groß-/Kleinschreibung ignoriert. coincide() liefert 2, wenn die ganze Wortfolge vorkommt,
 * 1, wenn alle wichtigen Wörter einzeln vorkommen, und 0, wenn nichts passt.
 */
export function crearBuscador(consulta) {
  const frase = normalizar(consulta).replace(/\s+/g, " ").trim();
  const palabras = frase.split(" ").filter((t) => t.length > 1 && !VACIAS.has(t));
  const terminos = palabras.length ? palabras : frase.split(" ").filter(Boolean);
  const clave = [...terminos].sort((a, b) => b.length - a.length)[0] ?? frase;
  const coincide = (txt = "") => {
    const n = normalizar(txt).replace(/\s+/g, " ");
    if (frase && n.includes(frase)) return 2;
    return terminos.every((t) => n.includes(t)) ? 1 : 0;
  };
  const fragmento = (txt = "") => {
    const plano = txt.replace(/\s+/g, " ");
    const n = normalizar(plano);
    let i = n.indexOf(frase);
    if (i < 0) i = n.indexOf(clave);
    return i < 0 ? plano.slice(0, 160) : `${i > 80 ? "…" : ""}${plano.slice(Math.max(0, i - 80), i + 160)}…`;
  };
  return { coincide, fragmento, terminos };
}

// ------------------------------------------------------------------ Registrierung

export function registrarEstudio({ herramienta, moodle, resolverCurso, remoto = false }) {
  const cursosObjetivo = async (curso) => {
    const c = await resolverCurso(curso);
    return c ? [c] : moodle().cursos();
  };

  // ---------------- revisar_intento

  herramienta(
    "revisar_intento",
    "Sieht einen SCHON BEENDETEN Testversuch durch: Fragen, gewählte Antworten, Punkte und sichtbares Feedback. Öffnet oder verändert keine Versuche.",
    {
      cuestionario: z.string().describe("ID oder Teil des Testnamens"),
      intento: z.number().int().optional().describe("Nummer des Versuchs (Standard: der letzte beendete)"),
      curso: z.string().optional(),
    },
    async ({ cuestionario, intento, curso }) => {
      const m = moodle();
      const c = await resolverCurso(curso);
      const qs = await m.cuestionarios(c ? [c.id] : undefined);
      const n = Number(cuestionario);
      let hallados = qs.filter((q) => q.id === n || q.coursemodule === n);
      if (!hallados.length) hallados = qs.filter((q) => normalizar(q.name).includes(normalizar(cuestionario)));
      if (!hallados.length) throw new MoodleError(`Test nicht gefunden: „${cuestionario}“. Nutze cuestionarios für die Liste.`);
      if (hallados.length > 1)
        throw new MoodleError(`„${cuestionario}“ passt auf mehrere:\n${hallados.map((q) => `- [${q.id}] ${q.name} (${q.curso})`).join("\n")}`);
      const q = hallados[0];

      const { attempts = [] } = await m.llamar("mod_quiz_get_user_quiz_attempts", { quizid: q.id, status: "all" });
      const terminados = attempts.filter((a) => a.state === "finished").sort((a, b) => a.attempt - b.attempt);
      if (!terminados.length) {
        const enCurso = attempts.some((a) => a.state === "inprogress");
        return `Du hast keine beendeten Versuche in „${q.name}“.${enCurso ? " Ein Versuch LÄUFT noch: Durchsehen lassen sich nur beendete Versuche." : ""}`;
      }
      const a = intento ? terminados.find((x) => x.attempt === intento) : terminados.at(-1);
      if (!a) return `Diesen Versuch gibt es nicht: ${intento}. Beendete Versuche: ${terminados.map((x) => x.attempt).join(", ")}.`;

      let rv;
      try {
        rv = await m.llamar("mod_quiz_get_attempt_review", { attemptid: a.id, page: -1 });
      } catch (e) {
        return `Die Lehrperson erlaubt noch nicht, diesen Versuch durchzusehen (${e.message}). Meist geht das, sobald der Test geschlossen ist.`;
      }
      const opciones = await m.llamar("mod_quiz_get_combined_review_options", { quizid: q.id }).catch(() => null);
      const ver = Object.fromEntries((opciones?.someoptions ?? []).map((o) => [o.name, o.value]));
      const ocultos = [
        ver.rightanswer === 0 && "die richtigen Antworten",
        ver.feedback === 0 && "das Feedback je Frage",
        ver.generalfeedback === 0 && "das Gesamtfeedback",
      ].filter(Boolean);

      const partes = [
        `# Durchsicht: ${q.name}`,
        `${q.curso} · Versuch ${a.attempt} von ${terminados.length} beendeten · ${fecha(a.timefinish)}`,
        `Note: ${rv.grade ?? "—"}${q.grade ? ` / ${q.grade}` : ""}${a.sumgrades != null && q.sumgrades ? ` (${+a.sumgrades.toFixed(2)} von ${q.sumgrades} Punkten)` : ""}`,
        ocultos.length ? `ℹ Die Lehrperson blendet aus: ${ocultos.join(", ")}. Moodle zeigt das nicht, aber du kannst dir jede Frage vom Assistenten erklären lassen.` : "",
      ];
      for (const pq of rv.questions ?? []) {
        const { enunciado, respuesta, retro } = parsearPregunta(pq.html);
        partes.push(
          "",
          `## Frage ${pq.number ?? pq.slot} · ${pq.type}${pq.maxmark ? ` · ${pq.mark ?? "—"} / ${pq.maxmark}` : ""} · ${pq.status ?? ""}`,
          enunciado,
          respuesta ? `\nDeine Antwort:\n${respuesta}` : "",
          retro ? `\nFeedback:\n${retro}` : "",
        );
      }
      return recortar(partes.filter((x) => x !== "").join("\n"));
    },
  );

  // ---------------- ver_actividad

  herramienta(
    "ver_actividad",
    "Liest eine Aktivität über Modul-ID oder Namen: Textseiten, Bücher, Verzeichnisse, Links, Textfelder.",
    {
      actividad: z.string().describe("Modul-ID oder Teil des Namens"),
      curso: z.string().optional(),
      capitulo: z.string().optional().describe("Nur Bücher: Nummer oder Teil des Kapiteltitels"),
      desde: z.number().int().min(0).optional().describe("Bei gekürztem Text: ab diesem Zeichen weiterlesen"),
    },
    async ({ actividad, curso, capitulo, desde }) => {
      const m = moodle();
      const mods = await modulosDe(m, await cursosObjetivo(curso));
      const n = Number(actividad);
      let hallados = Number.isInteger(n) ? mods.filter((x) => x.id === n) : [];
      if (!hallados.length) hallados = mods.filter((x) => normalizar(x.name).includes(normalizar(actividad)) && x.uservisible !== false);
      if (!hallados.length) throw new MoodleError(`Aktivität nicht gefunden: „${actividad}“. Nutze ver_curso für die IDs.`);
      if (hallados.length > 1)
        throw new MoodleError(
          `„${actividad}“ passt auf mehrere:\n${hallados.slice(0, 15).map((x) => `- [${x.modname} · ID ${x.id}] ${x.name} (${x.curso.fullname})`).join("\n")}`,
        );
      const mod = hallados[0];
      const archivos = (mod.contents ?? []).filter((f) => f.type === "file");
      const cab = [`# ${mod.name}`, `${mod.curso.fullname} · ${mod.seccion} · Typ: ${mod.modname}`, mod.url ? `URL: ${mod.url}` : ""];
      if (mod.description) cab.push("", htmlATexto(mod.description));

      switch (mod.modname) {
        case "page": {
          const idx = archivos.find((f) => f.filename === "index.html");
          const txt = idx ? await textoDeArchivo(m, idx) : "";
          const extra = archivos.filter((f) => f !== idx);
          return trozo([...cab, ...(extra.length ? ["", "Dateien der Seite:", ...extra.map((f) => `- ${lineaArchivo(f, m.url)}`)] : []), "", txt || "(leere Seite)"].join("\n"), desde);
        }
        case "book": {
          let capitulos = [];
          try {
            capitulos = JSON.parse((mod.contents ?? []).find((f) => f.type === "content" && f.filename === "structure")?.content ?? "[]");
          } catch {}
          const lista = capitulos.flatMap((c) => [c, ...(c.subitems ?? [])]);
          const htmls = archivos.filter((f) => f.filename === "index.html");
          const textoCap = async (cap) => {
            const f = htmls.find((h) => h.filepath === `/${cap.href.split("/")[0]}/`) ?? htmls.find((h) => h.filepath?.includes(`/${cap.href.split("/")[0]}/`));
            return f ? textoDeArchivo(m, f) : "";
          };
          if (capitulo) {
            const k = Number(capitulo);
            const cap = Number.isInteger(k) ? lista[k - 1] : lista.find((c) => normalizar(c.title).includes(normalizar(capitulo)));
            if (!cap) return [...cab, "", "Kapitel:", ...lista.map((c, i) => `${i + 1}. ${c.title}`)].join("\n");
            return trozo([...cab, "", `## ${cap.title}`, await textoCap(cap)].join("\n"), desde);
          }
          const partes = [...cab, "", `Kapitel (${lista.length}):`, ...lista.map((c, i) => `${i + 1}. ${c.title}`)];
          // Immer sechs Kapitel auf einmal laden. Ausgegeben werden ganze Kapitel, bis die Textgrenze erreicht ist;
          // den Rest holt der Assistent gezielt mit `capitulo`.
          const limite = desde === undefined ? textoPorLectura() : MAX_TEXTO;
          let largo = partes.join("\n").length;
          for (let i = 0; i < lista.length; i += 6) {
            const grupo = lista.slice(i, i + 6);
            const textos = await Promise.all(grupo.map(textoCap));
            for (const [j, cap] of grupo.entries()) {
              const bloque = `## ${cap.title}\n${textos[j]}`;
              if (i + j > 0 && largo + bloque.length > limite) {
                partes.push("", `[Gekürzt: Gezeigt sind die Kapitel 1–${i + j} von ${lista.length}. Brauchst du mehr, rufe erneut mit capitulo: „${i + j + 1}“ auf; sonst fordere es nicht an.]`);
                return partes.join("\n");
              }
              partes.push("", bloque);
              largo += bloque.length + 2;
            }
          }
          return trozo(partes.join("\n"), undefined, { limite: MAX_TEXTO });
        }
        case "folder":
          return [...cab, "", `Dateien (${archivos.length}) – nutze leer_archivo oder descargar_materiales:`, ...archivos.map((f) => `- ${(f.filepath ?? "/").replace(/^\/$/, "")}${f.filename} (${Math.ceil((f.filesize ?? 0) / 1024)} KB) → ${rutaArchivo(f.fileurl, m.url)}`)].join("\n");
        case "url": {
          const enlace = (mod.contents ?? []).find((f) => f.type === "url")?.fileurl;
          return [...cab, "", `Externer Link: ${enlace ?? "(nicht verfügbar)"}`, "(Das ist eine Seite außerhalb von Moodle: Dieses MCP öffnet sie nicht.)"].join("\n");
        }
        case "label":
          return cab.join("\n") || "(leeres Textfeld)";
        case "resource":
          return [...cab, "", "Dateien – nutze leer_archivo mit dem Pfad, um den Inhalt zu lesen:", ...archivos.map((f) => `- ${lineaArchivo(f, m.url)}`)].join("\n");
        case "assign":
          return [...cab, "", `Das ist eine Aufgabe: Nutze ver_tarea mit „${mod.id}“.`].join("\n");
        case "quiz":
          return [...cab, "", "Das ist ein Test: Nutze cuestionarios oder revisar_intento."].join("\n");
        case "forum":
          return [...cab, "", "Das ist ein Forum: Nutze anuncios (mit incluir_foros_generales) oder ver_discusion."].join("\n");
        default:
          return [...cab, ...(archivos.length ? ["", "Dateien:", ...archivos.map((f) => `- ${lineaArchivo(f, m.url)}`)] : []), "", `(Typ „${mod.modname}“: Hier wird nur die Beschreibung gezeigt.)`].join("\n");
      }
    },
  );

  // ---------------- novedades

  const TIPOS_CAMBIO = {
    configuration: "wurde geändert",
    fileslastmodified: "neue oder aktualisierte Dateien",
    introfiles: "Dateien in der Beschreibung",
    introattachmentfiles: "neue oder aktualisierte Anhänge",
    submissions: "deine Abgabe hat sich geändert",
    grades: "neue oder aktualisierte Bewertung",
    contentfiles: "aktualisierte Dateien",
    gradeitems: "Bewertungsaspekt",
    outcomes: "Lernziele",
    comments: "neue Kommentare",
    discussions: "neue Diskussionen",
    posts: "neue Beiträge",
    ratings: "neue Bewertungen von Beiträgen",
    attempts: "neue Versuche",
    entries: "neue Einträge",
    chapters: "neue oder aktualisierte Kapitel",
  };

  herramienta(
    "novedades",
    "Was hat sich in Moodle geändert? Materialien, Aufgaben, Noten, Foren und Benachrichtigungen, nach Kurs.",
    {
      horas: z.number().int().min(1).max(24 * 60).default(24).describe("N Stunden zurückblicken (24 = seit gestern, 168 = eine Woche)"),
      curso: z.string().optional(),
    },
    async ({ horas = 24, curso }) => {
      const m = moodle();
      const desde = Math.floor(Date.now() / 1000) - horas * 3600;
      const cursos = await cursosObjetivo(curso);
      const [porCurso, notifs] = await Promise.all([
        Promise.all(
          cursos.map(async (c) => {
            const [up, secciones] = await Promise.all([
              m.llamar("core_course_get_updates_since", { courseid: c.id, since: desde }).catch((e) => ({ error: e.message })),
              m.contenidosCurso(c.id),
            ]);
            const mods = new Map(secciones.flatMap((s) => s.modules.map((x) => [x.id, { ...x, seccion: s.name }])));
            return { c, up, mods };
          }),
        ),
        m.notificaciones(30).catch(() => ({ notifications: [] })),
      ]);
      const partes = [`# Neuigkeiten seit ${fecha(desde)} (${hace(desde)})`];
      let total = 0;
      for (const { c, up, mods } of porCurso) {
        if (up.error) {
          partes.push("", `## ${c.fullname}`, `(Abfrage fehlgeschlagen: ${up.error})`);
          continue;
        }
        const filas = (up.instances ?? [])
          .filter((i) => i.contextlevel === "module")
          .map((i) => {
            const mod = mods.get(i.id);
            if (!mod || mod.uservisible === false) return null;
            const cambios = [...new Set(i.updates.map((u) => TIPOS_CAMBIO[u.name] ?? u.name))].join(", ");
            return `- [${mod.modname} · ID ${mod.id}] ${mod.name} — ${cambios}`;
          })
          .filter(Boolean);
        if (!filas.length) continue;
        total += filas.length;
        partes.push("", `## ${c.fullname} (${filas.length})`, ...filas);
      }
      const nuevas = notifs.notifications.filter((n) => n.timecreated >= desde && !/inicio de sesi[oó]n|new sign-?in|neue anmeldung/i.test(n.subject));
      if (nuevas.length) partes.push("", `## Benachrichtigungen (${nuevas.length})`, ...nuevas.map((n) => `- ${n.subject} (${hace(n.timecreated)})`));
      if (!total && !nuevas.length) return `Keine Änderungen in den letzten ${horas} h.`;
      partes.push("", "Nutze ver_actividad, ver_tarea oder leer_archivo mit der ID für Einzelheiten.");
      return partes.join("\n");
    },
  );

  // ---------------- descargar_materiales (liefert im Remote-Modus temporäre Links, statt auf die Festplatte zu schreiben)

  herramienta(
    "descargar_materiales",
    remoto
      ? "Lädt die Dateien eines Kurses (oder eines Abschnitts) herunter: liefert einen Link zu einem ZIP mit allem und Links zu jeder Datei, zum Öffnen am Handy oder im Browser. Temporäre Links, nur einmal nutzbar. Ändert nichts in Moodle."
      : "Lädt die Dateien eines Kurses (oder eines Abschnitts) auf deinen Computer, sortiert unter Downloads/moodle-student-bridge/<Kurs>/<Abschnitt>/. Lädt nicht erneut, was du schon hast. Ändert nichts in Moodle.",
    {
      curso: z.string().describe("Kurs-ID oder Namensteil"),
      seccion: z.string().optional().describe("Teil des Abschnittsnamens (optional)"),
      tipos: z.array(z.string()).optional().describe('Gewünschte Dateiendungen, z. B. ["pdf","pptx"] (optional: alle)'),
      solo_listar: z.boolean().default(false).describe("Nur zeigen, was heruntergeladen würde"),
    },
    async ({ curso, seccion, tipos, solo_listar = false }) => {
      const m = moodle();
      const c = await resolverCurso(curso);
      if (!c) throw new MoodleError("Gib den Kurs an.");
      const base = resolve(process.env.MOODLE_DESCARGAS || join(homedir(), "Downloads", "moodle-student-bridge"));
      const exts = tipos?.length ? new Set(tipos.map((t) => `.${t.replace(/^\./, "").toLowerCase()}`)) : null;
      const q = seccion ? normalizar(seccion) : null;

      const secciones = await m.contenidosCurso(c.id);
      const archivos = [];
      secciones.forEach((s, i) => {
        if (q && !normalizar(s.name).includes(q)) return;
        for (const mod of s.modules) {
          if (mod.uservisible === false || !["resource", "folder"].includes(mod.modname)) continue;
          for (const f of mod.contents ?? []) {
            if (f.type !== "file" || (exts && !exts.has(extname(f.filename).toLowerCase()))) continue;
            const sub = (f.filepath ?? "/").split("/").filter(Boolean).map((p) => nombreSeguro(p));
            const dest = resolve(base, nombreSeguro(c.shortname || c.fullname, 60), nombreSeguro(`${String(i).padStart(2, "0")} ${s.name || "Allgemein"}`, 80), ...(mod.modname === "folder" ? [nombreSeguro(mod.name, 80), ...sub] : sub), nombreSeguro(f.filename));
            if (!dentroDe(dest, base)) continue; // nie außerhalb des Download-Ordners
            archivos.push({ ...f, dest });
          }
        }
      });
      if (!archivos.length) return "Mit diesen Filtern gibt es keine Dateien zum Herunterladen.";
      const MAX_ARCHIVOS = 200;
      const MAX_BYTES = 500 * 1048576;
      const totalBytes = archivos.reduce((s, f) => s + (f.filesize ?? 0), 0);
      const mb = (b) => `${(b / 1048576).toFixed(1)} MB`;

      // Remote-Modus: statt auf die Server-Festplatte zu schreiben, temporäre Links fürs Handy.
      if (remoto && !solo_listar) {
        const MAX_ZIP = 150 * 1048576;
        if (totalBytes > MAX_ZIP) return `Das sind ${mb(totalBytes)}: Das überschreitet die Grenze von ${mb(MAX_ZIP)} pro ZIP. Filtere nach Abschnitt oder Dateityp.`;
        const rel = (f) => f.dest.slice(base.length + 1).split(sep).join("/");
        const zipNombre = `${nombreSeguro(c.shortname || c.fullname, 60)}${seccion ? `-${nombreSeguro(seccion, 40)}` : ""}.zip`;
        const zip = enlaces.descarga(
          async () => {
            const datos = await enParalelo(archivos, 5, (f) => m.bajar(f.fileurl));
            const entradas = Object.fromEntries(archivos.map((f, i) => [rel(f), datos[i]]));
            return { nombre: zipNombre, tipo: "application/zip", datos: Buffer.from(zipSync(entradas, { level: 0 })) };
          },
          { nombre: zipNombre },
        );
        const sueltos = archivos.slice(0, 25).map((f) => {
          const l = enlaces.descarga(async () => ({ nombre: f.filename, tipo: f.mimetype, datos: await m.bajar(f.fileurl) }), { nombre: f.filename });
          return `- [${f.filename}](${l.url}) (${mb(f.filesize ?? 0)})`;
        });
        return [
          `# ${c.fullname}${seccion ? ` · ${seccion}` : ""}: ${archivos.length} Dateien (${mb(totalBytes)})`,
          "",
          `📦 [Alles als ZIP herunterladen](${zip.url})`,
          "",
          ...sueltos,
          archivos.length > 25 ? `… und ${archivos.length - 25} weitere (im ZIP enthalten).` : "",
          "",
          "Temporäre Links, einmal nutzbar, 15 Minuten gültig. Gib sie unverändert weiter (sie sind privat: nicht teilen).",
        ]
          .filter((x) => x !== "")
          .join("\n");
      }

      if (solo_listar)
        return [`Heruntergeladen würden ${archivos.length} Dateien (${mb(totalBytes)}) nach:`, base, "", ...archivos.slice(0, 80).map((f) => `- ${f.dest.slice(base.length + 1)} (${mb(f.filesize ?? 0)})`)].join("\n");
      if (archivos.length > MAX_ARCHIVOS || totalBytes > MAX_BYTES)
        return `Das sind ${archivos.length} Dateien (${mb(totalBytes)}): Das überschreitet die Grenze von ${MAX_ARCHIVOS} Dateien / ${mb(MAX_BYTES)} pro Durchgang. Filtere nach Abschnitt oder Dateityp.`;

      let bajados = 0;
      let omitidos = 0;
      let bytes = 0;
      const errores = [];
      const guardar = async (f) => {
        try {
          const previo = await stat(f.dest).catch(() => null);
          if (previo && previo.size === f.filesize && (!f.timemodified || previo.mtimeMs / 1000 >= f.timemodified)) {
            omitidos++;
            return;
          }
          const datos = await m.bajar(f.fileurl);
          await mkdir(resolve(f.dest, ".."), { recursive: true });
          await writeFile(f.dest, datos);
          bajados++;
          bytes += datos.length;
        } catch (e) {
          errores.push(`${f.filename}: ${e.message}`);
        }
      };
      // Fünf Downloads gleichzeitig. Haben zwei Dateien denselben Zielpfad, kommt die zweite danach an die Reihe.
      const vistos = new Set();
      const repetidos = [];
      const unicos = archivos.filter((f) => (vistos.has(f.dest.toLowerCase()) ? (repetidos.push(f), false) : vistos.add(f.dest.toLowerCase())));
      await enParalelo(unicos, 5, guardar);
      for (const f of repetidos) await guardar(f);
      return [
        `✔ ${c.fullname}: ${bajados} heruntergeladen (${mb(bytes)}), ${omitidos} waren schon aktuell${errores.length ? `, ${errores.length} mit Fehler` : ""}.`,
        `Ordner: ${resolve(base, nombreSeguro(c.shortname || c.fullname, 60))}`,
        ...errores.slice(0, 10).map((e) => `- ⚠ ${e}`),
      ].join("\n");
    },
  );

  // ---------------- buscar

  const cacheTextos = new Map();
  const MAX_TEXTOS = 200;

  herramienta(
    "buscar",
    "Sucht ein Thema in einem Kurs (Namen, Beschreibungen, Dateinamen, Foren); mit en_archivos=true auch IN den Dateien (langsamer).",
    {
      curso: z.string().describe("Kurs-ID oder Namensteil"),
      consulta: z.string().min(2).describe("Suchwörter"),
      en_archivos: z.boolean().default(false).describe("Auch im Inhalt der Dateien suchen (bis zu 25)"),
    },
    async ({ curso, consulta, en_archivos = false }) => {
      const m = moodle();
      const c = await resolverCurso(curso);
      if (!c) throw new MoodleError("Gib den Kurs an.");
      const { coincide, fragmento } = crearBuscador(consulta);
      const hits = [];
      const agregar = (p, t) => p && hits.push({ p, t });
      const [secciones, discusiones] = await Promise.all([
        m.contenidosCurso(c.id),
        m.foros([c.id]).then((foros) => (foros.length ? m.discusiones(foros, { desde: 0, porForo: 25 }) : [])).catch(() => []),
      ]);
      for (const s of secciones) {
        const resumenS = htmlATexto(s.summary ?? "");
        agregar(coincide(`${s.name} ${resumenS}`), `- [Abschnitt] ${s.name}${resumenS ? `: ${fragmento(resumenS)}` : ""}`);
        for (const mod of s.modules) {
          if (mod.uservisible === false) continue;
          const desc = htmlATexto(mod.description ?? "");
          agregar(coincide(`${mod.name} ${desc}`), `- [${mod.modname} · ID ${mod.id}] ${mod.name} (${s.name})${desc ? `\n  ${fragmento(desc)}` : ""}`);
          for (const f of mod.contents ?? []) if (f.type === "file" && f.filename !== "index.html") agregar(coincide(f.filename), `- [Datei] in „${mod.name}“: ${lineaArchivo(f, m.url)}`);
        }
      }
      for (const d of discusiones) {
        const cuerpo = htmlATexto(d.message ?? "");
        agregar(coincide(`${d.name} ${cuerpo}`), `- [Forum · Diskussion ${d.discussion}] ${d.name} (${d.foro})\n  ${fragmento(cuerpo)}`);
      }
      let leidos = 0;
      if (en_archivos) {
        const candidatos = secciones
          .flatMap((s) => s.modules.filter((x) => x.uservisible !== false).flatMap((mod) => (mod.contents ?? []).filter((f) => f.type === "file" && /\.(pdf|docx|pptx|xlsx|txt|html?)$/i.test(f.filename) && f.filename !== "index.html").map((f) => ({ f, mod }))))
          .filter(({ f }, i, arr) => arr.findIndex((x) => x.f.fileurl === f.fileurl) === i)
          .slice(0, 25);
        const textos = await enParalelo(candidatos, 4, async ({ f }) => {
          const clave = `${f.fileurl}#${f.timemodified ?? ""}`; // eine aktualisierte Datei wird neu gelesen
          let txt = cacheTextos.get(clave);
          if (txt === undefined) {
            txt = await textoDeArchivo(m, f).then((t) => t ?? "").catch(() => null);
            if (txt === null) return null;
            cacheTextos.set(clave, txt);
            if (cacheTextos.size > MAX_TEXTOS) cacheTextos.delete(cacheTextos.keys().next().value);
          }
          return txt;
        });
        candidatos.forEach(({ f, mod }, i) => {
          const txt = textos[i];
          if (txt === null) return;
          leidos++;
          if (txt) agregar(coincide(txt), `- [im Inhalt von ${f.filename}] in „${mod.name}“\n  ${fragmento(txt)}\n  → ${rutaArchivo(f.fileurl, m.url)}`);
        });
      }
      if (!hits.length) return `Nicht gefunden: „${consulta}“ in ${c.fullname}${en_archivos ? ` (${leidos} Dateien im Inhalt durchsucht)` : ". Versuche es mit en_archivos=true, um auch in PDF-Dateien und Dokumenten zu suchen"}.`;
      return recortar([`# „${consulta}“ in ${c.fullname}: ${hits.length} Treffer${en_archivos ? ` (${leidos} Dateien im Inhalt durchsucht)` : ""}`, ...hits.sort((a, b) => b.p - a.p).slice(0, 40).map((h) => (h.p === 2 ? h.t.replace(/^- /, "- ★ ") : h.t))].join("\n"));
    },
  );
}
