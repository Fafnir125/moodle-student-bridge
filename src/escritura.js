// Aktionen, die Moodle VERÄNDERN (Abgaben, Mitteilungen, Foren).
//
// Sicherheit:
// - Sie werden nur mit MOODLE_ESCRITURA=1 registriert.
// - Alles läuft in zwei Schritten: ein preparar_*-Werkzeug, das NUR LIEST und prüft und eine
//   Zusammenfassung mit Code liefert; dann `confirmar` mit diesem Code, das erneut prüft und ausführt.
// - Codes gelten nur einmal und laufen nach 10 Minuten ab.
// - Jede ausgeführte Aktion landet in einem lokalen Verlauf (ohne das Token).

import { randomInt } from "node:crypto";
import { appendFile, mkdir, readFile, realpath, stat } from "node:fs/promises";
import { motivoArchivoBloqueado } from "./seguridad.js";
import { ejecutarAsistencia } from "./asistencia.js";
import { ejecutarRestringido } from "./restringido.js";
import { homedir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { z } from "zod";
import { MoodleError, faltan, fecha, htmlATexto, normalizar } from "./moodle.js";

// ------------------------------------------------------------------ Bestätigungen

const TTL_MS = 10 * 60_000;

export class Confirmaciones {
  constructor(ahora = () => Date.now()) {
    this.pendientes = new Map();
    this.ahora = ahora;
  }

  crear(accion) {
    const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // ohne 0/O und 1/I
    let codigo;
    do codigo = Array.from({ length: 6 }, () => alfabeto[randomInt(alfabeto.length)]).join("");
    while (this.pendientes.has(codigo));
    this.pendientes.set(codigo, { ...accion, expira: this.ahora() + TTL_MS });
    return codigo;
  }

  /** Liefert die Aktion und entfernt sie (nur einmal nutzbar). */
  tomar(codigo) {
    const c = String(codigo ?? "").trim().toUpperCase();
    const a = this.pendientes.get(c);
    if (!a) throw new MoodleError("Bestätigungscode unbekannt oder schon benutzt. Bereite die Aktion erneut vor.", "confirmacion");
    this.pendientes.delete(c);
    if (a.expira < this.ahora()) throw new MoodleError("Der Code ist abgelaufen (10 min). Bereite die Aktion erneut vor.", "confirmacion");
    return a;
  }
}

// ------------------------------------------------------------------ Verlauf

export const rutaHistorial = () => process.env.MOODLE_HISTORIAL || join(homedir(), ".moodle-student-bridge", "historial.jsonl");

export async function registrar(entrada) {
  const ruta = rutaHistorial();
  await mkdir(dirname(ruta), { recursive: true });
  await appendFile(ruta, JSON.stringify({ fecha: new Date().toISOString(), ...entrada }) + "\n");
}

// ------------------------------------------------------------------ Dateitypen

// In Aufgaben häufig genutzte Moodle-Dateigruppen (core_filetypes).
const GRUPOS = {
  archive: [".7z", ".bdoc", ".cdoc", ".ddoc", ".gtar", ".tgz", ".gz", ".gzip", ".hqx", ".rar", ".sit", ".tar", ".zip"],
  document: [".doc", ".docx", ".epub", ".gdoc", ".odt", ".ott", ".oth", ".pdf", ".rtf"],
  image: [".ai", ".bmp", ".gdraw", ".gif", ".ico", ".jpe", ".jpeg", ".jpg", ".pct", ".pic", ".pict", ".png", ".svg", ".svgz", ".tif", ".tiff", ".webp", ".heic"],
  presentation: [".gslides", ".odp", ".otp", ".pps", ".ppt", ".pptx", ".pptm", ".potx", ".potm", ".ppam", ".ppsx", ".ppsm", ".pub", ".sxi", ".sti"],
  spreadsheet: [".csv", ".gsheet", ".ods", ".ots", ".xls", ".xlsx", ".xlsm"],
  audio: [".aac", ".aif", ".aiff", ".au", ".flac", ".m4a", ".mp3", ".oga", ".ogg", ".wav", ".wma"],
  video: [".avi", ".flv", ".m4v", ".mkv", ".mov", ".mp4", ".mpeg", ".mpg", ".ogv", ".webm", ".wmv"],
  web_file: [".css", ".htm", ".html", ".js", ".json", ".php", ".xml"],
  html_text: [".htm", ".html", ".txt"],
  text: [".txt", ".md", ".java", ".py", ".c", ".cpp", ".h", ".cs", ".rb", ".sql"],
};

/** „archive,.zip“ → { extensiones:Set, desconocidos:[] }. Leere Liste oder „*“ = jeder Typ. */
export function tiposPermitidos(lista = "") {
  const partes = lista.split(/[,;\s]+/).map((p) => p.trim().toLowerCase()).filter(Boolean);
  if (!partes.length || partes.includes("*")) return null;
  const extensiones = new Set();
  const desconocidos = [];
  for (const p of partes) {
    if (p.startsWith(".")) extensiones.add(p);
    else if (GRUPOS[p]) GRUPOS[p].forEach((e) => extensiones.add(e));
    else desconocidos.push(p);
  }
  return { extensiones, desconocidos, texto: partes.join(", ") };
}

const bytes = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// ------------------------------------------------------------------ Auswertung einer Aufgabe

const cfg = (t, plugin, nombre) => t.configs?.find((c) => c.subtype === "assignsubmission" && c.plugin === plugin && c.name === nombre)?.value;

/**
 * Liest alles, was für Abgeben/Bearbeiten/Löschen einer Aufgabe wichtig ist, und übersetzt es in:
 *  - estado: lesbarer Abgabestatus
 *  - bloqueos: Gründe, warum die Aktion NICHT möglich ist
 *  - avisos: was man vor dem Bestätigen wissen muss
 * Liest nur.
 */
export async function analizarTarea(m, t, ahora = Math.floor(Date.now() / 1000)) {
  const s = await m.llamar("mod_assign_get_submission_status", { assignid: t.id });
  const la = s.lastattempt ?? {};
  const grupal = !!t.teamsubmission;
  const sub = (grupal ? la.teamsubmission : la.submission) ?? la.submission ?? null;

  const archivosOn = cfg(t, "file", "enabled") === "1";
  const textoOn = cfg(t, "onlinetext", "enabled") === "1";
  const maxArchivos = Number(cfg(t, "file", "maxfilesubmissions") ?? 0);
  const maxBytes = Number(cfg(t, "file", "maxsubmissionsizebytes") ?? 0) || Number((await m.sitio()).usermaxuploadfilesize ?? 0);
  const tipos = tiposPermitidos(cfg(t, "file", "filetypeslist") ?? "");
  const limitePalabras = Number(cfg(t, "onlinetext", "wordlimit") ?? 0) * (cfg(t, "onlinetext", "wordlimitenabled") === "1" ? 1 : 0);

  const archivosActuales = (sub?.plugins ?? []).flatMap((p) => (p.type === "file" ? (p.fileareas ?? []).flatMap((a) => a.files ?? []) : []));
  const textoActual = (sub?.plugins ?? []).find((p) => p.type === "onlinetext")?.editorfields?.[0]?.text ?? "";

  const vence = la.extensionduedate || t.duedate || 0;
  const corte = t.cutoffdate || 0;
  const corteEfectivo = la.extensionduedate ? Math.max(corte, la.extensionduedate) : corte;

  const status = sub?.status ?? "new";
  const estados = {
    new: "Keine Abgabe",
    draft: "Entwurf (nicht zur Bewertung abgegeben)",
    submitted: "Zur Bewertung abgegeben",
    reopened: "Erneut geöffnet: Du kannst einen neuen Versuch machen",
  };

  const bloqueos = [];
  const avisos = [];
  let disponibilidad;

  if (!archivosOn && !textoOn) {
    disponibilidad = "Für diese Aufgabe musst du online nichts abgeben (Abgabe oder Bewertung läuft anders).";
    bloqueos.push("Die Aufgabe hat keine Online-Abgabe: In Moodle gibt es nichts abzugeben.");
  } else if (t.allowsubmissionsfromdate && t.allowsubmissionsfromdate > ahora) {
    disponibilidad = `Abgabe noch nicht möglich: Sie öffnet am ${fecha(t.allowsubmissionsfromdate)} (${faltan(t.allowsubmissionsfromdate)}).`;
    bloqueos.push(disponibilidad);
  } else if (corteEfectivo && corteEfectivo < ahora) {
    disponibilidad = `Geschlossen: Die letzte Abgabemöglichkeit war am ${fecha(corteEfectivo)}. Moodle nimmt keine Abgaben oder Änderungen mehr an.`;
    bloqueos.push(disponibilidad);
  } else if (la.locked) {
    disponibilidad = "Die Lehrperson hat Änderungen an dieser Abgabe gesperrt.";
    bloqueos.push(disponibilidad);
  } else if (la.submissionsenabled === false) {
    disponibilidad = "Moodle erlaubt gerade keine Abgaben.";
    bloqueos.push(disponibilidad);
  } else if (!la.canedit) {
    disponibilidad =
      status === "submitted"
        ? "Schon zur Bewertung abgegeben; Moodle erlaubt keine Bearbeitung (nur die Lehrperson kann sie wieder öffnen oder in den Entwurf zurücksetzen)."
        : "Moodle lässt dich diese Abgabe gerade nicht bearbeiten.";
    bloqueos.push(disponibilidad);
  } else {
    disponibilidad = status === "submitted" ? "Schon abgegeben, du kannst sie aber noch ändern." : "Offen: Du kannst abgeben.";
  }

  if (!bloqueos.length) {
    if (vence && vence < ahora) avisos.push(`⚠ Das Fälligkeitsdatum (${fecha(vence)}) ist vorbei: Was du abgibst oder änderst, wird als VERSPÄTETE ABGABE markiert.`);
    if (corteEfectivo && corteEfectivo > ahora) avisos.push(`Letzte Abgabemöglichkeit: ${fecha(corteEfectivo)} (${faltan(corteEfectivo)}). Danach werden keine Änderungen mehr angenommen.`);
    if (grupal)
      avisos.push(
        `👥 GRUPPENABGABE: Was du tust, ersetzt die Abgabe deiner ganzen Gruppe${t.requireallteammemberssubmit ? ", und alle Mitglieder müssen die Abgabe bestätigen" : ""}.`,
      );
    if (la.graded || la.gradingstatus === "graded") avisos.push("⚠ Diese Abgabe WURDE SCHON BEWERTET. Wenn du sie änderst, sieht die Lehrperson sie vielleicht noch einmal durch oder die Note berücksichtigt die Änderung nicht.");
    if (t.submissiondrafts) avisos.push("Diese Aufgabe nutzt Entwürfe: Du kannst als Entwurf speichern und später zur Bewertung abgeben. Einmal zur Bewertung abgegeben, kannst du sie NICHT MEHR bearbeiten.");
    else avisos.push("Diese Aufgabe nutzt KEINE Entwürfe: Beim Speichern ist die Abgabe direkt zur Bewertung abgegeben.");
    if (t.attemptreopenmethod && t.attemptreopenmethod !== "none") {
      const max = t.maxattempts > 0 ? `${t.maxattempts} Versuche insgesamt` : "unbegrenzte Versuche";
      const como = { manual: "nur, wenn die Lehrperson wieder öffnet", untilpass: "automatisch, wenn du nicht bestehst", automatic: "automatisch" }[t.attemptreopenmethod] ?? t.attemptreopenmethod;
      avisos.push(`Versuche: Du bist bei Versuch ${(sub?.attemptnumber ?? 0) + 1}; ${max}; ein neuer Versuch öffnet sich ${como}.`);
    }
    if (t.timelimit || la.timelimit) {
      const lim = t.timelimit || la.timelimit;
      avisos.push(
        sub?.timestarted
          ? `⏱ Aufgabe mit Zeitbegrenzung (${Math.round(lim / 60)} min); begonnen am ${fecha(sub.timestarted)}.`
          : `⏱ Aufgabe mit Zeitbegrenzung von ${Math.round(lim / 60)} min: Mit dem Bestätigen STARTET die Zeit und lässt sich nicht anhalten.`,
      );
    }
    if (t.requiresubmissionstatement) {
      avisos.push(`📜 Verlangt die Zustimmung zur Eigenständigkeitserklärung: „${htmlATexto(t.submissionstatement ?? "") || "(Moodle hat den Text nicht geliefert)"}“`);
    }
    if (t.preventsubmissionnotingroup && grupal && !(la.usergroups?.length)) bloqueos.push("Die Aufgabe verlangt eine Gruppe, du bist aber in keiner.");
  }

  return {
    t,
    s,
    la,
    sub,
    grupal,
    status,
    estado: estados[status] ?? status,
    disponibilidad,
    bloqueos,
    avisos,
    archivosOn,
    textoOn,
    maxArchivos,
    maxBytes,
    tipos,
    limitePalabras,
    archivosActuales,
    textoActual,
  };
}

/** Textblock mit Status und Abgaberegeln (genutzt von ver_tarea). */
export function describirEntrega(a) {
  const l = [`Abgabestatus: ${a.estado}`, `Abgabe möglich?: ${a.disponibilidad}`];
  if (a.archivosOn)
    l.push(
      `Dateien: max. ${a.maxArchivos || "?"} · bis ${a.maxBytes ? bytes(a.maxBytes) : "?"} · Typen: ${a.tipos ? a.tipos.texto : "beliebig"}`,
    );
  if (a.textoOn) l.push(`Texteingabe online: ja${a.limitePalabras ? ` (max. ${a.limitePalabras} Wörter)` : ""}`);
  if (a.grupal) l.push("Gruppenabgabe: ja");
  for (const av of a.avisos) l.push(av);
  return l.join("\n");
}

// ------------------------------------------------------------------ Prüfung einer neuen Abgabe

/**
 * Prüft die lokalen Pfade, die hochgeladen werden sollen. Löst symbolische Links auf und lehnt sensible
 * Dateien ab (Schlüssel, .env, versteckte Ordner, Daten des MCP oder von Programmen): So kann auch eine
 * bösartige, in einem Dokument versteckte Anweisung kein Geheimnis „abgeben“ lassen.
 */
export async function leerArchivosLocales(rutas) {
  const salida = [];
  for (const r of rutas) {
    const ruta = resolve(r);
    // Zuerst der angefragte Pfad: So wird nicht einmal verraten, ob eine geschützte Datei existiert.
    const previo = motivoArchivoBloqueado(ruta);
    if (previo) throw new MoodleError(`⛔ Hochladen nicht erlaubt: ${basename(ruta)} – aus Sicherheitsgründen: ${previo}`, "archivo_bloqueado");
    let real, info;
    try {
      real = await realpath(ruta);
      info = await stat(real);
    } catch {
      throw new MoodleError(`Die Datei gibt es nicht: ${ruta}`);
    }
    if (!info.isFile()) throw new MoodleError(`Das ist keine Datei: ${ruta}`);
    const motivo = motivoArchivoBloqueado(real);
    if (motivo) throw new MoodleError(`⛔ Hochladen nicht erlaubt: ${basename(ruta)} – aus Sicherheitsgründen: ${motivo}`, "archivo_bloqueado");
    salida.push({ ruta: real, nombre: basename(ruta), tamano: info.size });
  }
  return salida;
}

/**
 * Sammelt die abzugebenden Dateien aus ihren möglichen Quellen:
 *  - lokale Pfade (nur im lokalen Modus; mit dem Schutz von leerArchivosLocales)
 *  - „Meine Dateien“ in Moodle
 * Jedes Element bringt `obtener()` mit, um die Bytes erst beim Bestätigen zu lesen.
 */
export async function reunirArchivos(m, { archivos = [], privados = [] } = {}) {
  const salida = [];
  for (const f of await leerArchivosLocales(archivos)) salida.push({ ...f, origen: "local", obtener: () => readFile(f.ruta) });
  if (privados.length) {
    const lista = await m.archivosPrivados();
    for (const p of privados) {
      const q = normalizar(p.replace(/^\/+/, ""));
      let hallados = lista.filter((f) => normalizar(f.ruta.replace(/^\/+/, "")) === q || normalizar(f.filename) === q);
      if (!hallados.length) hallados = lista.filter((f) => normalizar(f.ruta).includes(q));
      if (!hallados.length) throw new MoodleError(`Nicht gefunden: „${p}“ in deinen eigenen Dateien. Nutze archivos_privados für die Liste.`);
      if (hallados.length > 1) throw new MoodleError(`„${p}“ passt auf mehrere eigene Dateien: ${hallados.map((f) => f.ruta).join(", ")}.`);
      const f = hallados[0];
      salida.push({ nombre: f.filename, tamano: f.filesize, origen: "privado", obtener: () => m.bajar(f.fileurl) });
    }
  }
  return salida;
}

/** Prüft Dateien/Text gegen die Regeln der Aufgabe. Liefert Probleme (Sperren) und Hinweise. */
export function validarContenido(a, { archivosNuevos = [], modo = "reemplazar", texto }) {
  const problemas = [];
  const avisos = [];
  const finales = modo === "agregar" ? [...a.archivosActuales.map((f) => ({ nombre: f.filename, tamano: f.filesize })), ...archivosNuevos] : archivosNuevos;

  if (archivosNuevos.length && !a.archivosOn) problemas.push("Diese Aufgabe nimmt keine Dateien an.");
  if (texto !== undefined && !a.textoOn) problemas.push("Diese Aufgabe nimmt keine Texteingabe an.");
  if (a.archivosOn) {
    if (a.maxArchivos && finales.length > a.maxArchivos)
      problemas.push(`Die Aufgabe erlaubt höchstens ${a.maxArchivos} Datei(en), es wären aber ${finales.length}.`);
    for (const f of archivosNuevos) {
      if (a.maxBytes && f.tamano > a.maxBytes) problemas.push(`${f.nombre} ist zu groß: ${bytes(f.tamano)}; erlaubt sind höchstens ${bytes(a.maxBytes)}.`);
      if (f.tamano === 0) problemas.push(`${f.nombre} ist leer.`);
      if (a.tipos) {
        const ext = extname(f.nombre).toLowerCase();
        if (!a.tipos.extensiones.has(ext)) {
          if (a.tipos.desconocidos.length) avisos.push(`Ich konnte nicht prüfen, ob ${ext || "(ohne Endung)"} erlaubt ist (Typen: ${a.tipos.texto}).`);
          else problemas.push(`${f.nombre}: Typ ${ext || "(ohne Endung)"} nicht erlaubt. Erlaubt: ${a.tipos.texto}.`);
        }
      }
    }
    const nombres = finales.map((f) => f.nombre.toLowerCase());
    if (new Set(nombres).size !== nombres.length) problemas.push("Es gäbe zwei Dateien mit demselben Namen.");
  }
  if (texto !== undefined && a.limitePalabras) {
    const palabras = htmlATexto(texto).split(/\s+/).filter(Boolean).length;
    if (palabras > a.limitePalabras) problemas.push(`Der Text hat ${palabras} Wörter; die Grenze ist ${a.limitePalabras}.`);
  }
  const textoFinal = texto !== undefined ? texto : a.textoActual;
  if (!finales.length && !htmlATexto(textoFinal ?? "").trim()) problemas.push("Die Abgabe wäre leer.");

  if (modo === "reemplazar" && archivosNuevos.length && a.archivosActuales.length)
    avisos.push(`Die aktuellen Dateien werden GELÖSCHT: ${a.archivosActuales.map((f) => f.filename).join(", ")}.`);
  if (texto !== undefined && htmlATexto(a.textoActual).trim()) avisos.push("Der aktuelle Online-Text wird ERSETZT.");
  return { problemas, avisos, finales };
}

// ------------------------------------------------------------------ Registrierung der Werkzeuge

/**
 * @param herramienta  Funktion aus index.js, die ein Werkzeug registriert
 * @param moodle       () => Moodle-Instanz
 * @param resolverTarea, resolverCurso  Hilfsfunktionen aus index.js
 */
const RESULTADOS = {
  entrega: ["Abgabe gespeichert", "Abgabe in Moodle ansehen"],
  borrar_entrega: ["Abgabe gelöscht", "Aufgabe in Moodle ansehen"],
  mensaje: ["Mitteilung gesendet", "Unterhaltung in Moodle ansehen"],
  foro_respuesta: ["Antwort veröffentlicht", "Antwort im Forum ansehen"],
  foro_nueva: ["Diskussion erstellt", "Diskussion in Moodle ansehen"],
  foro_editar: ["Beitrag bearbeitet", "Beitrag im Forum ansehen"],
  foro_borrar: ["Beitrag gelöscht", "Diskussion in Moodle ansehen"],
  asistencia: ["Anwesenheit erfasst", "Meine Anwesenheit in Moodle ansehen"],
};

export function registrarEscritura({ herramienta, moodle, resolverTarea, resolverCurso, resolverAlias = () => null, remoto = false, confirmaciones = new Confirmaciones() }) {
  const lineas = (titulo, items) => (items.length ? [`\n${titulo}`, ...items.map((i) => `- ${i}`)] : []);

  const pie = (codigo) =>
    `\n\nBestätigungscode: ${codigo} (10 min gültig, nur einmal verwendbar).\n` +
    "Es wurde noch NICHTS geändert. Zeige diese Zusammenfassung und rufe `confirmar` mit dem Code NUR auf, wenn sie ausdrücklich freigegeben wird.";

  // ---------------- Abgaben

  herramienta(
    "preparar_entrega",
    remoto
      ? "SCHRITT 1 von 2, um eine Aufgabe mit Texteingabe oder mit Dateien aus „Meine Dateien“ abzugeben oder zu bearbeiten. Um eine Datei vom Handy oder Computer hochzuladen, nutze dieses Werkzeug NICHT: Gib den Abgabelink der Aufgabe weiter (ver_tarea), die Datei wird dann in Moodle hochgeladen. Prüft nur (ändert nichts) und liefert eine Zusammenfassung und einen Code für `confirmar`."
      : "SCHRITT 1 von 2, um eine Aufgabe abzugeben oder zu bearbeiten. Prüft nur (ändert nichts): Status, Fristen, Versuche, Gruppenabgabe, Typ und Größe der Dateien. Liefert eine Zusammenfassung und einen Code für `confirmar`.",
    {
      tarea: z.string().describe("ID oder Name der Aufgabe"),
      curso: z.string().optional(),
      archivos: z.array(z.string()).optional().describe(remoto ? "Im Remote-Modus nicht verfügbar: Die Datei wird über den Abgabelink direkt in Moodle hochgeladen" : "Lokale Pfade der abzugebenden Dateien"),
      privados: z.array(z.string()).optional().describe("Dateinamen aus „Meine Dateien“ in Moodle (siehe archivos_privados)"),
      texto: z.string().optional().describe("Online-Text (HTML oder reiner Text), falls die Aufgabe ihn erlaubt"),
      modo: z.enum(["reemplazar", "agregar"]).default("reemplazar").describe("vorhandene Dateien ersetzen (reemplazar) oder neue hinzufügen (agregar)"),
      enviar_para_calificar: z.boolean().default(true).describe("Bei Aufgaben mit Entwürfen: nicht nur speichern, sondern auch zur Bewertung abgeben"),
    },
    async ({ tarea, curso, archivos = [], privados = [], texto, modo = "reemplazar", enviar_para_calificar = true }) => {
      if (remoto && archivos.length) {
        const t = await resolverTarea(tarea, curso).catch(() => null);
        throw new MoodleError(
          `Im Remote-Modus lassen sich keine Dateien vom Gerät lesen. Um die Datei hochzuladen, ${t ? `öffne die Aufgabe in Moodle (Abgabemodus): ${moodle().enlaceEntrega(t.cmid)}` : "öffne die Aufgabe in Moodle über den 📤-Link aus ver_tarea"}.`,
        );
      }
      if (!archivos.length && !privados.length && texto === undefined) throw new MoodleError("Gib Dateien, eigene Moodle-Dateien und/oder Text zum Abgeben an.");
      const t = await resolverTarea(tarea, curso);
      const a = await analizarTarea(moodle(), t);
      const nuevos = await reunirArchivos(moodle(), { archivos, privados });
      const v = validarContenido(a, { archivosNuevos: nuevos, modo, texto });
      const bloqueos = [...a.bloqueos, ...v.problemas];

      const r = [
        `# Abgabe vorbereiten: ${t.name}`,
        `Kurs: ${t.curso}`,
        `Fällig: ${fecha(t.duedate)}${t.duedate ? ` (${faltan(t.duedate)})` : ""}`,
        `Aktueller Status: ${a.estado}`,
        `Verfügbarkeit: ${a.disponibilidad}`,
        ...lineas("So wird es danach aussehen:", [
          ...(a.archivosOn ? [`Dateien (${v.finales.length}): ${v.finales.map((f) => `${f.nombre} (${bytes(f.tamano ?? 0)})`).join(", ") || "keine"}`] : []),
          ...(texto !== undefined ? [`Online-Text: ${htmlATexto(texto).slice(0, 200)}${texto.length > 200 ? "…" : ""}`] : []),
          t.submissiondrafts
            ? enviar_para_calificar
              ? "Wird gespeichert und ZUR BEWERTUNG ABGEGEBEN (danach kannst du nichts mehr bearbeiten)."
              : "Wird als ENTWURF gespeichert (nicht zur Bewertung abgegeben)."
            : "Wird gespeichert und ist damit zur Bewertung abgegeben (die Aufgabe nutzt keine Entwürfe).",
        ]),
        ...lineas("⚠ Hinweise:", [...a.avisos, ...v.avisos]),
      ];
      if (bloqueos.length) return [...r, ...lineas("⛔ Nicht möglich:", bloqueos), "\nEs wurde kein Bestätigungscode erzeugt."].join("\n");

      const codigo = confirmaciones.crear({
        tipo: "entrega",
        assignid: t.id,
        nombre: t.name,
        archivos: nuevos.filter((f) => f.origen === "local").map((f) => f.ruta),
        privados,
        texto,
        modo,
        enviar: !!(t.submissiondrafts && enviar_para_calificar),
        requiereDeclaracion: !!t.requiresubmissionstatement,
      });
      return r.join("\n") + (t.requiresubmissionstatement ? "\n\nBeim Bestätigen muss aceptar_declaracion=true übergeben werden (die Erklärung muss ausdrücklich angenommen werden)." : "") + pie(codigo);
    },
  );

  herramienta(
    "preparar_borrado_entrega",
    "SCHRITT 1 von 2, um deine Abgabe zu einer Aufgabe zu LÖSCHEN (Dateien und Text). Prüft nur; liefert eine Zusammenfassung und einen Code für `confirmar`.",
    { tarea: z.string(), curso: z.string().optional() },
    async ({ tarea, curso }) => {
      const t = await resolverTarea(tarea, curso);
      const a = await analizarTarea(moodle(), t);
      const bloqueos = [...a.bloqueos];
      if (a.status === "new" && !a.archivosActuales.length && !htmlATexto(a.textoActual).trim()) bloqueos.push("Es gibt keine Abgabe zum Löschen.");
      const avisos = [...a.avisos.filter((x) => !/Entwürfe|Versuche:|GRUPPENABGABE|Zeitbegrenzung/.test(x))];
      const ahora = Date.now() / 1000;
      if (t.cutoffdate && t.cutoffdate > ahora) avisos.push(`Wenn du sie löschst, kannst du nur noch bis zu diesem Zeitpunkt neu abgeben: ${fecha(t.cutoffdate)}.`);
      if (t.duedate && t.duedate < ahora) avisos.push("⚠ Das Fälligkeitsdatum ist vorbei: Wenn du erneut abgibst, gilt das als VERSPÄTET.");
      if (a.grupal) avisos.push("👥 Die Abgabe deiner GANZEN Gruppe wird gelöscht.");
      const r = [
        `# Abgabe löschen: ${t.name}`,
        `Kurs: ${t.curso}`,
        `Aktueller Status: ${a.estado}`,
        ...lineas("Gelöscht wird:", [
          ...a.archivosActuales.map((f) => `${f.filename} (${bytes(f.filesize ?? 0)})`),
          ...(htmlATexto(a.textoActual).trim() ? ["der Online-Text"] : []),
        ]),
        ...lineas("⚠ Hinweise:", avisos),
        "\nDiese Aktion lässt sich in Moodle NICHT rückgängig machen.",
      ];
      if (bloqueos.length) return [...r, ...lineas("⛔ Nicht möglich:", bloqueos), "\nEs wurde kein Bestätigungscode erzeugt."].join("\n");
      const codigo = confirmaciones.crear({ tipo: "borrar_entrega", assignid: t.id, nombre: t.name });
      return r.join("\n") + pie(codigo);
    },
  );

  // ---------------- Mitteilungen

  async function resolverDestinatario(destinatario) {
    const m = moodle();
    const { userid } = await m.sitio();
    const d = String(destinatario).trim();
    if (/^(ich|mich|mir|mich selbst|mir selbst|yo|mi|mí|me|self|a mi mismo|a mí mismo)$/i.test(d)) {
      const c = await m.llamar("core_message_get_self_conversation", { userid });
      return { conversacion: c.id, nombre: "dich selbst (persönliche Notizen)", propio: true };
    }
    const convs = await m.conversaciones(50);
    // Anonymer Modus: Man kann jemandem unter dem Alias schreiben.
    const porAlias = resolverAlias(d);
    if (porAlias) {
      const c = convs.find((cv) => cv.members.some((x) => x.id === porAlias.id) && cv.members.length <= 2);
      return c ? { conversacion: c.id, nombre: porAlias.fullname } : { usuario: porAlias.id, nombre: porAlias.fullname };
    }
    if (/^\d+$/.test(d)) {
      const c = convs.find((c) => c.id === Number(d));
      if (c) return { conversacion: c.id, nombre: c.name || c.members.filter((x) => x.id !== userid).map((x) => x.fullname).join(", ") };
    }
    const q = normalizar(d);
    const enConv = convs.flatMap((c) => c.members.filter((x) => x.id !== userid && normalizar(x.fullname).includes(q)).map((x) => ({ ...x, conv: c.id })));
    const unicos = [...new Map(enConv.map((x) => [x.id, x])).values()];
    if (unicos.length === 1) return { conversacion: unicos[0].conv, usuario: unicos[0].id, nombre: unicos[0].fullname };
    const r = await m.llamar("core_message_message_search_users", { userid, search: d, limitfrom: 0, limitnum: 10 });
    const todos = [...(r.contacts ?? []), ...(r.noncontacts ?? [])];
    if (todos.length === 1) return { usuario: todos[0].id, nombre: todos[0].fullname };
    if (!todos.length && !unicos.length) throw new MoodleError(`Nicht gefunden: „${d}“. Nutze einen Teil des Namens, wie er in Moodle steht.`);
    const lista = (unicos.length > 1 ? unicos : todos).map((x) => `- ${x.fullname} (ID ${x.id})`).join("\n");
    throw new MoodleError(`„${d}“ passt auf mehrere Personen:\n${lista}\nGib den Namen genauer an.`);
  }

  herramienta(
    "preparar_mensaje",
    "SCHRITT 1 von 2, um eine private Moodle-Mitteilung zu senden. Empfänger/in: „ich“ (deine persönlichen Notizen), eine Unterhaltungs-ID oder ein Teil des Namens. Prüft nur; liefert Vorschau und Code.",
    { destinatario: z.string(), texto: z.string().min(1).max(4000) },
    async ({ destinatario, texto }) => {
      const d = await resolverDestinatario(destinatario);
      const codigo = confirmaciones.crear({ tipo: "mensaje", ...d, texto });
      return [
        "# Mitteilung senden",
        `An: ${d.nombre}`,
        `Text:\n${texto}`,
        ...(d.propio ? [] : ["\n⚠ Die empfangende Person bekommt eine Benachrichtigung (und eventuell eine E-Mail). Eine gesendete Mitteilung lässt sich bei ihr nicht zurückholen."]),
      ].join("\n") + pie(codigo);
    },
  );

  // ---------------- Foren

  async function postInfo(postid) {
    const r = await moodle().llamar("mod_forum_get_discussion_post", { postid });
    return r.post;
  }

  herramienta(
    "preparar_publicacion_foro",
    "SCHRITT 1 von 2, um in einem Forum zu schreiben: auf eine Diskussion antworten (discusion oder responder_a) oder eine neue eröffnen (foro). Prüft nur; liefert Vorschau und Code.",
    {
      discusion: z.number().int().optional().describe("ID der Diskussion, auf die geantwortet wird (antwortet auf den ersten Beitrag)"),
      responder_a: z.number().int().optional().describe("ID eines bestimmten Beitrags, auf den geantwortet wird"),
      foro: z.number().int().optional().describe("ID des Forums, in dem eine neue Diskussion eröffnet wird"),
      asunto: z.string().optional(),
      texto: z.string().min(1),
    },
    async ({ discusion, responder_a, foro, asunto, texto }) => {
      const m = moodle();
      if ([discusion, responder_a, foro].filter((x) => x !== undefined).length !== 1) throw new MoodleError("Gib nur eines an: discusion, responder_a oder foro.");
      if (foro !== undefined) {
        const f = (await m.foros()).find((x) => x.id === foro);
        if (!f) throw new MoodleError(`Forum nicht gefunden: ${foro} (in deinen Kursen).`);
        const puede = await m.llamar("mod_forum_can_add_discussion", { forumid: foro });
        if (!puede.status) return `⛔ Du kannst keine Diskussion eröffnen in „${f.name}“.`;
        if (!asunto) throw new MoodleError("Eine neue Diskussion braucht einen Betreff (asunto).");
        const codigo = confirmaciones.crear({ tipo: "foro_nueva", foro, asunto, texto, nombre: f.name });
        return [`# Neue Diskussion in „${f.name}“`, `Betreff: ${asunto}`, `Text:\n${texto}`, "\n⚠ Alle, die das Forum abonniert haben (normalerweise der ganze Kurs), bekommen eine Benachrichtigung."].join("\n") + pie(codigo);
      }
      let padre;
      if (responder_a !== undefined) padre = await postInfo(responder_a);
      else {
        const r = await m.llamar("mod_forum_get_discussion_posts", { discussionid: discusion, sortby: "created", sortdirection: "ASC" });
        padre = r.posts.find((p) => !p.parentid) ?? r.posts[0];
      }
      if (!padre) throw new MoodleError("Der Beitrag, auf den du antworten willst, wurde nicht gefunden.");
      if (padre.capabilities && padre.capabilities.reply === false) return "⛔ Du kannst in dieser Diskussion nicht antworten (geschlossen, gesperrt oder keine Berechtigung).";
      const asuntoFinal = asunto ?? (padre.subject?.startsWith("Re:") ? padre.subject : `Re: ${padre.subject}`);
      const codigo = confirmaciones.crear({ tipo: "foro_respuesta", discusion: padre.discussionid ?? discusion, postid: padre.id, asunto: asuntoFinal, texto, nombre: padre.subject });
      return [
        `# Im Forum antworten`,
        `An: „${padre.subject}“ von ${padre.author?.fullname ?? "?"}`,
        `Betreff: ${asuntoFinal}`,
        `Text:\n${texto}`,
        "\n⚠ Die Antwort ist für den Kurs sichtbar. Bearbeiten oder löschen kannst du sie normalerweise nur 30 Minuten lang.",
      ].join("\n") + pie(codigo);
    },
  );

  herramienta(
    "preparar_edicion_foro",
    "SCHRITT 1 von 2, um einen eigenen Forumsbeitrag zu bearbeiten. Prüft nur die Berechtigung; liefert Vorschau und Code.",
    { mensaje: z.number().int().describe("ID des Beitrags (Post)"), texto: z.string().min(1), asunto: z.string().optional() },
    async ({ mensaje, texto, asunto }) => {
      const p = await postInfo(mensaje);
      if (!p.capabilities?.edit) return "⛔ Du kannst diesen Beitrag nicht bearbeiten (er ist nicht von dir oder die Bearbeitungszeit ist vorbei).";
      const codigo = confirmaciones.crear({ tipo: "foro_editar", discusion: p.discussionid, postid: p.id, asunto: asunto ?? p.subject, texto, nombre: p.subject });
      return [
        `# Beitrag bearbeiten „${p.subject}“`,
        `Aktueller Text:\n${htmlATexto(p.message).slice(0, 500)}`,
        `\nNeuer Text:\n${texto}`,
      ].join("\n") + pie(codigo);
    },
  );

  herramienta(
    "preparar_borrado_foro",
    "SCHRITT 1 von 2, um einen eigenen Forumsbeitrag zu löschen. Ist es der erste Beitrag, wird die ganze Diskussion gelöscht. Prüft nur; liefert einen Code.",
    { mensaje: z.number().int().describe("ID des Beitrags (Post)") },
    async ({ mensaje }) => {
      const p = await postInfo(mensaje);
      if (!p.capabilities?.delete) return "⛔ Du kannst diesen Beitrag nicht löschen (er ist nicht von dir, hat Antworten oder die erlaubte Zeit ist vorbei).";
      const inicial = !p.parentid;
      const codigo = confirmaciones.crear({ tipo: "foro_borrar", discusion: inicial ? null : p.discussionid, postid: p.id, nombre: p.subject });
      return [
        `# Beitrag löschen „${p.subject}“`,
        htmlATexto(p.message).slice(0, 300),
        inicial ? "\n⚠ Es ist der ERSTE Beitrag: Die ganze Diskussion mit allen Antworten wird gelöscht." : "",
        "\nDas lässt sich nicht rückgängig machen.",
      ].join("\n") + pie(codigo);
    },
  );

  // ---------------- confirmar

  herramienta(
    "confirmar",
    "SCHRITT 2: Führt eine mit preparar_* vorbereitete Aktion aus. NUR verwenden, wenn die Zusammenfassung ausdrücklich freigegeben wurde. Prüft vor dem Ausführen alles noch einmal.",
    {
      codigo: z.string().describe("Von preparar_* gelieferter Code"),
      aceptar_declaracion: z.boolean().optional().describe("Nur, wenn die Aufgabe eine Eigenständigkeitserklärung verlangt und sie ausdrücklich angenommen wurde"),
    },
    async ({ codigo, aceptar_declaracion }) => {
      const acc = confirmaciones.tomar(codigo);
      const m = moodle();
      try {
        const res = await ejecutar(m, acc, { aceptar_declaracion, resolverTarea });
        await registrar({ accion: acc.tipo, objetivo: acc.nombre, resultado: "ok", detalle: res.detalle });
        if (!RESULTADOS[acc.tipo]) return res.texto;
        // Ergebnis-Widget: was getan wurde und der Link, um es in Moodle zu prüfen.
        return {
          texto: res.texto,
          datos: {
            titulo: RESULTADOS[acc.tipo][0],
            nombre: acc.nombre ?? null,
            detalle: res.texto.replace(/^✔\s*/, "").split("\n").filter((l) => !/^Prüfe sie hier:/.test(l)),
            enlace: res.enlace ?? null,
            boton: RESULTADOS[acc.tipo][1],
          },
        };
      } catch (e) {
        await registrar({ accion: acc.tipo, objetivo: acc.nombre, resultado: "error", error: e.message }).catch(() => {});
        throw e;
      } finally {
        // Nach jedem Schreibversuch in Moodle ist alles Zwischengespeicherte wertlos: Es wird neu und live abgefragt.
        m.limpiarCache();
      }
    },
    { ui: "resultado" },
  );

  herramienta(
    "historial_acciones",
    "Zeigt die letzten ausgeführten Schreibaktionen (Abgaben, Mitteilungen, Foren) von diesem Gerät.",
    { limite: z.number().int().min(1).max(100).default(20) },
    async ({ limite = 20 }) => {
      let txt;
      try {
        txt = await readFile(rutaHistorial(), "utf8");
      } catch {
        return "Noch keine Aktionen im Verlauf.";
      }
      const filas = txt.trim().split("\n").filter(Boolean).slice(-limite).reverse().map((l) => JSON.parse(l));
      return filas.map((f) => `- ${f.fecha} · ${f.accion} · ${f.objetivo ?? ""} · ${f.resultado}${f.error ? ` (${f.error})` : ""}`).join("\n");
    },
  );

  return confirmaciones;
}

// ------------------------------------------------------------------ Ausführung

export async function ejecutar(m, acc, { aceptar_declaracion, resolverTarea } = {}) {
  switch (acc.tipo) {
    case "entrega":
      return ejecutarEntrega(m, acc, { aceptar_declaracion, resolverTarea });
    case "borrar_entrega": {
      const t = await resolverTarea(String(acc.assignid));
      const a = await analizarTarea(m, t);
      if (a.bloqueos.length) throw new MoodleError(`Abgebrochen, die Lage hat sich geändert: ${a.bloqueos.join(" ")}`);
      const { userid } = await m.sitio();
      const r = await m.llamar("mod_assign_remove_submission", { userid, assignid: acc.assignid });
      if (r.status === false || r.warnings?.length) throw new MoodleError(`Moodle hat die Abgabe nicht gelöscht: ${r.warnings?.map((w) => w.message).join("; ") || "ohne Angabe"}`);
      m.limpiarCache();
      const despues = await analizarTarea(m, t);
      return { texto: `✔ Abgabe gelöscht bei „${acc.nombre}“. Status jetzt: ${despues.estado}.`, detalle: { assignid: acc.assignid }, enlace: `${m.url}/mod/assign/view.php?id=${t.cmid}` };
    }
    case "quiz_iniciar":
    case "quiz_enviar":
      return ejecutarRestringido(m, acc);
    case "asistencia":
      return ejecutarAsistencia(m, acc);
    case "mensaje": {
      let r;
      if (acc.conversacion) r = await m.llamar("core_message_send_messages_to_conversation", { conversationid: acc.conversacion, messages: [{ text: acc.texto, textformat: 2 }] });
      else r = await m.llamar("core_message_send_instant_messages", { messages: [{ touserid: acc.usuario, text: acc.texto, textformat: 2 }] });
      const enviado = Array.isArray(r) ? r[0] : r;
      if (enviado?.errormessage || enviado?.msgid === -1) throw new MoodleError(`Moodle hat die Mitteilung abgelehnt: ${enviado.errormessage}`);
      const enlace = acc.conversacion ? `${m.url}/message/index.php?convid=${acc.conversacion}` : acc.usuario ? `${m.url}/message/index.php?id=${acc.usuario}` : `${m.url}/message/index.php`;
      return { texto: `✔ Mitteilung gesendet an ${acc.nombre}.`, detalle: { conversacion: acc.conversacion, usuario: acc.usuario, msgid: enviado?.id ?? enviado?.msgid }, enlace };
    }
    case "foro_respuesta": {
      const r = await m.llamar("mod_forum_add_discussion_post", { postid: acc.postid, subject: acc.asunto, message: acc.texto, messageformat: 2 });
      return { texto: `✔ Antwort veröffentlicht (ID ${r.postid}).`, detalle: { postid: r.postid }, enlace: acc.discusion ? `${m.url}/mod/forum/discuss.php?d=${acc.discusion}#p${r.postid}` : null };
    }
    case "foro_nueva": {
      const r = await m.llamar("mod_forum_add_discussion", { forumid: acc.foro, subject: acc.asunto, message: acc.texto, messageformat: 2 });
      return { texto: `✔ Diskussion erstellt (ID ${r.discussionid}).`, detalle: { discussionid: r.discussionid }, enlace: `${m.url}/mod/forum/discuss.php?d=${r.discussionid}` };
    }
    case "foro_editar": {
      const r = await m.llamar("mod_forum_update_discussion_post", { postid: acc.postid, subject: acc.asunto, message: acc.texto, messageformat: 2 });
      if (!r.status) throw new MoodleError(`Moodle hat den Beitrag nicht bearbeitet: ${r.warnings?.map((w) => w.message).join("; ") || "ohne Angabe"}`);
      return { texto: "✔ Beitrag bearbeitet.", detalle: { postid: acc.postid }, enlace: acc.discusion ? `${m.url}/mod/forum/discuss.php?d=${acc.discusion}#p${acc.postid}` : null };
    }
    case "foro_borrar": {
      const r = await m.llamar("mod_forum_delete_post", { postid: acc.postid });
      if (!r.status) throw new MoodleError(`Moodle hat den Beitrag nicht gelöscht: ${r.warnings?.map((w) => w.message).join("; ") || "ohne Angabe"}`);
      return { texto: "✔ Beitrag gelöscht.", detalle: { postid: acc.postid }, enlace: acc.discusion ? `${m.url}/mod/forum/discuss.php?d=${acc.discusion}` : null };
    }
    default:
      throw new MoodleError(`Unbekannte Aktion: ${acc.tipo}`);
  }
}

async function ejecutarEntrega(m, acc, { aceptar_declaracion, resolverTarea }) {
  if (acc.requiereDeclaracion && !aceptar_declaracion)
    throw new MoodleError("Diese Aufgabe verlangt die Zustimmung zur Eigenständigkeitserklärung: Rufe confirmar erneut mit aceptar_declaracion=true auf, wenn sie ausdrücklich angenommen wird. (Der Code ist verbraucht: Bereite die Abgabe erneut vor.)");

  // 1. Mit frischen Daten erneut prüfen: Hat sich seit preparar_entrega etwas geändert, wird abgebrochen.
  m.limpiarCache();
  const t = await resolverTarea(String(acc.assignid));
  const a = await analizarTarea(m, t);
  const nuevos = await reunirArchivos(m, acc);
  const v = validarContenido(a, { archivosNuevos: nuevos, modo: acc.modo, texto: acc.texto });
  const bloqueos = [...a.bloqueos, ...v.problemas];
  if (bloqueos.length) throw new MoodleError(`Abgebrochen, es wurde nichts gesendet: ${bloqueos.join(" ")}`);

  // 2. Aufgaben mit Zeitbegrenzung: Der Versuch muss gestartet werden.
  if ((t.timelimit || a.la.timelimit) && !a.sub?.timestarted) {
    const r = await m.llamar("mod_assign_start_submission", { assignid: t.id });
    if (r.warnings?.length) throw new MoodleError(`Der Versuch ließ sich nicht starten: ${r.warnings.map((w) => w.message).join("; ")}`);
  }

  // 3. Dateien in den privaten Entwurfsbereich laden. Moodle ersetzt alle Dateien der Abgabe durch die
  //    des Entwurfs; bei „agregar“ (oder wenn sich nur der Text ändert) werden die aktuellen daher neu hochgeladen.
  const plugindata = {};
  if (a.archivosOn) {
    const conservar = acc.modo === "agregar" || !nuevos.length ? a.archivosActuales : [];
    const subir = [];
    for (const f of conservar) subir.push({ nombre: f.filename, datos: await m.bajar(f.fileurl) });
    for (const f of nuevos) subir.push({ nombre: f.nombre, datos: await f.obtener() });
    const itemid = subir.length
      ? await m.subirBorrador(subir)
      : (await m.llamar("core_files_get_unused_draft_itemid", {})).itemid;
    plugindata.files_filemanager = itemid;
  }
  if (a.textoOn) {
    const { itemid } = await m.llamar("core_files_get_unused_draft_itemid", {});
    plugindata.onlinetext_editor = { text: acc.texto !== undefined ? acc.texto : a.textoActual, format: 1, itemid };
  }

  // 4. Abgabe speichern.
  const avisosGuardar = await m.llamar("mod_assign_save_submission", { assignmentid: t.id, plugindata });
  if (Array.isArray(avisosGuardar) && avisosGuardar.length) throw new MoodleError(`Moodle hat die Abgabe nicht gespeichert: ${avisosGuardar.map((w) => w.message ?? w.item).join("; ")}`);

  // 5. Bei Aufgaben mit Entwürfen zur Bewertung abgeben, wenn gewünscht.
  if (acc.enviar) {
    const w = await m.llamar("mod_assign_submit_for_grading", { assignmentid: t.id, acceptsubmissionstatement: !!aceptar_declaracion });
    if (Array.isArray(w) && w.length) throw new MoodleError(`Als Entwurf gespeichert, aber die Abgabe zur Bewertung hat nicht geklappt: ${w.map((x) => x.message ?? x.item).join("; ")}`);
  }

  // 6. Prüfen, was in Moodle angekommen ist.
  m.limpiarCache();
  const despues = await analizarTarea(m, t);
  const archivos = despues.archivosActuales.map((f) => f.filename).join(", ") || "keine";
  return {
    texto: `✔ Abgabe gespeichert bei „${t.name}“.\nStatus jetzt: ${despues.estado}\nDateien in Moodle: ${archivos}\nPrüfe sie hier: ${m.url}/mod/assign/view.php?id=${t.cmid}`,
    detalle: { assignid: t.id, estado: despues.status, archivos: despues.archivosActuales.map((f) => f.filename) },
    enlace: `${m.url}/mod/assign/view.php?id=${t.cmid}`,
  };
}
