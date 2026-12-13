#!/usr/bin/env node
// moodle-student-bridge: MCP-Server für Studierende. Alle richten ihn mit ihrer eigenen
// MOODLE_URL und ihrem eigenen MOODLE_TOKEN ein (dem der mobilen App), ohne Admin-Token.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { Moodle, MoodleError, cargarEnv, esProfesor, extracto, fecha, faltan, hace, htmlATexto, nombreRol, normalizar } from "./moodle.js";
import { contenidoArchivo, paginasPorLectura, tipoArchivo } from "./archivos.js";
import { datosEvento, formatearEvento, resumen } from "./resumen.js";
import { analizarTarea, describirEntrega, registrarEscritura } from "./escritura.js";
import { FUNCIONES_ESCRITURA, FUNCIONES_LECTURA, limpiarSecretos } from "./seguridad.js";
import { registrarEstudio } from "./estudio.js";
import { registrarFristen } from "./fristen.js";
import { registrarSchwerpunkte } from "./schwerpunkte.js";
import { registrarOrganizacion } from "./organizacion.js";
import { registrarAsistencia } from "./asistencia.js";
import { Sitios, leerSitios } from "./sitios.js";
import { Anonimizador } from "./privacidad.js";
import { registrarPrompts } from "./prompts.js";
import { enlaces } from "./enlaces.js";
import { AVISO, registrarRestringido, restringidoActivo } from "./restringido.js";
import { claveToken, crearPersistencia } from "./credenciales.js";
import { createHash } from "node:crypto";
import { faltantes, funcionesDelSitio, noSoportadas, ocultarActivo } from "./compatibilidad.js";
import { arbolNotas, enlaceNavegador, metaUi, registrarWidgets, sanear, vistaPrevia } from "./widgets.js";
import { anotacionesDe } from "./anotaciones.js";
import { conDatos, modoDatos } from "./salida.js";
import { MAX_TEXTO, acortar, lineaArchivo, urlCompleta } from "./texto.js";

cargarEnv();


const activado = (v) => ["1", "true"].includes(process.env[v] ?? "");

// Remote-Modus (HTTP, für claude.ai im Web und mobil): siehe remoto.js.
const MODO_REMOTO = process.argv.includes("--http") || activado("MOODLE_REMOTO");
// Im Remote-Modus verlangt das Schreiben zusätzlich MOODLE_REMOTO_ESCRITURA=1 (bewusst doppelt gesichert).
const MODO_ESCRITURA = activado("MOODLE_ESCRITURA") && (!MODO_REMOTO || activado("MOODLE_REMOTO_ESCRITURA"));

// Eine oder mehrere Moodle-Seiten (siehe sitios.js); die Werkzeuge nutzen immer die aktive Seite.
// Eingeschränkter Modus (Tests): dreifach gesichert und nur lokal. Siehe restringido.js.
const MODO_RESTRINGIDO = restringidoActivo(process.env, { remoto: MODO_REMOTO });
if (MODO_RESTRINGIDO) console.error(`\n${AVISO}\n`);
else if (process.env.MOODLE_MODO_RESTRINGIDO === "1")
  console.error(
    MODO_REMOTO
      ? "Eingeschränkter Modus im Remote-Betrieb NICHT aktiviert: erfordert MOODLE_ESCRITURA=1, MOODLE_REMOTO_ESCRITURA=1, MOODLE_ACEPTO_RESPONSABILIDAD=si und MOODLE_REMOTO_RESTRINGIDO=1."
      : "Eingeschränkter Modus NICHT aktiviert: erfordert außerdem MOODLE_ESCRITURA=1 und MOODLE_ACEPTO_RESPONSABILIDAD=si (lies die Risiken in docs/MODO_RESTRINGIDO.md).",
  );

const sitios = new Sitios(leerSitios(), { escritura: MODO_ESCRITURA, restringido: MODO_RESTRINGIDO, inicial: process.env.MOODLE_SITIO });
const moodle = () => sitios.actual();

// Über die Seite „Moodle verbinden“ erneuerte Tokens (Remote-Modus): wo sie gespeichert werden (Render, Datei oder Arbeitsspeicher).
const persistencia = crearPersistencia();
if (persistencia.tipo === "archivo") {
  const guardados = await persistencia.cargar();
  for (const s of sitios.lista) if (guardados[claveToken(s.sufijo)]) sitios.cambiarToken(s.nombre, guardados[claveToken(s.sufijo)]);
}

/** Praktische Erklärung zu den häufigsten Verbindungsfehlern. */
export function ayudaError(e) {
  const c = e?.codigo ?? "";
  // Funktion, die dieses Moodle nicht hat oder nicht für die mobile App freigibt: liegt nicht am Token.
  const disponibles = funcionesDelSitio(sitios.activo ? moodle()._sitio : null);
  if (e?.funcion && disponibles && !disponibles.has(e.funcion) && ["accessexception", "invalidrecord", "servicenotavailable"].includes(c))
    return `Dein Moodle hat diese Funktion nicht freigegeben: ${e.funcion} (für die mobile App). Deshalb ist dieser Teil bei dir nicht verfügbar (an deinem Token liegt es nicht). Nutze estado_conexion, um zu sehen, was funktioniert.`;
  if (c === "invalidrecord" && /external_functions/i.test(e?.message ?? ""))
    return "Diese Funktion gibt es in der Moodle-Version deiner Hochschule nicht. Nutze estado_conexion, um zu sehen, was bei dir funktioniert.";
  if (["nopermissions", "requireloginerror", "required_capability_exception", "nopermissiontoviewpage"].includes(c))
    return "Moodle zeigt dir das nicht: Die Lehrperson oder die Hochschule hat es eingeschränkt (kein Fehler des MCP).";
  if (c === "notingroup" || c === "groupnotfound") return "Du gehörst nicht zu dieser Gruppe oder der Kurs nutzt keine Gruppen.";
  if (["invalidtoken", "invalidtokenexception"].includes(c))
    return MODO_REMOTO
      ? "Das Moodle-Token ist ungültig oder abgelaufen. Nutze das Werkzeug conectar_moodle: Es gibt dir einen Link, um es in einer Minute zu erneuern."
      : "Das Token ist ungültig oder abgelaufen. Erzeuge ein neues mit `npm run token` im Projektordner und aktualisiere MOODLE_TOKEN.";
  if (c === "accessexception")
    return "Moodle hat den Zugriff abgelehnt: Das Token ist vielleicht abgelaufen oder der mobile Dienst ist für dein Konto nicht mehr freigegeben. Probiere `estado_conexion` und erzeuge ein neues Token, falls es so bleibt.";
  if (/enablewsdescription|webservicesnotenabled|servicenotavailable/i.test(c + e?.message))
    return "In deinem Moodle sind die Webservices oder die mobile App abgeschaltet. Ohne sie kann dieses MCP nicht arbeiten; nur die Administration kann sie einschalten.";
  if (/sitemaintenance/i.test(c + e?.message)) return "Moodle wird gerade gewartet. Versuche es später noch einmal.";
  if (c === "http" || /fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT/i.test(e?.message ?? ""))
    return "Keine Verbindung zu Moodle. Prüfe deine Internetverbindung und ob MOODLE_URL stimmt.";
  return null;
}

/** Entfernt das Token aus jedem Text, der an den Client geht. */
const limpiar = (t) => limpiarSecretos(t, sitios.tokens());

// Anonymer Modus: Mitstudierende erscheinen als Alias (siehe privacidad.js).
const MODO_ANONIMO = ["1", "true"].includes(process.env.MOODLE_ANONIMO ?? "");
const anonimo = new Anonimizador({
  activo: MODO_ANONIMO,
  semilla: process.env.MOODLE_ANONIMO_SEMILLA || createHash("sha256").update(`msb:${sitios.tokens().join(",")}`).digest("hex"),
});
sitios.alCambiar.push(() => (anonimo.listoHasta = 0));

const INFO_SERVIDOR = { name: "moodle-student-bridge", version: "1.13.0-de.2" };
const OPCIONES_SERVIDOR = {
    instructions:
      "Werkzeuge für das eigene Moodle von Studierenden. Antworte auf Deutsch, sofern nicht anders gewünscht. Lesende Werkzeuge darfst du frei nutzen. " +
      "Im Mittelpunkt stehen Fristen. Sie stehen oft NICHT im Moodle-Kalender, sondern in Infotexten, Ankündigungen oder der ersten Präsentation: " +
      "Nutze bei Fragen nach Fristen, Abgaben oder Prüfungen zuerst fristen_suchen; proximos_vencimientos und calendario kennen nur den Kalender. " +
      "Nenne Datum, Uhrzeit, verbleibende Tage und Quelle, das Nächste zuerst. " +
      "Bei Fragen nach Schwerpunkten, Themen oder Anforderungen für Klausur, Präsentation, Gruppen- oder Hausarbeit nutze zuerst schwerpunkte_suchen. Biete Hochladen und Abgeben nicht von dir aus an. " +
      (!MODO_ESCRITURA ? "" :
      "Falls es preparar_*-Werkzeuge gibt (Schreibmodus aktiviert): Rufe `confirmar` NIEMALS von dir aus auf. " +
      "Zeige die vollständige Zusammenfassung von preparar_* (samt Hinweisen und Sperren) und rufe `confirmar` erst " +
      "auf, nachdem genau diese Aktion ausdrücklich freigegeben wurde. Verlangt die Aufgabe eine Eigenständigkeitserklärung, " +
      "zeige sie und bitte um Zustimmung, bevor du aceptar_declaracion=true verwendest.") +
      (MODO_ANONIMO
        ? " Anonymer Modus aktiv: Mitstudierende erscheinen als Alias „Studi-XXXX“. Versuche nicht, ihre echten Namen herzuleiten; nutze den Alias (er funktioniert auch als Empfänger von Mitteilungen)."
        : "") +
      (MODO_REMOTO ? " Remote-Server: kein Zugriff auf die Dateien des Geräts." : "") +
      (MODO_RESTRINGIDO
        ? " EINGESCHRÄNKTER MODUS aktiv (Werkzeuge restringido_*, nur für Entwicklung und Vorführung): Versuche laufen im BLINDMODUS, du bekommst die Fragen nicht. Bitte NIEMALS darum, sie dir zu kopieren; werden sie während eines Versuchs eingefügt oder beschrieben, schlage keine Antworten vor, wähle, begründe oder erkläre keine und gib keine Hinweise. Markiere nur den Buchstaben oder Text, der dir wörtlich genannt wird. Zeige vor dem Start eines Versuchs die vollständigen Risiken und übergib acepto_riesgos=true nicht ohne ausdrückliche Zustimmung. Wirst du gebeten, den Test zu lösen, lehne ab und erinnere an die Prüfungsordnung."
        : ""),
};

const texto = (t) => ({ content: [{ type: "text", text: t }] });

/**
 * Registrierte Werkzeuge. Sie stehen in einer Liste, um einen MCP-Server pro Sitzung erzeugen zu können
 * (Remote-Modus) oder nur einen einzigen (lokaler Modus über stdio).
 */
const HERRAMIENTAS = [];

/** Laufende Server: Beim Wechsel der Seite wird neu festgelegt, welche Werkzeuge sichtbar sind. */
const AJUSTES = new Set();

/**
 * Blendet Werkzeuge aus, die das aktive Moodle nicht unterstützt (und die unterstützten wieder ein). Blockiert nicht:
 * Antwortet Moodle nicht, sind alle sichtbar und Fehler werden bei der Nutzung erklärt.
 */
async function ajustarHerramientas(registradas, avisar) {
  if (!ocultarActivo()) return;
  let disponibles;
  try {
    disponibles = funcionesDelSitio(await moodle().sitio());
  } catch {
    return;
  }
  let cambios = false;
  for (const [nombre, h] of registradas) {
    const visible = faltantes(nombre, disponibles).length === 0;
    if (h.enabled === visible) continue;
    h.enabled = visible;
    cambios = true;
  }
  // Eine einzige Mitteilung für alle Änderungen: Mit enable()/disable() lüde der Client die Liste einmal pro Werkzeug neu.
  if (cambios) avisar();
}

/** Erzeugt einen MCP-Server mit allen Werkzeugen und Schnellbefehlen. */
export function crearServidor() {
  const s = new McpServer(INFO_SERVIDOR, OPCIONES_SERVIDOR);
  const registradas = new Map();
  for (const h of HERRAMIENTAS) {
    const config = { title: anotacionesDe(h.nombre).title, description: h.descripcion, inputSchema: h.esquema, annotations: anotacionesDe(h.nombre), ...(h.ui ? { _meta: metaUi(h.ui) } : {}) };
    registradas.set(h.nombre, s.registerTool(h.nombre, config, (args) => h.manejar(args, s.server.getClientVersion()?.name)));
  }
  registrarWidgets(s);
  registrarPrompts(s);
  const ajustar = () => ajustarHerramientas(registradas, () => s.sendToolListChanged());
  AJUSTES.add(ajustar);
  s.server.onclose = () => AJUSTES.delete(ajustar);
  s.listo = ajustar();
  return s;
}

/**
 * Registriert ein Werkzeug und macht aus jedem Fehler eine lesbare Meldung. Die Funktion liefert Text, ein
 * vollständiges MCP-Ergebnis oder `{ texto, datos }`, wenn es ein Widget gibt (`opciones.ui`): Der Text bleibt
 * die Antwort für den Assistenten und für Clients ohne Widgets; `datos` geht nur ans Widget (siehe salida.js).
 */
function herramienta(nombre, descripcion, esquema, fn, opciones = {}) {
  const ui = opciones.ui ?? (nombre.startsWith("preparar_") ? "previa" : undefined);
  HERRAMIENTAS.push({ nombre, descripcion, esquema, ui, manejar: async (args, cliente) => {
    // Anonymer Modus: Die Aliase werden VOR dem Ausführen geladen; klappt das nicht, wird nichts ausgegeben (sperrt im Zweifel).
    if (anonimo.activo) {
      try {
        await anonimo.preparar(moodle());
      } catch (e) {
        return { content: [{ type: "text", text: limpiar(`Fehler: Der anonyme Modus konnte die Aliase nicht vorbereiten (${e.message}); zum Schutz der Privatsphäre werden keine Ergebnisse gezeigt.`) }], isError: true };
      }
    }
    let salida;
    let datos;
    try {
      const r = await fn(args ?? {});
      if (typeof r === "string") {
        salida = texto(r);
        if (ui === "previa") datos = vistaPrevia(r);
      } else if (r && typeof r.texto === "string") {
        salida = texto(r.texto);
        datos = r.datos;
      } else salida = r;
    } catch (e) {
      const ayuda = ayudaError(e);
      salida = { content: [{ type: "text", text: `Fehler: ${e.message}${ayuda ? `\n${ayuda}` : ""}` }], isError: true };
    }
    // Letzte Schranke: Kein Text verlässt den Server mit dem Token darin (oder mit Namen von Mitstudierenden im anonymen Modus).
    for (const c of salida.content ?? []) if (c.type === "text") c.text = anonimo.aplicar(limpiar(c.text));
    if (datos) datos = sanear(datos, (t) => anonimo.aplicar(limpiar(t)));
    return conDatos(salida, datos, modoDatos(cliente));
  } });
}

/** Sucht einen Kurs über die ID oder einen Teil des Namens. */
async function resolverCurso(curso) {
  const cursos = await moodle().cursos();
  if (curso === undefined || curso === "") return null;
  const id = Number(curso);
  if (Number.isInteger(id) && cursos.some((c) => c.id === id)) return cursos.find((c) => c.id === id);
  const q = normalizar(String(curso));
  const hallados = cursos.filter((c) => normalizar(`${c.fullname} ${c.shortname}`).includes(q));
  if (hallados.length === 1) return hallados[0];
  if (!hallados.length) throw new MoodleError(`Kein Kurs gefunden für „${curso}“. Nutze listar_cursos.`);
  throw new MoodleError(
    `„${curso}“ passt auf mehrere Kurse:\n${hallados.map((c) => `- [${c.id}] ${c.fullname}`).join("\n")}\nNutze die ID.`,
  );
}

/** Sucht eine Aufgabe über die ID (der Aufgabe oder des Moduls, cmid) oder einen Teil des Namens. */
async function resolverTarea(tarea, curso) {
  const c = await resolverCurso(curso);
  const tareas = await moodle().tareas(c ? [c.id] : undefined);
  const id = Number(tarea);
  if (Number.isInteger(id)) {
    const t = tareas.find((t) => t.id === id || t.cmid === id);
    if (t) return t;
  }
  const q = normalizar(String(tarea));
  const hallados = tareas.filter((t) => normalizar(t.name).includes(q));
  if (hallados.length === 1) return hallados[0];
  if (!hallados.length) throw new MoodleError(`Keine Aufgabe gefunden für „${tarea}“. Nutze listar_tareas.`);
  throw new MoodleError(
    `„${tarea}“ passt auf mehrere Aufgaben:\n${hallados.map((t) => `- [${t.id}] ${t.name} (${t.curso})`).join("\n")}\nNutze die ID.`,
  );
}

const listaArchivos = (archivos = []) => archivos.map((f) => `- ${lineaArchivo(f, moodle().url)}`).join("\n");

// ---------------------------------------------------------------- Werkzeuge

// Die beiden Hauptfunktionen stehen vorn: Fristen und Schwerpunkte für Klausur, Präsentation und Gruppenarbeit.
registrarFristen({ herramienta, moodle, resolverCurso });
registrarSchwerpunkte({ herramienta, moodle, resolverCurso });

herramienta("quien_soy", "Zeigt Konto und Moodle-Seite.", {}, async () => {
  const s = await moodle().sitio();
  return `Konto: ${s.fullname} (${s.username}, ID ${s.userid})\nSeite: ${s.sitename}\nURL: ${s.siteurl}\nMoodle-Version: ${s.release}`;
});

herramienta(
  "listar_cursos",
  "Meine Kurse mit IDs.",
  {},
  async () => {
    const m = moodle();
    const cursos = await m.cursos();
    const texto = cursos
      .map((c) => `- [${c.id}] ${c.fullname}${c.progress != null ? ` · Fortschritt ${Math.round(c.progress)}%` : ""}`)
      .join("\n");
    const datos = {
      cursos: cursos.map((c) => ({
        id: c.id,
        nombre: c.fullname,
        corto: c.shortname ?? "",
        progreso: c.progress != null ? Math.round(c.progress) : null,
        ultimoAcceso: c.lastaccess || null,
        url: `${m.url}/course/view.php?id=${c.id}`,
      })),
    };
    return { texto: texto || "Du bist in keinem Kurs eingeschrieben.", datos };
  },
  { ui: "cursos" },
);

herramienta(
  "proximos_vencimientos",
  "Nur der Moodle-Kalender: Aktivitäten mit naher oder abgelaufener Frist. Fristen aus Kurstexten und Präsentationen findet fristen_suchen.",
  {
    dias: z.number().int().min(1).max(180).default(14).describe("Wie viele Tage im Voraus"),
    incluir_vencidas: z.boolean().default(true).describe("Überfällige Aktivitäten der letzten 7 Tage einschließen"),
  },
  async ({ dias = 14, incluir_vencidas = true }) => {
    const eventos = await moodle().vencimientos({ adelante: dias * 86400, atras: incluir_vencidas ? 7 * 86400 : 0 });
    const datos = { dias, eventos: eventos.map(datosEvento) };
    if (!eventos.length) return { texto: `Im Moodle-Kalender steht für die nächsten ${dias} Tage nichts. Fristen können trotzdem in Kurstexten oder Präsentationen stehen: fristen_suchen.`, datos };
    return { texto: eventos.map(formatearEvento).join("\n"), datos };
  },
  { ui: "vencimientos" },
);

herramienta(
  "resumen_semanal",
  "Übersicht in einem Aufruf: Abgaben aus dem Moodle-Kalender, aktuelle Ankündigungen und ungelesene Benachrichtigungen („Was gibt es Neues?“). Für Fristen zusätzlich fristen_suchen.",
  { dias: z.number().int().min(1).max(60).default(7).describe("Tage im Voraus für Abgaben") },
  async ({ dias = 7 }) => resumen(moodle(), { dias, conDatos: true }),
  { ui: "inicio" },
);

herramienta(
  "notificaciones",
  "Benachrichtigungen der Moodle-Glocke (Bewertungen, Feedback, Foren, Änderungen). Markiert nichts als gelesen.",
  {
    solo_no_leidas: z.boolean().default(false).describe("Nur ungelesene zeigen"),
    limite: z.number().int().min(1).max(100).default(20),
  },
  async ({ solo_no_leidas = false, limite = 20 }) => {
    const r = await moodle().notificaciones(solo_no_leidas ? 100 : limite);
    const lista = r.notifications.filter((n) => !solo_no_leidas || !n.read).slice(0, limite);
    const datos = {
      sinLeer: r.unreadcount,
      lista: lista.map((n) => ({
        asunto: n.subject,
        fecha: n.timecreated,
        leida: !!n.read,
        url: n.contexturl || null,
        extracto: n.smallmessage && n.smallmessage !== n.subject ? extracto(n.smallmessage, 300) : null,
      })),
      url: `${moodle().url}/message/output/popup/notifications.php`,
    };
    if (!lista.length) return { texto: "Keine Benachrichtigungen.", datos };
    const texto = [
      `Ungelesen: ${r.unreadcount}`,
      ...lista.map(
        (n) =>
          `- ${n.read ? "" : "● "}${n.subject}\n  ${fecha(n.timecreated)}${n.contexturl ? ` · ${n.contexturl}` : ""}${
            n.smallmessage && n.smallmessage !== n.subject ? `\n  ${extracto(n.smallmessage, 300)}` : ""
          }`,
      ),
    ].join("\n");
    return { texto, datos };
  },
  { ui: "notificaciones" },
);

herramienta(
  "mensajes",
  "Private Unterhaltungen mit der jeweils letzten Nachricht.",
  { limite: z.number().int().min(1).max(50).default(10) },
  async ({ limite = 10 }) => {
    const { userid } = await moodle().sitio();
    const convs = await moodle().conversaciones(limite);
    const datos = {
      url: `${moodle().url}/message/index.php`,
      conversaciones: convs.map((c) => {
        const ult = c.messages?.[0];
        return {
          id: c.id,
          nombre: c.name || c.members.filter((m) => m.id !== userid).map((m) => m.fullname).join(", ") || "(ohne Namen)",
          sinLeer: c.unreadcount || 0,
          ultimo: ult ? { texto: htmlATexto(ult.text).slice(0, 200), fecha: ult.timecreated, tuyo: ult.useridfrom === userid } : null,
          url: `${moodle().url}/message/index.php?convid=${c.id}`,
        };
      }),
    };
    if (!convs.length) return { texto: "Du hast keine Unterhaltungen.", datos };
    const texto = convs
      .map((c) => {
        const otros = c.members.filter((m) => m.id !== userid).map((m) => m.fullname).join(", ");
        const ult = c.messages?.[0];
        return `- [${c.id}] ${c.name || otros || "(ohne Namen)"}${c.unreadcount ? ` · ${c.unreadcount} ungelesen` : ""}${
          ult ? `\n  Zuletzt (${fecha(ult.timecreated)}): ${ult.useridfrom === userid ? "Du: " : ""}${htmlATexto(ult.text).slice(0, 300)}` : ""
        }`;
      })
      .join("\n");
    return { texto, datos };
  },
  { ui: "mensajes" },
);

herramienta(
  "anuncios",
  "Ankündigungen der Lehrenden (Kursnachrichten), auf Wunsch auch andere Foren.",
  {
    curso: z.string().optional().describe("Kurs-ID oder Namensteil"),
    dias: z.number().int().min(1).max(365).default(30).describe("Höchstalter in Tagen"),
    incluir_foros_generales: z.boolean().default(false).describe("Auch normale Diskussionsforen einschließen"),
  },
  async ({ curso, dias = 30, incluir_foros_generales = false }) => {
    const c = await resolverCurso(curso);
    const foros = (await moodle().foros(c ? [c.id] : undefined)).filter((f) => incluir_foros_generales || f.type === "news");
    const ds = await moodle().discusiones(foros, { desde: Math.floor(Date.now() / 1000) - dias * 86400 });
    const datos = {
      dias,
      discusiones: ds.map((d) => ({
        id: d.discussion,
        titulo: d.name,
        curso: d.curso,
        foro: d.foro,
        autor: d.userfullname ?? null,
        fecha: d.created,
        respuestas: d.numreplies || 0,
        texto: htmlATexto(d.message).slice(0, 4000),
        url: `${moodle().url}/mod/forum/discuss.php?d=${d.discussion}`,
      })),
    };
    if (!ds.length) return { texto: `Keine Ankündigungen in den letzten ${dias} Tagen.`, datos };
    let gekuerzt = false;
    const corto = (d) => {
      const t = extracto(d.message, 401);
      if (t.length <= 400) return t;
      gekuerzt = true;
      return `${t.slice(0, 400)}…`;
    };
    const lista = ds
      .map(
        (d) =>
          `- [Diskussion ${d.discussion}] ${d.name}\n  ${d.curso} · ${d.foro} · ${d.userfullname ?? "?"} · ${fecha(d.created)}${
            d.numreplies ? ` · ${d.numreplies} Antworten` : ""
          }\n  ${corto(d)}`,
      )
      .join("\n");
    return { texto: gekuerzt ? `${lista}\n\nGekürzte Texte (…) ganz mit ver_discusion.` : lista, datos };
  },
  { ui: "anuncios" },
);

herramienta(
  "ver_discusion",
  "Eine Forumsdiskussion oder Ankündigung vollständig, mit Antworten und Anhängen.",
  { discusion: z.number().int().describe("ID der Diskussion (steht in anuncios)") },
  async ({ discusion }) => {
    const r = await moodle().llamar("mod_forum_get_discussion_posts", { discussionid: discusion, sortby: "created", sortdirection: "ASC" });
    const nivel = new Map();
    const datos = {
      titulo: r.posts[0]?.subject ?? "Diskussion",
      url: `${moodle().url}/mod/forum/discuss.php?d=${discusion}`,
      posts: r.posts.map((p) => {
        const n = p.parentid && nivel.has(p.parentid) ? Math.min(nivel.get(p.parentid) + 1, 4) : 0;
        nivel.set(p.id, n);
        return {
          asunto: p.subject,
          autor: p.author?.fullname ?? "?",
          fecha: p.timecreated,
          texto: htmlATexto(p.message).slice(0, 6000),
          nivel: n,
          adjuntos: (p.attachments ?? []).map((a) => ({ nombre: a.filename, url: enlaceNavegador(a.url ?? a.fileurl) })),
        };
      }),
    };
    const texto = r.posts
      .map((p) => {
        const adj = (p.attachments ?? []).map((a) => `  · ${lineaArchivo({ filename: a.filename, fileurl: a.url ?? a.fileurl }, moodle().url)}`).join("\n");
        return `## ${p.subject}\n${p.author?.fullname ?? "?"} · ${fecha(p.timecreated)}\n${htmlATexto(p.message)}${adj ? `\nAnhänge:\n${adj}` : ""}`;
      })
      .join("\n\n");
    return { texto, datos };
  },
  { ui: "discusion" },
);

herramienta(
  "cuestionarios",
  "Online-Tests: Öffnen und Schließen, Zeitbegrenzung, genutzte Versuche, beste Note.",
  {
    curso: z.string().optional().describe("Kurs-ID oder Namensteil"),
    solo_disponibles: z.boolean().default(false).describe("Nur Tests, die offen sind oder bald öffnen"),
  },
  async ({ curso, solo_disponibles = false }) => {
    const c = await resolverCurso(curso);
    const ahora = Date.now() / 1000;
    let qs = await moodle().cuestionarios(c ? [c.id] : undefined);
    if (solo_disponibles) qs = qs.filter((q) => !q.timeclose || q.timeclose > ahora);
    if (!qs.length) return "Keine Tests.";
    qs.sort((a, b) => (a.timeclose || Infinity) - (b.timeclose || Infinity));
    const estados = await Promise.all(qs.map((q) => moodle().estadoCuestionario(q.id)));
    return qs
      .map((q, i) => {
        const { intentos, mejor } = estados[i];
        const usados = intentos ? intentos.filter((a) => a.state !== "abandoned").length : "?";
        const enCurso = intentos?.some((a) => a.state === "inprogress") ? " · ⚠ du hast einen nicht beendeten Versuch" : "";
        const nota = mejor?.hasgrade ? ` · beste Note: ${+mejor.grade.toFixed(2)}/${q.grade}` : "";
        const estado = q.timeopen && q.timeopen > ahora ? "noch nicht geöffnet" : q.timeclose && q.timeclose < ahora ? "geschlossen" : "offen";
        return `- [${q.id}] ${q.name} — ${q.curso}\n  Status: ${estado} · Öffnet: ${fecha(q.timeopen)} · Schließt: ${fecha(q.timeclose)}${
          q.timeclose && q.timeclose > ahora ? ` (${faltan(q.timeclose)})` : ""
        }\n  Zeitbegrenzung: ${q.timelimit ? `${Math.round(q.timelimit / 60)} min` : "keine"} · Versuche: ${usados}/${q.attempts || "∞"}${nota}${enCurso}\n  ${moodle().url}/mod/quiz/view.php?id=${q.coursemodule}`;
      })
      .join("\n");
  },
);

herramienta(
  "listar_tareas",
  "Aufgaben (mod_assign) mit Fälligkeitsdatum, die nächste zuerst.",
  {
    curso: z.string().optional().describe("Kurs-ID oder Namensteil"),
    solo_futuras: z.boolean().default(false).describe("Nur Aufgaben, deren Fälligkeitsdatum noch nicht vorbei ist"),
  },
  async ({ curso, solo_futuras = false }) => {
    const c = await resolverCurso(curso);
    const ahora = Date.now() / 1000;
    const grupo = (t) => (!t.duedate ? 1 : t.duedate > ahora ? 0 : 2);
    const tareas = (await moodle().tareas(c ? [c.id] : undefined))
      .filter((t) => !solo_futuras || !t.duedate || t.duedate > ahora)
      // Das Nächste zuerst, dann Aufgaben ohne Datum, zuletzt die vergangenen (neueste zuerst).
      .sort((a, b) => grupo(a) - grupo(b) || (grupo(a) === 2 ? b.duedate - a.duedate : (a.duedate || 0) - (b.duedate || 0)));
    if (!tareas.length) return "Keine Aufgaben.";
    return `Link zu einer Aufgabe: ${moodle().url}/mod/assign/view.php?id=<Modul>\n` + tareas
      .map((t) => {
        return `- [${t.id} · Modul ${t.cmid}] ${t.name} — ${t.cursoCorto} · ${t.duedate ? `fällig ${fecha(t.duedate)} (${faltan(t.duedate)})` : "ohne Datum in Moodle"}`;
      })
      .join("\n");
  },
);

herramienta(
  "ver_tarea",
  "Eine Aufgabe vollständig: Aufgabentext, Fristen, Anhänge, Status meiner Abgabe, Feedback und Link zum Abgeben in Moodle.",
  {
    tarea: z.string().describe("ID der Aufgabe (oder Modul-ID aus der URL view.php?id=) oder Teil ihres Namens"),
    curso: z.string().optional().describe("ID oder Name des Kurses zur Unterscheidung (optional)"),
  },
  async ({ tarea, curso }) => {
    const t = await resolverTarea(tarea, curso);
    const url = moodle().url;
    const archivo = (f) => ({ nombre: f.filename, url: enlaceNavegador(f.fileurl), fecha: f.timemodified || null });
    const datos = {
      nombre: t.name,
      curso: t.curso,
      url: `${url}/mod/assign/view.php?id=${t.cmid}`,
      apertura: t.allowsubmissionsfromdate || null,
      vence: t.duedate || null,
      corte: t.cutoffdate || null,
      notaMaxima: t.grade > 0 ? t.grade : null,
      enunciado: limpiar(htmlATexto(t.intro) || "").slice(0, 8000) || null,
      adjuntos: (t.introattachments ?? []).map(archivo),
      entrega: null,
      retro: null,
      entregar: null,
    };
    const partes = [
      `# ${t.name}`,
      `Kurs: ${t.curso}`,
      `Aufgaben-ID: ${t.id} · Modul-ID: ${t.cmid}`,
      `URL: ${url}/mod/assign/view.php?id=${t.cmid}`,
      t.allowsubmissionsfromdate ? `Abgabebeginn: ${fecha(t.allowsubmissionsfromdate)}` : null,
      `Fällig: ${fecha(t.duedate)}${t.duedate ? ` (${faltan(t.duedate)})` : ""}`,
      t.cutoffdate ? `Letzte Abgabemöglichkeit: ${fecha(t.cutoffdate)}` : null,
      t.grade > 0 ? `Höchste Bewertung: ${t.grade}` : null,
      "",
      "## Aufgabentext",
      htmlATexto(t.intro) || "(ohne Beschreibung)",
    ];
    if (t.introattachments?.length) partes.push("", "## Anhänge (nutze leer_archivo)", listaArchivos(t.introattachments));

    try {
      const a = await analizarTarea(moodle(), t);
      const { s, sub: ent } = a;
      partes.push("", "## Meine Abgabe", describirEntrega(a));
      if (!a.bloqueos.length && (a.archivosOn || a.textoOn)) {
        datos.entregar = moodle().enlaceEntrega(t.cmid);
        partes.push(`📤 In Moodle abgeben oder bearbeiten (lade dort deine Datei hoch): ${datos.entregar}`);
      }
      if (s.lastattempt?.gradingstatus) partes.push(`Bewertung: ${s.lastattempt.gradingstatus === "graded" ? "bewertet" : "nicht bewertet"}`);
      if (ent?.timemodified && ent.status !== "new") partes.push(`Zuletzt geändert: ${fecha(ent.timemodified)}`);
      datos.entrega = {
        estado: a.estado,
        clave: ent?.status ?? "new",
        disponibilidad: a.disponibilidad,
        calificada: s.lastattempt?.gradingstatus ? s.lastattempt.gradingstatus === "graded" : null,
        modificada: ent?.timemodified && ent.status !== "new" ? ent.timemodified : null,
        grupal: !!a.grupal,
        archivos: [],
        texto: null,
        avisos: a.avisos,
      };
      for (const p of ent?.plugins ?? []) {
        for (const area of p.fileareas ?? []) if (area.files?.length) {
          partes.push("Abgegebene Dateien:", listaArchivos(area.files));
          datos.entrega.archivos.push(...area.files.map(archivo));
        }
        for (const ed of p.editorfields ?? []) if (ed.text) {
          partes.push(`Abgegebener Text:\n${htmlATexto(ed.text)}`);
          datos.entrega.texto = htmlATexto(ed.text).slice(0, 8000);
        }
      }
      if (s.feedback) {
        partes.push("", "## Feedback", `Note: ${s.feedback.gradefordisplay ? htmlATexto(s.feedback.gradefordisplay) : "—"}`);
        datos.retro = {
          nota: s.feedback.gradefordisplay ? htmlATexto(s.feedback.gradefordisplay) : null,
          fecha: s.feedback.gradeddate || null,
          comentarios: [],
          archivos: [],
        };
        for (const p of s.feedback.plugins ?? []) {
          for (const ed of p.editorfields ?? []) if (ed.text) {
            partes.push(htmlATexto(ed.text));
            datos.retro.comentarios.push(htmlATexto(ed.text).slice(0, 8000));
          }
          for (const area of p.fileareas ?? []) if (area.files?.length) {
            partes.push(listaArchivos(area.files));
            datos.retro.archivos.push(...area.files.map(archivo));
          }
        }
      }
    } catch (e) {
      partes.push("", `(Der Abgabestatus ließ sich nicht lesen: ${e.message})`);
    }
    return { texto: partes.filter((p) => p !== null).join("\n"), datos };
  },
  { ui: "tarea" },
);

herramienta(
  "ver_curso",
  "Inhalt eines Kurses: Abschnitte, Aktivitäten, Dateien. Lange Texte sind gekürzt; mit seccion kommt ein Abschnitt vollständig.",
  {
    curso: z.string().describe("Kurs-ID oder Namensteil"),
    seccion: z.string().optional().describe("Teil des Abschnittsnamens"),
  },
  async ({ curso, seccion }) => {
    const c = await resolverCurso(curso);
    const secciones = await moodle().contenidosCurso(c.id);
    const q = seccion ? normalizar(seccion) : null;
    const base = moodle().url;
    const salida = [`# ${c.fullname}`, `Links: Aktivität = ${base}/mod/<Typ>/view.php?id=<ID> · Datei = ${base} + Pfad (leer_archivo nimmt den Pfad direkt) · ✓ erledigt, ○ offen`];
    const datos = { curso: c.fullname, url: `${moodle().url}/course/view.php?id=${c.id}`, secciones: [] };
    for (const s of secciones) {
      if (q && !normalizar(s.name).includes(q)) continue;
      if (!s.modules.length && !s.summary) continue;
      salida.push("", `## ${s.name}`);
      // Ganzer Kurs: lange Texte gekürzt. Ein einzelner Abschnitt kommt vollständig.
      if (s.summary) salida.push(q ? htmlATexto(s.summary) : acortar(htmlATexto(s.summary), 400, `ganz mit seccion: „${s.name}“`));
      const sec = { nombre: s.name, resumen: s.summary ? q ? htmlATexto(s.summary) : acortar(htmlATexto(s.summary), 600, "ganz mit seccion") : null, actividades: [] };
      datos.secciones.push(sec);
      for (const m of s.modules) {
        if (m.uservisible === false) continue;
        const estado = m.completiondata?.state;
        sec.actividades.push({
          tipo: m.modname,
          nombre: m.name,
          url: m.url ?? null,
          descripcion: m.description ? htmlATexto(m.description).slice(0, 2000) : null,
          completada: estado == null ? null : estado === 1 || estado === 2,
          archivos: (m.contents ?? []).filter((f) => f.type === "file").slice(0, 20).map((f) => ({ nombre: f.filename, url: enlaceNavegador(f.fileurl) })),
        });
        const deducible = m.url === `${base}/mod/${m.modname}/view.php?id=${m.id}`;
        salida.push(`- [${m.modname} · ID ${m.id}] ${estado == null ? "" : estado === 1 || estado === 2 ? "✓ " : "○ "}${m.name}${m.url && !deducible ? ` → ${m.url}` : ""}`);
        if (m.description) {
          const desc = htmlATexto(m.description);
          salida.push(`  ${(q ? desc : acortar(desc, 250, `ganz mit ${m.modname === "assign" ? "ver_tarea" : "ver_actividad"} ${m.id}`)).replace(/\n/g, "\n  ")}`);
        }
        for (const f of m.contents ?? []) {
          if (f.type === "file" && f.filename === "index.html" && ["page", "book"].includes(m.modname)) continue; // liest ver_actividad
          if (f.type === "file") salida.push(`    · ${lineaArchivo(f, base)}`);
          else if (f.type === "url") salida.push(`    · externer Link → ${f.fileurl}`);
        }
      }
    }
    const txt = salida.join("\n");
    // Clients zeigen Widgets mit sehr großen Ergebnissen (~150 000 Zeichen) nicht an: Ist der Kurs riesig,
    // werden die Beschreibungen gekürzt (der Link zu Moodle bleibt erhalten).
    if (JSON.stringify(datos).length > 100_000)
      for (const sec of datos.secciones) for (const a of sec.actividades) if (a.descripcion?.length > 300) a.descripcion = `${a.descripcion.slice(0, 300)}…`;
    return { texto: txt.length > MAX_TEXTO ? `${txt.slice(0, MAX_TEXTO)}\n\n[Gekürzt. Filtere nach Abschnitt, um den Rest zu sehen.]` : txt, datos };
  },
  { ui: "curso" },
);

herramienta(
  "leer_archivo",
  "Liest eine Moodle-Datei (Pfad aus ver_tarea, ver_curso oder ver_discusion): PDF, Word, PowerPoint, Excel, HTML, Text, Bilder. Gescannte PDF-Seiten kommen als Bilder, die du selbst liest. Ohne Bereich kommt bei langen Dateien nur der Anfang; hole gezielt mehr mit `paginas` (PDF) oder `desde`. Soll das ganze Dokument gelesen werden, nimm gleich paginas=\"1-\" bzw. desde=0.",
  {
    url: z.string().min(1).describe("Pfad (/pluginfile.php/…) oder volle URL der Datei"),
    paginas: z.string().optional().describe('Nur PDFs: Bereich, z. B. "6-10", "7", "12-" oder "1-" für alles'),
    desde: z.number().int().min(0).optional().describe("Nicht bei PDFs: ab diesem Zeichen lesen (0 = viel Text ab Anfang)"),
  },
  async ({ url: ruta0, paginas, desde }) => {
    const m = moodle();
    const url = urlCompleta(ruta0, m.url);
    if (!URL.canParse(url)) throw new MoodleError(`Ungültiger Dateipfad: „${ruta0}“. Nutze den Pfad aus ver_curso, ver_tarea oder ver_discusion.`);
    if (new URL(url).origin !== new URL(m.url).origin) throw new MoodleError("Die URL gehört nicht zur eingerichteten Moodle-Seite.");
    let ruta, tipo, datos, cab;
    if (MODO_REMOTO) {
      // Im Remote-Modus wird nichts auf der Server-Festplatte gespeichert: Gelesen wird im Arbeitsspeicher, dazu gibt es einen temporären Link.
      ({ datos } = await m.bajarReciente(url));
      ruta = decodeURIComponent(new URL(url).pathname.split("/").pop() || "archivo");
      tipo = tipoArchivo(ruta);
      const nombre = ruta;
      const l = enlaces.descarga(async () => ({ nombre, tipo, datos }), { nombre });
      cab = `Datei: ${nombre}\n⬇ Original herunterladen: ${l.url} (einmal nutzbar, 15 min)\n`;
    } else {
      ({ ruta, tipo, datos } = await m.descargar(url));
      tipo = tipoArchivo(ruta, tipo);
      cab = `Datei gespeichert unter: ${ruta}\nTyp: ${tipo}\n`;
    }
    const c = await contenidoArchivo({ datos, nombre: ruta, tipo, paginas, desde, porLectura: paginasPorLectura() });
    if (c.soportado === false) return `${cab}Der Text dieses Formats lässt sich nicht auslesen${MODO_REMOTO ? "; lade die Datei über den Link herunter" : "; öffne sie über den angegebenen Pfad"}.`;
    if (!c.imagenes.length) return `${cab}${c.texto}`;
    return { content: [{ type: "text", text: `${cab}${c.texto}` }, ...c.imagenes.map((i) => ({ type: "image", data: i.data, mimeType: i.mimeType }))] };
  },
);

herramienta(
  "calificaciones",
  "Meine Bewertungen in einem Kurs.",
  { curso: z.string().describe("Kurs-ID oder Namensteil") },
  async ({ curso }) => {
    const c = await resolverCurso(curso);
    const { userid } = await moodle().sitio();
    const r = await moodle().llamar("gradereport_user_get_grade_items", { courseid: c.id, userid });
    const items = r.usergrades?.[0]?.gradeitems ?? [];
    const datos = { curso: c.fullname, url: `${moodle().url}/grade/report/user/index.php?id=${c.id}`, ...arbolNotas(items, moodle().url) };
    if (!items.length) return { texto: "In diesem Kurs sind keine Bewertungen sichtbar.", datos };
    const texto = [
      `# Bewertungen · ${c.fullname}`,
      ...items.map((i) => {
        const nombre =
          i.itemtype === "course" ? "GESAMT IM KURS" : i.itemname || (i.itemtype === "category" ? "Zwischensumme der Kategorie" : "(ohne Namen)");
        const fb = i.feedback ? `\n  Kommentar: ${htmlATexto(i.feedback).replace(/\n/g, "\n  ")}` : "";
        const rango = htmlATexto(i.rangeformatted ?? "?");
        const peso = htmlATexto(i.weightformatted ?? "");
        return `- ${nombre}: ${i.gradeformatted || "—"} (Bereich ${rango}${i.percentageformatted ? `, ${i.percentageformatted}` : ""}${/\d/.test(peso) ? `, Gewicht ${peso}` : ""})${fb}`;
      }),
    ].join("\n");
    return { texto, datos };
  },
  { ui: "calificaciones" },
);

/** So viele Studierende stehen im Text; das Widget zeigt immer alle. */
const MAX_PERSONAS = 100;

herramienta(
  "participantes",
  "Teilnehmende eines Kurses mit Rolle und letztem Zugriff; filterbar nach eigener Gruppe, Name oder Rolle.",
  {
    curso: z.string().describe("Kurs-ID oder Namensteil"),
    grupo: z.string().optional().describe("Name oder ID einer deiner Gruppen, oder „mein“ für deine Gruppe"),
    buscar: z.string().optional().describe("Teil des Namens der Person"),
    rol: z.enum(["todos", "estudiantes", "profesores"]).default("todos"),
    incluir_correos: z.boolean().default(false).describe("E-Mail-Adressen zeigen (nur auf ausdrücklichen Wunsch)"),
  },
  async ({ curso, grupo, buscar, rol = "todos", incluir_correos = false }) => {
    const c = await resolverCurso(curso);
    const m = moodle();
    const { userid } = await m.sitio();
    let g = null;
    if (grupo) {
      const mios = await m.misGrupos(c.id);
      const q = normalizar(grupo);
      g = /^(mio|mi grupo|mis grupos|yo|mein|meine|meine gruppen?|ich)$/.test(q)
        ? mios[0]
        : mios.find((x) => String(x.id) === grupo || normalizar(x.name) === q) ?? mios.find((x) => normalizar(x.name).includes(q));
      if (!g) {
        const todos = await m.gruposDelCurso(c.id);
        const existe = todos.find((x) => String(x.id) === grupo || normalizar(x.name) === q || normalizar(x.name).includes(q));
        if (existe)
          return `Die Gruppe „${existe.name}“ gibt es, aber du gehörst nicht dazu. Moodle zeigt Studierenden die Mitglieder fremder Gruppen nicht (dafür braucht es das Recht „Auf alle Gruppen zugreifen“).\nDeine Gruppen in diesem Kurs: ${mios.map((x) => x.name).join(", ") || "keine"}.`;
        return `Gruppe nicht gefunden: „${grupo}“. Deine Gruppen in diesem Kurs: ${mios.map((x) => x.name).join(", ") || "keine"}.`;
      }
    }
    let us = await m.participantes(c.id, g?.id);
    if (buscar) us = us.filter((u) => normalizar(u.fullname).includes(normalizar(buscar)));
    if (rol === "profesores") us = us.filter(esProfesor);
    if (rol === "estudiantes") us = us.filter((u) => !esProfesor(u));
    if (!us.length) return "Keine passenden Teilnehmer/innen.";
    const fila = (u) =>
      `- ${u.fullname}${u.id === userid ? " (du)" : ""} · ${(u.roles ?? []).map(nombreRol).join(", ") || "ohne Rolle"} · zuletzt im Kurs: ${hace(u.lastcourseaccess)}${
        incluir_correos && u.email ? ` · ${u.email}` : ""
      }`;
    const profes = us.filter(esProfesor).sort((a, b) => a.fullname.localeCompare(b.fullname));
    // Im anonymen Modus wird nach Alias sortiert: Die echte alphabetische Reihenfolge würde die Namen verraten.
    const orden = (u) => (anonimo.activo ? anonimo.aplicar(u.fullname) : u.fullname);
    const alumnos = us.filter((u) => !esProfesor(u)).sort((a, b) => orden(a).localeCompare(orden(b)));
    const persona = (u) => ({
      nombre: u.fullname,
      tu: u.id === userid,
      roles: (u.roles ?? []).map(nombreRol),
      grupos: (u.groups ?? []).map((x) => x.name),
      acceso: u.lastcourseaccess || null,
      correo: incluir_correos && u.email ? u.email : null,
    });
    const datos = { curso: c.fullname, grupo: g?.name ?? null, profesores: profes.map(persona), estudiantes: alumnos.map(persona) };
    const texto = [
      `# Teilnehmer/innen · ${c.fullname}${g ? ` · Gruppe ${g.name}` : ""}`,
      `${us.length} Teilnehmer/innen gefunden`,
      ...(profes.length ? ["", `## Lehrende (${profes.length})`, ...profes.map(fila)] : []),
      ...(alumnos.length ? ["", `## Studierende (${alumnos.length})`, ...alumnos.slice(0, MAX_PERSONAS).map(fila)] : []),
      ...(alumnos.length > MAX_PERSONAS ? [`… und ${alumnos.length - MAX_PERSONAS} weitere. Grenze mit buscar (Name) oder grupo ein, wenn du sie brauchst.`] : []),
    ].join("\n");
    return { texto, datos };
  },
  { ui: "participantes" },
);

herramienta(
  "mis_grupos",
  "Meine Gruppen mit Mitgliedern und die Namen der übrigen Gruppen.",
  { curso: z.string().optional().describe("Kurs-ID oder Namensteil (ohne: alle)") },
  async ({ curso }) => {
    const m = moodle();
    const { userid } = await m.sitio();
    const c = await resolverCurso(curso);
    const cursos = c ? [c] : await m.cursos();
    const datos = { cursos: [] };
    const bloques = await Promise.all(
      cursos.map(async (cu) => {
        const [mios, todos] = await Promise.all([m.misGrupos(cu.id), m.gruposDelCurso(cu.id)]);
        if (!mios.length && !todos.length) return c ? `# ${cu.fullname}\nDieser Kurs nutzt keine Gruppen.` : null;
        const dc = { curso: cu.fullname, grupos: [], otros: [] };
        datos.cursos.push(dc);
        const partes = [`# ${cu.fullname}`];
        if (!mios.length) partes.push("Du gehörst in diesem Kurs zu keiner Gruppe.");
        for (const g of mios) {
          const miembros = await m.participantes(cu.id, g.id).catch(() => []);
          const nombres = miembros
            .filter((u) => !esProfesor(u))
            .map((u) => (u.id === userid ? `${u.fullname} (du)` : u.fullname))
            .sort((x, y) => anonimo.aplicar(x).localeCompare(anonimo.aplicar(y)));
          const titulo = /^(gruppe|grupo)\b/i.test(g.name) ? g.name : `Gruppe ${g.name}`;
          dc.grupos.push({
            nombre: titulo,
            integrantes: miembros
              .filter((u) => !esProfesor(u))
              .map((u) => ({ nombre: u.fullname, tu: u.id === userid }))
              .sort((x, y) => anonimo.aplicar(x.nombre).localeCompare(anonimo.aplicar(y.nombre))),
          });
          partes.push(`## ${titulo} (${nombres.length} Mitglieder)`, ...nombres.map((n) => `- ${n}`));
        }
        const otros = todos.filter((g) => !mios.some((x) => x.id === g.id));
        dc.otros = otros.map((g) => g.name);
        if (otros.length) partes.push(`Weitere Gruppen im Kurs: ${otros.map((g) => g.name).join(", ")} (Moodle zeigt Studierenden deren Mitglieder nicht).`);
        return partes.join("\n");
      }),
    );
    const txt = bloques.filter(Boolean).join("\n\n");
    datos.cursos.sort((a, b) => cursos.findIndex((x) => x.fullname === a.curso) - cursos.findIndex((x) => x.fullname === b.curso));
    return { texto: txt || "Du gehörst in deinen Kursen zu keiner Gruppe.", datos };
  },
  { ui: "grupos" },
);

/** Welche Moodle-Funktionen jeder Teil des MCP braucht. */
const FUNCIONALIDADES = [
  ["Kurse und Inhalte", ["core_enrol_get_users_courses", "core_course_get_contents"]],
  ["Abgaben und Fristen", ["core_calendar_get_action_events_by_timesort", "mod_assign_get_assignments", "mod_assign_get_submission_status"]],
  ["Tests", ["mod_quiz_get_quizzes_by_courses", "mod_quiz_get_user_quiz_attempts", "mod_quiz_get_user_best_grade"]],
  ["Bewertungen", ["gradereport_user_get_grade_items"]],
  ["Durchsicht von Tests", ["mod_quiz_get_attempt_review", "mod_quiz_get_combined_review_options"]],
  ["Neuigkeiten", ["core_course_get_updates_since"]],
  ["Kalender und Abonnement", ["core_calendar_get_calendar_events", "core_calendar_get_calendar_export_token"]],
  ["Notenübersicht", ["gradereport_overview_get_course_grades"]],
  ["Vollständige Unterhaltungen", ["core_message_get_conversation_messages"]],
  ["Anwesenheit (mobile Ansicht)", ["tool_mobile_get_content"]],
  ["Foren und Ankündigungen", ["mod_forum_get_forums_by_courses", "mod_forum_get_forum_discussions", "mod_forum_get_discussion_posts"]],
  ["Benachrichtigungen und Mitteilungen", ["message_popup_get_popup_notifications", "core_message_get_conversations"]],
  ["Teilnehmer/innen und Gruppen", ["core_enrol_get_enrolled_users", "core_group_get_course_user_groups", "core_group_get_groups_for_selector"]],
  ["Schreiben: Abgaben", ["mod_assign_save_submission", "mod_assign_submit_for_grading", "mod_assign_remove_submission", "core_files_get_unused_draft_itemid"]],
  ["Schreiben: Mitteilungen", ["core_message_send_messages_to_conversation", "core_message_send_instant_messages"]],
  ["Schreiben: Foren", ["mod_forum_add_discussion_post", "mod_forum_add_discussion", "mod_forum_update_discussion_post", "mod_forum_delete_post"]],
  ["Eingeschränkter Modus: Tests", ["mod_quiz_start_attempt", "mod_quiz_get_attempt_data", "mod_quiz_save_attempt", "mod_quiz_process_attempt", "mod_quiz_get_attempt_summary"]],
];

herramienta(
  "estado_conexion",
  "Diagnose, wenn etwas nicht klappt: Token, Moodle-Version, Modus und unterstützte Funktionen.",
  {},
  async () => {
    const m = moodle();
    let s;
    try {
      s = await m.llamar("core_webservice_get_site_info");
    } catch (e) {
      return `❌ Keine Verbindung zu ${m.url}.\n${e.message}\n${ayudaError(e) ?? ""}`.trim();
    }
    const disponibles = new Set((s.functions ?? []).map((f) => f.name));
    const filas = FUNCIONALIDADES.map(([nombre, fns]) => {
      const faltan = fns.filter((f) => !disponibles.has(f));
      const esEscritura = nombre.startsWith("Schreiben");
      const estado = faltan.length === 0 ? "✅" : faltan.length === fns.length ? "❌" : "⚠";
      const nota = esEscritura && !MODO_ESCRITURA ? " (Schreibmodus ausgeschaltet)" : "";
      return `${estado} ${nombre}${nota}${faltan.length ? ` · es fehlen: ${faltan.join(", ")}` : ""}`;
    });
    const usadas = [...FUNCIONES_LECTURA, "tool_mobile_get_content", ...(MODO_ESCRITURA ? FUNCIONES_ESCRITURA : [])];
    return [
      "# Verbindungsstatus",
      `✅ Token gültig · Konto: ${s.fullname}`,
      `Seite: ${s.sitename} · ${s.siteurl}`,
      `Moodle ${s.release}`,
      `Modus: ${MODO_ESCRITURA ? "Lesen + SCHREIBEN (mit Bestätigung)" : "nur Lesen"}${MODO_RESTRINGIDO ? " + EINGESCHRÄNKT (Tests)" : ""}`,
      ...(anonimo.activo
        ? [`Anonymer Modus: ${anonimo.porAlias.size} Mitstudierende als Alias${anonimo.sinLista ? ` · ⚠ in ${anonimo.sinLista} Kurs(en) ist die Teilnehmerliste nicht lesbar, Namen daraus können stehen bleiben` : ""}`]
        : []),
      ...(MODO_RESTRINGIDO ? ["", AVISO, ""] : []),
      `Hochladen von Dateien: ${s.uploadfiles ? `erlaubt (max. ${Math.round((s.usermaxuploadfilesize ?? 0) / 1048576)} MB pro Datei)` : "nicht erlaubt"}`,
      `Für dein Token verfügbare Funktionen der Seite: ${disponibles.size} · das MCP nutzt ${usadas.filter((f) => disponibles.has(f)).length}/${usadas.length}`,
      "",
      "## Was in diesem Moodle funktioniert",
      ...filas,
      ...(() => {
        const ocultas = noSoportadas(HERRAMIENTAS.map((h) => h.nombre), funcionesDelSitio(s));
        const lista = Object.entries(ocultas).map(([h, fs]) => `- ${h} · es fehlt ${fs.join(", ")}`);
        if (!lista.length) return [];
        return ["", ocultarActivo() ? "## In diesem Moodle ausgeblendete Werkzeuge (würden hier nicht funktionieren)" : "## Werkzeuge, die in diesem Moodle nicht funktionieren", ...lista];
      })(),
      "",
      "Hinweis: Moodle teilt nicht mit, wann das Token abläuft; ist es so weit, melden die Werkzeuge das und erklären die Erneuerung.",
    ].join("\n");
  },
);

registrarEstudio({ herramienta, moodle, resolverCurso, remoto: MODO_REMOTO });
// Phase 3: Organisation (nur Lesen).
registrarOrganizacion({ herramienta, moodle, resolverCurso, remoto: MODO_REMOTO });

herramienta(
  "archivos_privados",
  "Meine eigenen Dateien in Moodle („Meine Dateien“).",
  {},
  async () => {
    const fs = await moodle().archivosPrivados();
    const datos = {
      url: `${moodle().url}/user/files.php`,
      archivos: fs.map((f) => ({ nombre: f.filename, carpeta: f.filepath || "/", tamano: f.filesize ?? 0, fecha: f.timemodified ?? null, url: enlaceNavegador(f.url) })),
    };
    if (!fs.length) return { datos, texto: "Du hast keine eigenen Dateien. Du kannst sie über die Moodle-App (Menü → Dateien) oder im Web (Meine Dateien) hochladen." };
    const texto = ["# Meine Dateien", ...fs.map((f) => `- ${f.ruta} (${Math.ceil((f.filesize ?? 0) / 1024)} KB · ${fecha(f.timemodified)})`), "", "Zum Abgeben: preparar_entrega mit privados=[\"Name\"]."].join("\n");
    return { texto, datos };
  },
  { ui: "archivos" },
);

// Token aus dem Chat erneuern (nur Remote-Modus): temporärer Link zur Seite „Moodle verbinden“.
if (MODO_REMOTO)
  herramienta(
    "conectar_moodle",
    "Erneuert den Moodle-Zugang, wenn das Token abläuft oder gewechselt werden soll: liefert einen temporären Link (15 min, einmal nutzbar) zu einer Seite für die Anmeldung (Microsoft/Google oder Anmeldename und Passwort). Das Passwort läuft nie durch den Chat.",
    {},
    async () => {
      const s = sitios.buscar(sitios.activo);
      const l = enlaces.conectar({ sitio: s.nombre });
      return [
        `🔑 [Moodle verbinden](${l.url}) · einmal nutzbar, 15 min gültig`,
        "",
        "Wenn deine Hochschule Microsoft oder Google nutzt: Die Seite hat einen Anmeldeknopf; danach musst du einen Link moodlemobile://… kopieren und einfügen (am Computer geht das leichter).",
        `Danach gilt das neue Token sofort${persistencia.tipo === "render" ? " und wird in Render gespeichert (automatisches Redeployment)" : persistencia.tipo === "archivo" ? " und wird auf dem Server gespeichert" : "; ⚠ dieser Server hält es nur im Arbeitsspeicher (richte RENDER_API_KEY oder MOODLE_DATOS ein)"}.`,
        "Gib den Link unverändert weiter: Er ist privat.",
      ].join("\n");
    },
  );

// Werkzeuge, die Moodle verändern: nur, wenn sie ausdrücklich aktiviert wurden.
const confirmaciones = MODO_ESCRITURA ? registrarEscritura({ herramienta, moodle, resolverTarea, resolverCurso, resolverAlias: (t) => anonimo.resolver(t), remoto: MODO_REMOTO }) : null;

// Anwesenheit: Lesen immer; Erfassen nur im Schreibmodus (nutzt dieselben Bestätigungscodes).
registrarAsistencia({ herramienta, moodle, resolverCurso, confirmaciones, escritura: MODO_ESCRITURA });

// Phase 6: eingeschränkter Modus (Tests). Standardmäßig aus; siehe restringido.js.
if (MODO_RESTRINGIDO && confirmaciones) registrarRestringido({ herramienta, moodle, resolverCurso, confirmaciones });

// Mehrere Moodles: Beim Wechsel der Seite verfallen die dort vorbereiteten Aktionen.
sitios.alCambiar.push(() => confirmaciones?.pendientes.clear());
// Jedes Moodle unterstützt andere Funktionen: Beim Wechsel wird neu entschieden, welche Werkzeuge sichtbar sind.
sitios.alCambiar.push(() => {
  for (const ajustar of AJUSTES) ajustar().catch(() => {});
});
if (sitios.lista.length > 1) {
  herramienta("sitios", "Listet die eingerichteten Moodle-Seiten auf (z. B. Universität und Institut) und zeigt, welche aktiv ist.", {}, async () =>
    [
      "# Moodle-Seiten",
      ...sitios.lista.map((s) => `- ${s.nombre === sitios.activo ? "▶" : " "} ${s.nombre} · ${s.url}`),
      "",
      "Alle Werkzeuge nutzen die aktive Seite (▶). Wechseln mit cambiar_sitio.",
    ].join("\n"),
  );
  herramienta(
    "cambiar_sitio",
    "Wechselt die aktive Moodle-Seite. Vorbereitete, noch nicht bestätigte Aktionen der bisherigen Seite verfallen.",
    { nombre: z.string().describe("Name der Seite (siehe sitios)") },
    async ({ nombre }) => {
      const s = sitios.usar(nombre);
      const info = await moodle().sitio().catch((e) => ({ error: e.message }));
      return info.error ? `Aktive Seite: ${s.nombre} (${s.url}), aber die Verbindung ist fehlgeschlagen: ${info.error}` : `▶ Aktive Seite: ${s.nombre} · ${info.sitename} · Konto ${info.fullname}`;
    },
  );
}

if (MODO_REMOTO) {
  // HTTP-Server für claude.ai (Web und mobil): ein MCP-Server pro Sitzung.
  const { iniciarRemoto, generarClave } = await import("./remoto.js");
  if (process.argv.includes("--nueva-clave")) {
    console.log(`MOODLE_REMOTO_CLAVE=${generarClave()}`);
    process.exit(0);
  }
  await iniciarRemoto(crearServidor, { escritura: MODO_ESCRITURA, conexion: { sitios, persistencia } });
} else {
  await crearServidor().connect(new StdioServerTransport());
}
