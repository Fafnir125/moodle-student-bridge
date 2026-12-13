// Kleiner Client für die REST-API von Moodle mit dem Token der mobilen App
// (Dienst „moodle_mobile_app“). Braucht keine Adminrechte:
// Alle nutzen ihr eigenes Token.

import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { strFromU8, unzipSync } from "fflate";
import { limitador } from "./paralelo.js";
import { limpiarSecretos, motivoFuncionNoPermitida } from "./seguridad.js";

/** Höchstens so viele Abfragen gleichzeitig pro Konto: schnell, ohne den Server der Hochschule zu überlasten. */
const MAX_SIMULTANEAS = 10;

// Zuletzt gelesene Dateien im Arbeitsspeicher (für „lies Seiten 6-10“ ohne erneutes Herunterladen).
const ARCHIVOS_TTL_MS = 10 * 60_000;
const ARCHIVOS_MAX_BYTES = 40 * 1048576;

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Lädt Variablen aus einer .env (Arbeitsordner oder Projektordner), ohne vorhandene zu überschreiben. */
export function cargarEnv() {
  for (const ruta of [join(process.cwd(), ".env"), join(RAIZ, ".env")]) {
    if (!existsSync(ruta)) continue;
    for (const linea of readFileSync(ruta, "utf8").split(/\r?\n/)) {
      const m = linea.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m || process.env[m[1]] !== undefined) continue;
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}

export class MoodleError extends Error {
  constructor(mensaje, codigo) {
    super(mensaje);
    this.codigo = codigo;
  }
}

/** Wandelt ein verschachteltes Objekt ins Formularformat von Moodle um: a[0][b]=1 */
export function aplanar(obj, prefijo = "", salida = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const clave = prefijo ? `${prefijo}[${k}]` : k;
    if (typeof v === "object") aplanar(v, clave, salida);
    else salida.append(clave, typeof v === "boolean" ? (v ? "1" : "0") : String(v));
  }
  return salida;
}

export class Moodle {
  /** @param escritura  ist es false, wird jede Funktion, die Moodle verändert, vor dem Senden abgelehnt. */
  constructor({ url, token, escritura = false, restringido = false }) {
    if (!url || !token) {
      throw new MoodleError(
        "Es fehlen MOODLE_URL und/oder MOODLE_TOKEN. Trage sie in die .env oder in die Umgebungsvariablen des MCP ein.",
        "config",
      );
    }
    this.url = url.replace(/\/+$/, "");
    this.token = token;
    this.escritura = !!escritura;
    this.restringido = !!restringido;
    this._sitio = null;
    this._sitioEnCurso = null;
    this._cache = new Map();
    this._enCurso = new Map(); // gleiche Abfrage läuft schon → Ergebnis teilen
    this._archivos = new Map();
    this._turno = limitador(MAX_SIMULTANEAS);
  }

  async llamar(funcion, params = {}) {
    const motivo = motivoFuncionNoPermitida(funcion, { escritura: this.escritura, restringido: this.restringido, params });
    if (motivo) throw new MoodleError(`Aus Sicherheitsgründen gesperrt: ${motivo}`, "no_permitida");
    const cuerpo = aplanar({ ...params, wstoken: this.token, wsfunction: funcion, moodlewsrestformat: "json" });
    const datos = await this._turno(async () => {
      const res = await fetch(`${this.url}/webservice/rest/server.php`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: cuerpo,
      });
      if (!res.ok) throw new MoodleError(`HTTP ${res.status} beim Aufruf von ${funcion}`, "http");
      return res.json();
    });
    if (datos && typeof datos === "object" && "exception" in datos) {
      const e = new MoodleError(limpiarSecretos(`${funcion}: ${datos.message} (${datos.errorcode})`, [this.token]), datos.errorcode);
      e.funcion = funcion;
      throw e;
    }
    return datos;
  }

  /**
   * Wie llamar(), merkt sich das Ergebnis aber einige Minuten im Arbeitsspeicher und pro Konto (jedes Token hat
   * seine eigene Instanz). Nur für Daten, die sich selten ändern: Kurse, Kursaufbau, Foren, Definition von
   * Aufgaben und Tests, Teilnehmer/innen und Gruppen. Noten, Abgaben, Mitteilungen und Benachrichtigungen
   * werden immer live abgefragt. Wird nach jeder Schreibaktion geleert. Läuft dieselbe Abfrage gerade schon,
   * wird auf ihr Ergebnis gewartet, statt sie ein zweites Mal zu senden.
   */
  async llamarCache(funcion, params = {}, ttlMs = 5 * 60_000) {
    const clave = funcion + JSON.stringify(params);
    const hit = this._cache.get(clave);
    if (hit && hit.expira > Date.now()) return hit.valor;
    const pendiente = this._enCurso.get(clave);
    if (pendiente) return pendiente;
    const enCurso = this._enCurso; // nach limpiarCache() ist es eine andere Map: ein altes Ergebnis wird dann nicht gespeichert
    const promesa = this.llamar(funcion, params)
      .then((valor) => {
        if (this._enCurso === enCurso) this._cache.set(clave, { valor, expira: Date.now() + ttlMs });
        return valor;
      })
      .finally(() => enCurso.delete(clave));
    enCurso.set(clave, promesa);
    return promesa;
  }

  limpiarCache() {
    this._cache.clear();
    this._enCurso = new Map();
    this._archivos.clear();
  }

  async sitio() {
    if (this._sitio) return this._sitio;
    this._sitioEnCurso ??= this.llamar("core_webservice_get_site_info")
      .then((s) => (this._sitio = s))
      .finally(() => (this._sitioEnCurso = null));
    return this._sitioEnCurso;
  }

  async cursos() {
    const { userid } = await this.sitio();
    return this.llamarCache("core_enrol_get_users_courses", { userid });
  }

  /** Alle Aufgaben (mod_assign) der angegebenen oder aller Kurse. */
  async tareas(cursoIds) {
    const ids = cursoIds?.length ? cursoIds : (await this.cursos()).map((c) => c.id);
    const r = await this.llamarCache("mod_assign_get_assignments", { courseids: ids });
    return r.courses.flatMap((c) =>
      c.assignments.map((a) => ({ ...a, curso: c.fullname, cursoCorto: c.shortname, cursoId: c.id })),
    );
  }

  /** Aktivitäten mit Datum (Aufgaben, Tests, Foren …) zwischen jetzt-atras und jetzt+adelante (Sekunden). */
  async vencimientos({ adelante = 14 * 86400, atras = 0 } = {}) {
    const ahora = Math.floor(Date.now() / 1000);
    // Moodle liefert höchstens 50 Termine pro Abfrage: weiterblättern, damit keine Frist verloren geht.
    const eventos = [];
    for (let pagina = 0; pagina < 10; pagina++) {
      const r = await this.llamar("core_calendar_get_action_events_by_timesort", {
        timesortfrom: ahora - atras,
        timesortto: ahora + adelante,
        limitnum: 50,
        ...(eventos.length ? { aftereventid: eventos.at(-1).id } : {}),
      });
      const nuevos = r.events.filter((e) => e.id === undefined || !eventos.some((x) => x.id === e.id));
      eventos.push(...nuevos);
      if (r.events.length < 50 || !nuevos.length || nuevos.at(-1).id === undefined) break;
    }
    return eventos;
  }

  /** Benachrichtigungen der Glocke (neueste zuerst). Markiert sie nicht als gelesen. */
  async notificaciones(limite = 20) {
    const { userid } = await this.sitio();
    return this.llamar("message_popup_get_popup_notifications", { useridto: userid, newestfirst: 1, limit: limite, offset: 0 });
  }

  /** Unterhaltungen mit ihrer letzten Nachricht. */
  async conversaciones(limite = 10) {
    const { userid } = await this.sitio();
    const r = await this.llamar("core_message_get_conversations", { userid, limitnum: limite });
    return r.conversations;
  }

  async foros(cursoIds) {
    const ids = cursoIds?.length ? cursoIds : (await this.cursos()).map((c) => c.id);
    return this.llamarCache("mod_forum_get_forums_by_courses", { courseids: ids });
  }

  /** Diskussionen der angegebenen Foren, die seit `desde` (Zeitstempel) erstellt oder geändert wurden. */
  async discusiones(foros, { desde = 0, porForo = 10 } = {}) {
    const cursos = new Map((await this.cursos()).map((c) => [c.id, c]));
    const listas = await Promise.all(
      foros
        .filter((f) => f.numdiscussions !== 0)
        .map(async (f) => {
          const r = await this.llamar("mod_forum_get_forum_discussions", { forumid: f.id, sortorder: 1, page: 0, perpage: porForo });
          return r.discussions
            .filter((d) => Math.max(d.created ?? 0, d.timemodified ?? 0) >= desde)
            .map((d) => ({ ...d, foro: f.name, foroTipo: f.type, curso: cursos.get(f.course)?.fullname ?? `Kurs ${f.course}` }));
        }),
    );
    return listas.flat().sort((a, b) => Math.max(b.created, b.timemodified) - Math.max(a.created, a.timemodified));
  }

  async cuestionarios(cursoIds) {
    const ids = cursoIds?.length ? cursoIds : (await this.cursos()).map((c) => c.id);
    const cursos = new Map((await this.cursos()).map((c) => [c.id, c]));
    const r = await this.llamarCache("mod_quiz_get_quizzes_by_courses", { courseids: ids });
    return r.quizzes.map((q) => ({ ...q, curso: cursos.get(q.course)?.fullname ?? `Kurs ${q.course}` }));
  }

  /** Versuche und beste Note eines Tests (scheitert ein Aufruf, kommt zurück, was geklappt hat). */
  async estadoCuestionario(quizid) {
    const [intentos, mejor] = await Promise.all([
      this.llamar("mod_quiz_get_user_quiz_attempts", { quizid, status: "all" }).then((r) => r.attempts).catch(() => null),
      this.llamar("mod_quiz_get_user_best_grade", { quizid }).catch(() => null),
    ]);
    return { intentos, mejor };
  }

  /** Teilnehmer/innen eines Kurses (wahlweise einer Gruppe). Studierende dürfen nur ihre eigenen Gruppen abfragen. */
  async participantes(courseid, groupid) {
    const options = [{ name: "userfields", value: "id,fullname,firstname,lastname,email,lastcourseaccess,roles,groups" }];
    if (groupid) options.push({ name: "groupid", value: groupid });
    return this.llamarCache("core_enrol_get_enrolled_users", { courseid, options });
  }

  /** Meine Gruppen in einem Kurs. */
  async misGrupos(courseid) {
    const { userid } = await this.sitio();
    const r = await this.llamarCache("core_group_get_course_user_groups", { courseid, userid });
    return r.groups;
  }

  /** Namen aller sichtbaren Gruppen des Kurses (ohne Mitglieder). */
  async gruposDelCurso(courseid) {
    const r = await this.llamarCache("core_group_get_groups_for_selector", { courseid }).catch(() => ({ groups: [] }));
    return r.groups.filter((g) => Number(g.id) > 0).map((g) => ({ id: Number(g.id), name: g.name }));
  }

  /** Seite der Aufgabe in Moodle im Modus „Abgabe hinzufügen/bearbeiten“: Dort wird die Datei hochgeladen. */
  enlaceEntrega(cmid) {
    return `${this.url}/mod/assign/view.php?id=${cmid}&action=editsubmission`;
  }

  /** Datei-URL mit Token (pluginfile → webservice/pluginfile). */
  urlArchivo(fileurl) {
    const u = new URL(fileurl.replace("/pluginfile.php", "/webservice/pluginfile.php").replace("/webservice/webservice/", "/webservice/"));
    // Das Token geht nur an dieses Moodle: nie an einen externen Link (URL-Module, Links in Texten …).
    if (u.origin !== new URL(this.url).origin || !u.pathname.includes("/pluginfile.php"))
      throw new MoodleError("Aus Sicherheitsgründen gesperrt: Es werden nur Dateien des eigenen Moodle heruntergeladen.", "no_permitida");
    u.searchParams.set("token", this.token);
    return u;
  }

  /** Mobile Ansicht eines Plugins (dieselbe wie in der offiziellen App). Geschlossene Liste in seguridad.js. */
  async contenidoMovil(component, method, args = {}) {
    return this.llamar("tool_mobile_get_content", {
      component,
      method,
      args: Object.entries(args).map(([name, value]) => ({ name, value: String(value) })),
    });
  }

  /** Eigene Dateien („Meine Dateien“ in Moodle), auch aus Unterordnern. */
  async archivosPrivados(ruta = "/", profundidad = 0) {
    const { userid } = await this.sitio();
    const r = await this.llamar("core_files_get_files", {
      contextid: -1, component: "user", filearea: "private", itemid: 0, filepath: ruta, filename: "", contextlevel: "user", instanceid: userid,
    });
    const salida = [];
    for (const f of r.files ?? []) {
      if (f.isdir) {
        if (profundidad < 3 && f.filepath !== ruta) salida.push(...(await this.archivosPrivados(f.filepath, profundidad + 1)));
      } else salida.push({ ...f, fileurl: f.url, ruta: `${f.filepath}${f.filename}` });
    }
    return salida;
  }

  /** Abschnitte und Module eines Kurses (zwischengespeichert). */
  async contenidosCurso(courseid) {
    return this.llamarCache("core_course_get_contents", { courseid });
  }

  /** Lädt eine Moodle-Datei in den Arbeitsspeicher (ohne sie auf der Festplatte zu speichern). */
  async bajar(fileurl) {
    return (await this._bajar(fileurl)).datos;
  }

  /** Wie bajar(), behält die zuletzt gelesenen Dateien aber kurz im Arbeitsspeicher (10 min, höchstens 40 MB). */
  async bajarReciente(fileurl) {
    const ahora = Date.now();
    for (const [k, a] of this._archivos) if (a.expira <= ahora) this._archivos.delete(k);
    const previo = this._archivos.get(fileurl);
    if (previo) return previo;
    const archivo = { ...(await this._bajar(fileurl)), expira: ahora + ARCHIVOS_TTL_MS };
    if (archivo.datos.length <= ARCHIVOS_MAX_BYTES) {
      this._archivos.set(fileurl, archivo);
      let total = [...this._archivos.values()].reduce((s, a) => s + a.datos.length, 0);
      for (const [k, a] of this._archivos) {
        if (total <= ARCHIVOS_MAX_BYTES) break;
        this._archivos.delete(k); // die ältesten zuerst
        total -= a.datos.length;
      }
    }
    return archivo;
  }

  async _bajar(fileurl) {
    const res = await fetch(this.urlArchivo(fileurl));
    if (!res.ok) throw new MoodleError(`HTTP ${res.status} beim Herunterladen der Datei`, "http");
    if ((res.headers.get("content-type") ?? "").includes("application/json")) {
      const err = await res.json();
      throw new MoodleError(`Herunterladen fehlgeschlagen: ${err.error ?? err.message ?? JSON.stringify(err)}`, err.errorcode);
    }
    return { datos: Buffer.from(await res.arrayBuffer()), tipo: res.headers.get("content-type") ?? "" };
  }

  /**
   * Lädt Dateien in den privaten Entwurfsbereich des Kontos (niemand sonst sieht ihn).
   * Liefert die itemid des Entwurfs, die danach an eine Abgabe oder einen Beitrag angehängt wird.
   */
  async subirBorrador(archivos, itemid = 0) {
    if (!this.escritura) throw new MoodleError("Aus Sicherheitsgründen gesperrt: Das Hochladen von Dateien erfordert den Schreibmodus.", "no_permitida");
    for (const { nombre, datos } of archivos) {
      const form = new FormData();
      form.append("token", this.token);
      form.append("filearea", "draft");
      form.append("itemid", String(itemid));
      form.append("filepath", "/");
      form.append("file_1", new Blob([datos]), nombre);
      const res = await fetch(`${this.url}/webservice/upload.php`, { method: "POST", body: form });
      if (!res.ok) throw new MoodleError(`HTTP ${res.status} beim Hochladen von ${nombre}`, "http");
      const r = await res.json();
      if (!Array.isArray(r) || r.error) throw new MoodleError(`Hochladen fehlgeschlagen: ${nombre}: ${r.error ?? JSON.stringify(r)}`, r.errorcode ?? "upload");
      itemid = r[0].itemid;
    }
    return itemid;
  }

  async descargar(fileurl, nombre) {
    const { datos, tipo } = await this.bajarReciente(fileurl);
    const carpeta = process.env.MOODLE_DESCARGAS || join(homedir(), "Downloads", "moodle-student-bridge");
    await mkdir(carpeta, { recursive: true });
    const archivo = (nombre ?? decodeURIComponent(new URL(fileurl).pathname.split("/").pop() || "archivo"))
      .replace(/[<>:"/\\|?*]/g, "_");
    const ruta = join(carpeta, archivo);
    await writeFile(ruta, datos);
    return { ruta, tipo, datos };
  }
}

// ---------- Hilfen zur Formatierung ----------

const TZ = () => process.env.MOODLE_TZ || undefined;

// Das Erzeugen eines Formatierers ist teuer: Er wird wiederverwendet, solange sich die Zeitzone nicht ändert.
let formato;
let formatoTz;

export function fecha(ts) {
  if (!ts) return "ohne Datum";
  const tz = TZ();
  if (!formato || formatoTz !== tz) {
    formato = new Intl.DateTimeFormat("de", { timeZone: tz, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
    formatoTz = tz;
  }
  return formato.format(ts * 1000);
}

export function faltan(ts) {
  if (!ts) return "";
  const min = Math.round((ts * 1000 - Date.now()) / 60_000);
  const abs = Math.abs(min);
  const txt = abs < 60 ? `${abs} min` : abs < 48 * 60 ? `${Math.round(abs / 60)} h` : `${Math.round(abs / 1440)} ${min < 0 ? "Tagen" : "Tage"}`;
  return min >= 0 ? `noch ${txt}` : `überfällig seit ${txt}`;
}

/** „vor 13 h“, „vor 4 Tagen“, „nie“ */
export function hace(ts, ahora = Date.now() / 1000) {
  if (!ts) return "nie";
  const min = Math.max(0, Math.round((ahora - ts) / 60));
  if (min < 1) return "gerade eben";
  if (min < 60) return `vor ${min} min`;
  if (min < 48 * 60) return `vor ${Math.round(min / 60)} h`;
  return `vor ${Math.round(min / 1440)} Tagen`;
}

const ROLES = {
  editingteacher: "Trainer/in",
  teacher: "Trainer/in ohne Bearbeitungsrecht",
  student: "Student/in",
  manager: "Manager/in",
  guest: "Gast",
};
export const nombreRol = (r) => r.name || ROLES[r.shortname] || r.shortname;
export const esProfesor = (u) => (u.roles ?? []).some((r) => /teacher|manager/.test(r.shortname));

const ENTIDADES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", uuml: "ü", auml: "ä", ouml: "ö", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", szlig: "ß", bdquo: "„", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", sbquo: "‚", euro: "€", sect: "§", times: "×", middot: "·", bull: "•", shy: "", iquest: "¿", iexcl: "¡", ndash: "–", mdash: "—", laquo: "«", raquo: "»", hellip: "…", deg: "°", ordm: "º", ordf: "ª" };

/** HTML → lesbarer Text (Listen, Tabellen und Absätze behalten ihre Grundform). */
export function htmlATexto(html = "") {
  return html
    .replace(/\r/g, "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    // Tabellenzellen in einer Zeile: „a | b | c“
    .replace(/<(td|th)[^>]*>([\s\S]*?)<\/\1>\s*/gi, (_, __, c) => `${c.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()} | `)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<\/(p|div|tr|h[1-6]|ul|ol|table)>/gi, "\n")
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
      if (e[0] === "#") return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      return ENTIDADES[e] ?? m;
    })
    .replace(/ /g, " ")
    .replace(/[ \t]+$/gm, "")
    .replace(/^[ \t]+/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\n\n(- )/g, "\n$1")
    .replace(/\|\n\n(?=[^\n]*\|)/g, "|\n")
    .trim()
    .replace(/(?:^[^\n]*\| *$\n?)+/gm, (b) => `\n${tablaMarkdown(b)}\n\n`)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Kurzer einzeiliger Text (für Listen): ohne die Trennzeilen der Tabellen. */
export function extracto(html, max) {
  return htmlATexto(html).split("\n").filter((l) => !/^\|[\s:|-]+\|$/.test(l)).join(" ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** „a | b |“ (eine Zeile pro Reihe) → Markdown-Tabelle mit Kopfzeile, damit Chat und Widgets sie zeichnen. */
function tablaMarkdown(bloque) {
  const filas = bloque.replace(/\n$/, "").split("\n").map((l) => l.replace(/\| *$/, "").split("|").map((c) => c.trim())).filter((f) => f.some(Boolean));
  if (!filas.length) return "";
  const n = Math.max(...filas.map((f) => f.length));
  const linea = (f) => `| ${Array.from({ length: n }, (_, i) => f[i] ?? "").join(" | ")} |`;
  return [linea(filas[0]), linea(Array(n).fill("---")), ...filas.slice(1).map(linea)].join("\n");
}

/** Text aus .docx oder .pptx (beides ZIP mit XML). Liefert null, wenn es keins von beiden ist. */
export function textoOffice(datos, nombre = "") {
  let zip;
  try {
    zip = unzipSync(new Uint8Array(datos));
  } catch {
    return null;
  }
  // Nur der Inhalt der Text-Tags (w:t, a:t und m:t in Formeln); der Rest des XML
  // (Zeichnungspositionen, Formatvorlagen …) wird ignoriert. Ein Absatz pro Zeile.
  const xmlATexto = (xml, tagTexto, tagParrafo) =>
    xml
      .split(`</${tagParrafo}>`)
      .map((p) =>
        [...p.replace(/<w:tab\/>/g, "<w:t>\t</w:t>").matchAll(new RegExp(`<(?:${tagTexto}|m:t)(?: [^>]*)?>([^<]*)</(?:${tagTexto}|m:t)>`, "g"))]
          .map((m) => m[1])
          .join(""),
      )
      .join("\n")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  const leer = (ruta) => strFromU8(zip[ruta]);

  if (zip["word/document.xml"]) return { tipo: "docx", texto: xmlATexto(leer("word/document.xml"), "w:t", "w:p") };

  const diapositivas = Object.keys(zip)
    .map((r) => r.match(/^ppt\/slides\/slide(\d+)\.xml$/))
    .filter(Boolean)
    .sort((a, b) => a[1] - b[1]);
  if (diapositivas.length) {
    const texto = diapositivas
      .map(([ruta, n]) => {
        const notas = zip[`ppt/notesSlides/notesSlide${n}.xml`] ? xmlATexto(leer(`ppt/notesSlides/notesSlide${n}.xml`), "a:t", "a:p") : "";
        return `--- Folie ${n} ---\n${xmlATexto(leer(ruta), "a:t", "a:p")}${notas ? `\n[Notizen] ${notas}` : ""}`;
      })
      .join("\n\n");
    return { tipo: "pptx", texto };
  }
  if (zip["xl/workbook.xml"]) return { tipo: "xlsx", texto: textoXlsx(zip) };
  return /\.(docx|pptx|xlsx)$/i.test(nombre) ? { tipo: "office", texto: "" } : null;
}

const entidadesXml = (s) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");

/** Excel → Markdown: eine Tabelle pro Blatt (die erste Zeile mit Daten dient als Kopfzeile). */
function textoXlsx(zip, maxFilas = 500) {
  const leer = (r) => (zip[r] ? strFromU8(zip[r]) : "");
  const compartidas = [...leer("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    entidadesXml([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join("")),
  );
  const nombres = [...leer("xl/workbook.xml").matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => entidadesXml(m[1]));
  const hojas = Object.keys(zip)
    .map((r) => r.match(/^xl\/worksheets\/sheet(\d+)\.xml$/))
    .filter(Boolean)
    .sort((a, b) => a[1] - b[1]);
  const col = (ref) => [...ref.replace(/\d+/g, "")].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const celda = (v) => String(v ?? "").replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|").trim();
  return hojas
    .map(([ruta, n], i) => {
      const xml = leer(ruta);
      const todas = [...xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)];
      const filas = todas.slice(0, maxFilas).map((fila) => {
        const celdas = [];
        for (const c of fila[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const ref = c[1].match(/r="([A-Z]+\d+)"/)?.[1];
          const tipo = c[1].match(/t="([^"]+)"/)?.[1];
          const v = c[2]?.match(/<v>([^<]*)<\/v>/)?.[1];
          const inline = c[2]?.match(/<t[^>]*>([^<]*)<\/t>/)?.[1];
          const valor = tipo === "s" ? compartidas[Number(v)] ?? "" : tipo === "inlineStr" ? entidadesXml(inline ?? "") : entidadesXml(v ?? "");
          celdas[ref ? col(ref) : celdas.length] = celda(valor);
        }
        return Array.from(celdas, (x) => x ?? "");
      }).filter((f) => f.some((x) => x));
      const titulo = `## Blatt: ${nombres[i] ?? n}`;
      if (!filas.length) return `${titulo}\n\n(leer)`;
      // Leere Spalten links (Tabellen, die in B oder C beginnen) bringen nichts.
      const desde = Math.min(...filas.map((f) => f.findIndex((x) => x)));
      const ancho = Math.max(...filas.map((f) => f.length)) - desde;
      const linea = (f) => `| ${Array.from({ length: ancho }, (_, j) => f[desde + j] ?? "").join(" | ")} |`;
      const [cab, ...resto] = filas;
      const extra = todas.length > maxFilas ? `\n\n[Nur die ersten ${maxFilas} Zeilen von ${todas.length}]` : "";
      return [titulo, "", linea(cab), `|${" --- |".repeat(ancho)}`, ...resto.map(linea)].join("\n") + extra;
    })
    .join("\n\n");
}

export function normalizar(s = "") {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
