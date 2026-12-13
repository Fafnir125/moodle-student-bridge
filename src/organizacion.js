// Phase 3: Organisation (liest Moodle nur).
//   calendario (+ .ics und Abonnement) · resumen_notas · trabajos_atrasados · ver_conversacion

import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";
import { MoodleError, faltan, fecha, hace, htmlATexto, normalizar } from "./moodle.js";
import { analizarTarea } from "./escritura.js";
import { nombreEvento } from "./resumen.js";
import { enlaces } from "./enlaces.js";

/** „(SOF) PHYSIK - A“ → „PHYSIK“ */
export const nombreMateria = (c) => (c?.fullname ?? "").replace(/^\([^)]*\)\s*/, "").replace(/\s+-\s+[A-Z0-9]{1,3}$/, "").trim() || c?.shortname || "";

const TZ = () => process.env.MOODLE_TZ || undefined;

/** Führt fn für items mit höchstens `n` gleichzeitig aus (um Moodle nicht zu überlasten). */
export async function enParalelo(items, n, fn) {
  const salida = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        salida[k] = await fn(items[k], k);
      }
    }),
  );
  return salida;
}

// ------------------------------------------------------------------ Kalender

const TIPO_EVENTO = {
  due: "📝 Abgabe",
  gradingdue: "Bewertung ausstehend",
  open: "🟢 Öffnet",
  close: "🔴 Schließt",
  attendance: "🏫 Unterricht (Anwesenheit)",
  course: "📌 Kurstermin",
  site: "🏛 Termin der Hochschule",
  user: "👤 Persönlich",
  group: "👥 Gruppe",
  category: "📌 Termin des Kursbereichs",
  expectcompletionon: "Abschließen",
};

export function categoriaEvento(e) {
  if (e.eventtype === "attendance" || e.modulename === "attendance") return "clases";
  if (e.modulename === "quiz") return "examenes";
  if (["due", "gradingdue"].includes(e.eventtype) || e.modulename === "assign") return "entregas";
  return "otros";
}

const dosDigitos = (n) => String(n).padStart(2, "0");
const fechaIcs = (ts) => {
  const d = new Date(ts * 1000);
  return `${d.getUTCFullYear()}${dosDigitos(d.getUTCMonth() + 1)}${dosDigitos(d.getUTCDate())}T${dosDigitos(d.getUTCHours())}${dosDigitos(d.getUTCMinutes())}${dosDigitos(d.getUTCSeconds())}Z`;
};
const escaparIcs = (s = "") => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
/** Bricht Zeilen nach 75 Oktetten um, wie RFC 5545 verlangt (ohne UTF-8-Zeichen zu zerteilen). */
function plegar(linea) {
  const partes = [];
  let actual = "";
  for (const ch of linea) {
    if (Buffer.byteLength(actual + ch) > (partes.length ? 74 : 75)) {
      partes.push(actual);
      actual = "";
    }
    actual += ch;
  }
  partes.push(actual);
  return partes.join("\r\n ");
}

/** Erzeugt einen iCalendar-Kalender (.ics) mit Erinnerungen 1 Tag und 3 h vor jeder Abgabe/Schließung. */
export function generarIcs(eventos, { host = "moodle", cursos = new Map(), ahora = Date.now() / 1000 } = {}) {
  const l = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//moodle-student-bridge//DE", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Moodle"];
  for (const e of eventos) {
    const curso = cursos.get(e.courseid);
    const fin = e.timestart + Math.max(e.timeduration || 0, e.timeduration ? 0 : 15 * 60);
    l.push(
      "BEGIN:VEVENT",
      `UID:moodle-${e.id}@${host}`,
      `DTSTAMP:${fechaIcs(ahora)}`,
      `DTSTART:${fechaIcs(e.timestart)}`,
      `DTEND:${fechaIcs(fin)}`,
      plegar(`SUMMARY:${escaparIcs(`${curso ? `[${nombreMateria(curso)}] ` : ""}${nombreEvento(e)}`)}`),
      plegar(`DESCRIPTION:${escaparIcs(htmlATexto(e.description ?? "").slice(0, 1000))}`),
      ...(e.url ? [plegar(`URL:${e.url}`)] : []),
      ...(e.location ? [plegar(`LOCATION:${escaparIcs(e.location)}`)] : []),
    );
    if (["entregas", "examenes"].includes(categoriaEvento(e)) && e.eventtype !== "open")
      for (const antes of ["-P1D", "-PT3H"]) l.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escaparIcs(nombreEvento(e))}`, `TRIGGER:${antes}`, "END:VALARM");
    l.push("END:VEVENT");
  }
  l.push("END:VCALENDAR");
  return l.join("\r\n") + "\r\n";
}

// ------------------------------------------------------------------ Registrierung

export function registrarOrganizacion({ herramienta, moodle, resolverCurso, remoto = false }) {
  herramienta(
    "calendario",
    "Vollständiger Kalender: Abgaben, Öffnen und Schließen von Tests, Termine mit Anwesenheit sowie Termine des Kurses oder der Hochschule, Tag für Tag. Kann ihn als .ics exportieren oder den offiziellen Moodle-Abolink für Google Kalender/Outlook liefern.",
    {
      dias: z.number().int().min(1).max(120).default(14).describe("Tage im Voraus"),
      curso: z.string().optional(),
      tipo: z.enum(["todo", "entregas", "examenes", "clases"]).default("todo"),
      exportar_ics: z.boolean().default(false).describe("Eine .ics-Datei mit diesen Terminen speichern (mit Erinnerungen 1 Tag und 3 h vorher)"),
      suscripcion: z.boolean().default(false).describe("Den offiziellen Moodle-Link zum Abonnieren liefern (aktualisiert sich selbst)"),
    },
    async ({ dias = 14, curso, tipo = "todo", exportar_ics = false, suscripcion = false }) => {
      const m = moodle();
      const c = await resolverCurso(curso);
      const cursos = c ? [c] : await m.cursos();
      const porId = new Map(cursos.map((x) => [x.id, x]));
      const ahora = Math.floor(Date.now() / 1000);
      // Das Widget zeigt den ganzen Monat: Deshalb werden auch vergangene Termine des Monats abgefragt (mit einem Tag
      // Spielraum für die Zeitzone) und alles bis Monatsende; der Text zeigt weiterhin nur die „nächsten N Tage“.
      const hoy = new Date();
      const inicioMes = Math.floor(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), 1) / 1000) - 86400;
      const finMes = Math.floor(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() + 1, 1) / 1000) + 86400;
      const r = await m.llamar("core_calendar_get_calendar_events", {
        events: { courseids: cursos.map((x) => x.id) },
        options: { userevents: 1, siteevents: c ? 0 : 1, timestart: Math.min(ahora - 3600, inicioMes), timeend: Math.max(ahora + dias * 86400, finMes) },
      });
      const delMes = (r.events ?? [])
        .filter((e) => e.visible !== 0 && (!c || e.courseid === c.id || !e.courseid))
        .filter((e) => tipo === "todo" || categoriaEvento(e) === tipo)
        .sort((a, b) => a.timestart - b.timestart);
      const eventos = delMes.filter((e) => e.timestart + (e.timeduration || 0) >= ahora - 3600 && e.timestart <= ahora + dias * 86400);

      const partes = [`# Kalender · nächste ${dias} Tage${c ? ` · ${c.fullname}` : ""}${tipo !== "todo" ? ` · ${tipo}` : ""}`];
      if (!eventos.length) partes.push("In diesem Zeitraum gibt es keine Termine.");
      let dia = "";
      for (const e of eventos) {
        const d = new Date(e.timestart * 1000).toLocaleDateString("de", { timeZone: TZ(), weekday: "long", day: "numeric", month: "long" });
        if (d !== dia) partes.push("", `## ${d}`);
        dia = d;
        const hora = new Date(e.timestart * 1000).toLocaleTimeString("de", { timeZone: TZ(), hour: "2-digit", minute: "2-digit" });
        const dur = e.timeduration ? ` (${Math.round(e.timeduration / 60)} min)` : "";
        const tipoTxt = TIPO_EVENTO[e.eventtype] ?? e.eventtype;
        partes.push(`- ${hora}${dur} · ${tipoTxt} · ${nombreEvento(e)}${porId.get(e.courseid) ? ` — ${nombreMateria(porId.get(e.courseid))}` : ""}${e.location ? ` · 📍 ${e.location}` : ""}`);
      }

      if (exportar_ics && remoto && eventos.length) {
        const nombre = `calendario-moodle${c ? `-${c.id}` : ""}.ics`;
        const ics = generarIcs(eventos, { host: new URL(m.url).host, cursos: porId });
        const l = enlaces.descarga(async () => ({ nombre, tipo: "text/calendar; charset=utf-8", datos: Buffer.from(ics) }), { nombre });
        partes.push("", `📅 [Herunterladen: ${nombre}](${l.url}) · einmal nutzbarer Link, 15 min gültig. Öffne ihn am Handy, um ihn in deinen Kalender zu übernehmen (das ist eine Kopie: Sie aktualisiert sich nicht; nutze dafür suscripcion=true).`);
      }
      if (exportar_ics && !remoto && eventos.length) {
        const base = resolve(process.env.MOODLE_DESCARGAS || join(homedir(), "Downloads", "moodle-student-bridge"));
        await mkdir(base, { recursive: true });
        const ruta = join(base, `calendario-moodle${c ? `-${c.id}` : ""}.ics`);
        await writeFile(ruta, generarIcs(eventos, { host: new URL(m.url).host, cursos: porId }));
        partes.push("", `📅 Exportiert: ${ruta}`, "Öffne oder importiere die Datei in Google Kalender (Einstellungen → Importieren) oder Outlook. Das ist eine Kopie: Sie aktualisiert sich nicht.");
      }
      if (suscripcion) {
        const { userid } = await m.sitio();
        const t = await m.llamar("core_calendar_get_calendar_export_token", {});
        const url = `${m.url}/calendar/export_execute.php?userid=${userid}&authtoken=${t.token}&preset_what=all&preset_time=recentupcoming`;
        partes.push(
          "",
          "🔗 Abolink (offiziell von Moodle, aktualisiert sich selbst):",
          url,
          "Google Kalender → Weitere Kalender → + → Per URL. ⚠ Mit diesem Link kann man deinen Kalender sehen: Teile ihn nicht.",
        );
      }
      const datos = {
        dias,
        curso: c?.fullname ?? null,
        calendario: `${m.url}/calendar/view.php?view=month`,
        eventos: delMes.map((e) => ({
          nombre: nombreEvento(e),
          curso: porId.get(e.courseid) ? nombreMateria(porId.get(e.courseid)) : "",
          tipo: categoriaEvento(e),
          etiqueta: (TIPO_EVENTO[e.eventtype] ?? e.eventtype ?? "").replace(/^\P{L}+/u, ""),
          inicio: e.timestart,
          duracion: e.timeduration || 0,
          lugar: e.location || null,
          url: `${m.url}/calendar/view.php?view=day&time=${e.timestart}`,
        })),
      };
      return { texto: partes.join("\n"), datos };
    },
    { ui: "calendario" },
  );

  herramienta(
    "resumen_notas",
    "Gesamtnote ALLER deiner Fächer in einem Aufruf, aufsteigend sortiert, um zu sehen, wo es am meisten hakt. Für Einzelheiten zu einem Fach nutze calificaciones.",
    {},
    async () => {
      const m = moodle();
      const [r, cursos] = await Promise.all([m.llamar("gradereport_overview_get_course_grades", {}), m.cursos()]);
      const porId = new Map(cursos.map((x) => [x.id, x]));
      const filas = (r.grades ?? [])
        .filter((g) => porId.has(g.courseid))
        .map((g) => ({ ...g, curso: porId.get(g.courseid), num: g.rawgrade == null || g.rawgrade === "" ? null : Number(g.rawgrade) }))
        .sort((a, b) => (a.num ?? Infinity) - (b.num ?? Infinity));
      const conNota = filas.filter((f) => f.num != null);
      const promedio = conNota.length ? conNota.reduce((s, f) => s + f.num, 0) / conNota.length : null;
      const datos = {
        promedio,
        materias: filas.map((f) => ({
          materia: nombreMateria(f.curso),
          nota: f.grade && f.grade !== "-" ? f.grade : null,
          num: f.num,
          puesto: f.rank ?? null,
          url: `${m.url}/grade/report/user/index.php?id=${f.courseid}`,
        })),
      };
      if (!filas.length) return { texto: "Noch keine Bewertungen sichtbar.", datos };
      const texto = [
        "# Notenübersicht",
        ...filas.map((f) => `- ${nombreMateria(f.curso)}: ${f.grade && f.grade !== "-" ? f.grade : "ohne Note"}${f.rank ? ` · Rang ${f.rank}` : ""}`),
        "",
        promedio != null ? `Einfacher Durchschnitt der Fächer mit Note: ${promedio.toFixed(2)}` : "",
        conNota.length ? `Niedrigste: ${nombreMateria(conNota[0].curso)} (${conNota[0].grade}). Frage nach den „Bewertungen“ dieses Fachs, um Einzelheiten zu sehen.` : "",
        "Hinweis: Das ist der Gesamtwert, den Moodle gerade zeigt; noch nicht bewertete Aktivitäten fehlen eventuell.",
      ]
        .filter(Boolean)
        .join("\n");
      return { texto, datos };
    },
    { ui: "notas" },
  );

  herramienta(
    "trabajos_atrasados",
    "Was im Zeitraum fällig war und nicht abgegeben wurde: Aufgaben, die du NOCH (verspätet) abgeben kannst, und solche, bei denen es nicht mehr geht (letzte Abgabemöglichkeit vorbei), nicht abgegebene Entwürfe und geschlossene Tests ohne Versuch.",
    {
      dias: z.number().int().min(1).max(365).default(120).describe("N Tage zurückblicken"),
      curso: z.string().optional(),
    },
    async ({ dias = 120, curso }) => {
      const m = moodle();
      const c = await resolverCurso(curso);
      const ahora = Math.floor(Date.now() / 1000);
      const desde = ahora - dias * 86400;
      const tareas = (await m.tareas(c ? [c.id] : undefined)).filter((t) => t.duedate && t.duedate < ahora && t.duedate >= desde);
      const analisis = await enParalelo(tareas, 6, (t) => analizarTarea(m, t, ahora).catch(() => null));
      const recuperables = [];
      const perdidas = [];
      const borradores = [];
      const datos = { dias, recuperables: [], borradores: [], perdidas: [], cuestionarios: [] };
      tareas.forEach((t, i) => {
        const a = analisis[i];
        if (!a || (!a.archivosOn && !a.textoOn)) return; // ohne Online-Abgabe
        if (a.status === "submitted" || a.la.graded || a.la.gradingstatus === "graded") return;
        const linea = `- [${t.id}] ${t.name} — ${nombreMateria({ fullname: t.curso })} · war fällig am ${fecha(t.duedate)} (${hace(t.duedate)})`;
        const base = { nombre: t.name, curso: nombreMateria({ fullname: t.curso }), vencio: t.duedate, url: `${m.url}/mod/assign/view.php?id=${t.cmid}` };
        if (a.status === "draft") datos.borradores.push({ ...base, bloqueada: a.bloqueos.length > 0, entregar: a.bloqueos.length ? null : m.enlaceEntrega(t.cmid) });
        else if (!a.bloqueos.length) datos.recuperables.push({ ...base, corte: t.cutoffdate || null, entregar: m.enlaceEntrega(t.cmid) });
        else datos.perdidas.push({ ...base, motivo: a.bloqueos[0] });
        if (a.status === "draft") borradores.push(`${linea}\n  Liegt als ENTWURF vor: „Zur Bewertung abgeben“ fehlt noch.${a.bloqueos.length ? " ⛔ Abgabe nicht mehr möglich." : ""}`);
        else if (!a.bloqueos.length) recuperables.push(`${linea}\n  ${t.cutoffdate ? `Abgabe möglich bis ${fecha(t.cutoffdate)} (${faltan(t.cutoffdate)})` : "Moodle nimmt die Abgabe noch an"} · gilt als verspätet`);
        else perdidas.push(`${linea}\n  ${a.bloqueos[0]}`);
      });

      const qs = (await m.cuestionarios(c ? [c.id] : undefined)).filter((q) => q.timeclose && q.timeclose < ahora && q.timeclose >= desde);
      const estados = await enParalelo(qs, 6, (q) => m.estadoCuestionario(q.id));
      const sinIntento = qs.filter((q, i) => estados[i].intentos && !estados[i].intentos.some((x) => x.state === "finished"));

      datos.cuestionarios = sinIntento.map((q) => ({ nombre: q.name, curso: nombreMateria({ fullname: q.curso }), cerro: q.timeclose }));
      datos.revisadas = { tareas: tareas.length, cuestionarios: qs.length };
      const total = recuperables.length + perdidas.length + borradores.length + sinIntento.length;
      if (!total) return { datos, texto: `🎉 Nichts überfällig in den letzten ${dias} Tagen (geprüft: ${tareas.length} Aufgaben und ${qs.length} Tests).` };
      const texto = [
        `# Überfällige Arbeiten · letzte ${dias} Tage`,
        ...(recuperables.length ? ["", `## ✅ Kannst du noch abgeben (${recuperables.length})`, ...recuperables] : []),
        ...(borradores.length ? ["", `## ⚠ Als Entwurf, nicht abgegeben (${borradores.length})`, ...borradores] : []),
        ...(perdidas.length ? ["", `## ⛔ Abgabe nicht mehr möglich (${perdidas.length})`, ...perdidas] : []),
        ...(sinIntento.length ? ["", `## ⛔ Geschlossene Tests ohne Versuch (${sinIntento.length})`, ...sinIntento.map((q) => `- ${q.name} — ${nombreMateria({ fullname: q.curso })} · geschlossen am ${fecha(q.timeclose)}`)] : []),
        "",
        `Geprüft: ${tareas.length} Aufgaben und ${qs.length} Tests. Aufgaben ohne Online-Abgabe zählen nicht mit.`,
      ].join("\n");
      return { texto, datos };
    },
    { ui: "atrasados" },
  );

  herramienta(
    "ver_conversacion",
    "Liest eine vollständige Unterhaltung (nicht nur die letzte Nachricht). Über die Unterhaltungs-ID, den Namen der Person oder „ich“ für deine persönlichen Notizen. Markiert Nachrichten nicht als gelesen.",
    {
      conversacion: z.string().describe("Unterhaltungs-ID, Teil des Namens der Person oder „ich“"),
      limite: z.number().int().min(1).max(100).default(30),
    },
    async ({ conversacion, limite = 30 }) => {
      const m = moodle();
      const { userid } = await m.sitio();
      const q = String(conversacion).trim();
      let id;
      let titulo;
      if (/^(ich|notizen|meine notizen|yo|mi|mí|notas|self)$/i.test(q)) {
        id = (await m.llamar("core_message_get_self_conversation", { userid })).id;
        titulo = "Deine persönlichen Notizen";
      } else {
        const convs = await m.conversaciones(50);
        const nombreDe = (cv) => cv.name || cv.members.filter((x) => x.id !== userid).map((x) => x.fullname).join(", ");
        let hallados = /^\d+$/.test(q) ? convs.filter((cv) => cv.id === Number(q)) : [];
        if (!hallados.length) hallados = convs.filter((cv) => normalizar(nombreDe(cv)).includes(normalizar(q)));
        if (!hallados.length) throw new MoodleError(`Keine Unterhaltung gefunden mit „${q}“. Nutze mensajes für die Liste.`);
        if (hallados.length > 1) throw new MoodleError(`„${q}“ passt auf mehrere:\n${hallados.map((cv) => `- [${cv.id}] ${nombreDe(cv)}`).join("\n")}`);
        id = hallados[0].id;
        titulo = nombreDe(hallados[0]) || `Unterhaltung ${id}`;
      }
      const r = await m.llamar("core_message_get_conversation_messages", { currentuserid: userid, convid: id, newest: 1, limitnum: limite });
      const nombres = new Map((r.members ?? []).map((x) => [x.id, x.fullname]));
      const msgs = [...(r.messages ?? [])].reverse();
      const datos = {
        titulo,
        url: `${m.url}/message/index.php?convid=${id}`,
        mensajes: msgs.map((x) => ({
          autor: x.useridfrom === userid ? "Du" : nombres.get(x.useridfrom) ?? `Konto ${x.useridfrom}`,
          tuyo: x.useridfrom === userid,
          fecha: x.timecreated,
          texto: htmlATexto(x.text).slice(0, 4000),
        })),
      };
      if (!msgs.length) return { texto: `# ${titulo}\n(keine Nachrichten)`, datos };
      const texto = [
        `# ${titulo} · letzte ${msgs.length} Nachrichten`,
        ...msgs.map((x) => `\n**${x.useridfrom === userid ? "Du" : nombres.get(x.useridfrom) ?? `Konto ${x.useridfrom}`}** · ${fecha(x.timecreated)}\n${htmlATexto(x.text)}`),
      ].join("\n");
      return { texto, datos };
    },
    { ui: "conversacion" },
  );
}
