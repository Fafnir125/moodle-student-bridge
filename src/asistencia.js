// Anwesenheit (Plugin mod_attendance). Moodle bietet dem mobilen Dienst dafür keine Funktionen an, aber die
// offizielle App zeigt sie mit tool_mobile_get_content (mobile Ansichten des Plugins). Wir nutzen dasselbe:
//  - mobile_view_activity        → Statistik und offene Termine zum Erfassen (lesen)
//  - mobile_user_form            → verfügbare Status zum Erfassen (lesen)
//  - mobile_view_activity+status → erfasst die Anwesenheit (schreiben, mit Bestätigung)

import { z } from "zod";
import { MoodleError, fecha, htmlATexto, normalizar } from "./moodle.js";

const ETIQUETAS = {
  sessionscompleted: "Erfasste Termine",
  pointssessionscompleted: "Punkte in erfassten Terminen",
  percentagesessionscompleted: "Prozent in erfassten Terminen",
  sessionstotal: "Termine insgesamt",
  pointsallsessions: "Punkte über alle Termine",
  percentageallsessions: "Prozent über alle Termine",
  maxpossiblepoints: "Höchstmögliche Punktzahl",
  maxpossiblepercentage: "Höchstmöglicher Prozentsatz",
};

const decodificar = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
export const numero = (s) => {
  const n = parseFloat(String(s ?? "").replace("%", "").replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const fraccion = (s) => {
  const m = String(s ?? "").match(/([\d.,]+)\s*\/\s*([\d.,]+)/);
  return m ? { valor: numero(m[1]), max: numero(m[2]) } : null;
};

/** Mobile Ansicht einer Anwesenheit → { Beschreibung, offene Termine zum Erfassen, Statistik }. */
export function parsearVistaAsistencia(html = "") {
  const h = html.replace(/\s+/g, " ");
  const descripcion = htmlATexto(decodificar(h.match(/description="([^"]*)"/)?.[1] ?? ""));
  const sesiones = [...h.matchAll(/<h2>([^<]*)<\/h2>[\s\S]*?method="mobile_user_form" \[args\]="\{([^}]*)\}"/g)].map((m) => ({
    cuando: m[1].trim(),
    sessid: Number(m[2].match(/sessid:\s*(\d+)/)?.[1]),
  }));
  const stats = {};
  for (const m of h.matchAll(/'plugin\.mod_attendance\.([a-z]+)' \| translate \}\}\s*<\/ion-col>\s*<ion-col[^>]*>\s*([^<]*?)\s*<\/ion-col>/g)) stats[m[1]] = m[2].trim();
  return { descripcion, sesiones, stats };
}

/** Erfassungsformular → mögliche Status und ob ein Kennwort für den Termin verlangt wird. */
export function parsearFormularioAsistencia(html = "") {
  const h = html.replace(/\s+/g, " ");
  const estados = [...h.matchAll(/<ion-label>([^<]+)<\/ion-label>\s*<ion-radio[^>]*value="(\d+)"/g)].map((m) => ({ id: Number(m[2]), nombre: m[1].trim() }));
  const requiereClave = /name="studentpass"|\[\(ngModel\)\]="studentpass"/.test(h);
  const aviso = /<ion-radio/.test(h) ? "" : htmlATexto(h.replace(/<core-course-module-description[\s\S]*?<\/core-course-module-description>/, ""));
  return { estados, requiereClave, aviso };
}

/**
 * Lage gegenüber einer Schwelle (z. B. 70 %). Nutzt die Punkte aus Moodle: Jede Fehlzeit kostet die
 * Punkte eines Termins (Annahme: Eine Fehlzeit zählt 0 Punkte).
 */
export function evaluarAsistencia(stats, umbral = asistenciaMinima()) {
  const registradas = numero(stats.sessionscompleted) ?? 0;
  const total = numero(stats.sessionstotal) ?? registradas;
  const pts = fraccion(stats.pointssessionscompleted);
  const maxPosible = fraccion(stats.maxpossiblepoints);
  const actual = numero(stats.percentagesessionscompleted);
  const maxPct = numero(stats.maxpossiblepercentage);
  const restantes = Math.max(0, total - registradas);
  const porSesion = pts && registradas ? pts.max / registradas : maxPosible && total ? maxPosible.max / total : null;
  let faltasPermitidas = null;
  if (maxPosible && porSesion) faltasPermitidas = Math.max(-1, Math.floor((maxPosible.valor - (umbral / 100) * maxPosible.max) / porSesion + 1e-9));
  let estado;
  if (!total) estado = "vacia";
  else if (maxPct != null && maxPct < umbral) estado = "perdida";
  else if (actual != null && actual < umbral) estado = "riesgo";
  else if (faltasPermitidas != null && faltasPermitidas <= 1 && restantes > 0) estado = "justo";
  else estado = "ok";
  return { registradas, total, restantes, actual, maxPct, faltasPermitidas: faltasPermitidas == null ? null : Math.min(faltasPermitidas, restantes), estado };
}

/** Verlangte Mindestanwesenheit (MOODLE_ASISTENCIA_MINIMA, Standard 70 %; 0 = die Hochschule verlangt keine). */
export function asistenciaMinima() {
  const v = process.env.MOODLE_ASISTENCIA_MINIMA;
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) && n >= 0 && n <= 100 ? n : 70;
}

/**
 * Gesamtwert eines Fachs: einfacher Mittelwert der Prozentsätze seiner Anwesenheiten (z. B. erste und zweite
 * Semesterhälfte). Bei nur einer Anwesenheit ist sie selbst der Gesamtwert.
 */
export function totalAsistencia(actividades, umbral) {
  const con = actividades.filter((a) => a.porcentaje != null);
  if (!con.length) return null;
  const prom = (k) => Math.round((con.reduce((s, a) => s + (a[k] ?? a.porcentaje), 0) / con.length) * 10) / 10;
  const porcentaje = prom("porcentaje");
  const maximo = prom("maximo");
  const estado = !umbral ? "sinminimo" : porcentaje >= umbral ? "pasa" : maximo >= umbral ? "riesgo" : "perdida";
  return { porcentaje, maximo, partes: con.length, estado };
}

const ICONO = { ok: "✅", justo: "🟡", riesgo: "⚠", perdida: "⛔" };

// ------------------------------------------------------------------ Registrierung

/** „Anwesend“ in den Sprachen, in denen Moodle den Status üblicherweise nennt. */
const PRESENTE = new Set(["anwesend", "presente", "present"]);

export function registrarAsistencia({ herramienta, moodle, resolverCurso, confirmaciones, escritura }) {
  async function actividades(curso) {
    const m = moodle();
    const c = await resolverCurso(curso);
    const cursos = c ? [c] : await m.cursos();
    const lista = [];
    const contenidos = await Promise.all(cursos.map((cu) => m.contenidosCurso(cu.id)));
    for (const [i, cu] of cursos.entries())
      for (const s of contenidos[i])
        for (const mod of s.modules) if (mod.modname === "attendance" && mod.uservisible !== false) lista.push({ ...mod, curso: cu });
    return lista;
  }

  async function vista(mod) {
    const { userid } = await moodle().sitio();
    const r = await moodle().contenidoMovil("mod_attendance", "mobile_view_activity", { cmid: mod.id, courseid: mod.curso.id, userid });
    return parsearVistaAsistencia(r.templates?.[0]?.html ?? "");
  }

  herramienta(
    "asistencia",
    "Deine Anwesenheit in jedem Fach und Abschnitt: Prozentsatz, erfasste/gesamte Termine, erreichbares Maximum und wie oft du noch fehlen darfst, ohne unter das verlangte Minimum zu fallen (Standard 70 %, einstellbar). Meldet auch, wenn gerade ein Termin zum Erfassen offen ist.",
    {
      curso: z.string().optional(),
      umbral: z.number().min(0).max(100).optional().describe("Verlangte Mindestanwesenheit in Prozent (Standard: der eingestellte Wert, 70 %; 0, wenn die Hochschule keine verlangt)"),
    },
    async ({ curso, umbral = asistenciaMinima() }) => {
      const mods = await actividades(curso);
      const url = (mod) => `${moodle().url}/mod/attendance/view.php?id=${mod.id}`;
      const datos = { umbral, abiertas: [], materias: [] };
      if (!mods.length) return { texto: "In deinen Kursen gibt es keine Anwesenheits-Aktivitäten: Vielleicht erfasst deine Hochschule die Anwesenheit nicht in Moodle.", datos };
      const vistas = await Promise.all(mods.map((mod) => vista(mod).then((v) => ({ mod, v })).catch((e) => ({ mod, error: e.message }))));
      const partes = [umbral ? `# Anwesenheit (Minimum ${umbral} %)` : "# Anwesenheit (deine Hochschule verlangt kein Minimum)"];
      const abiertas = [];
      const porCurso = new Map();
      for (const x of vistas) {
        if (!porCurso.has(x.mod.curso.id)) porCurso.set(x.mod.curso.id, []);
        porCurso.get(x.mod.curso.id).push(x);
      }
      const alertas = [];
      for (const lista of porCurso.values()) {
        partes.push("", `## ${lista[0].mod.curso.fullname}`);
        const materia = { curso: lista[0].mod.curso.fullname, actividades: [] };
        datos.materias.push(materia);
        for (const { mod, v, error } of lista) {
          const act = { nombre: mod.name, url: url(mod), estado: "vacia", mensaje: null };
          materia.actividades.push(act);
          if (error) {
            partes.push(`- ${mod.name}: (nicht lesbar: ${error})`);
            act.estado = "error";
            act.mensaje = `Nicht lesbar: ${error}`;
            continue;
          }
          for (const s of v.sesiones) {
            abiertas.push(`- ${mod.curso.fullname} · ${mod.name} · ${s.cuando} (Termin ${s.sessid})`);
            datos.abiertas.push({ curso: mod.curso.fullname, actividad: mod.name, cuando: s.cuando, url: url(mod) });
          }
          if (!Object.keys(v.stats).length) {
            partes.push(`- ${mod.name}: noch keine erfassten Termine`);
            act.mensaje = "Noch keine erfassten Termine";
            continue;
          }
          const e = evaluarAsistencia(v.stats, umbral);
          if (e.estado === "vacia") {
            partes.push(`- ${mod.name}: hat noch keine Termine`);
            act.mensaje = "Hat noch keine Termine";
            continue;
          }
          if (!umbral) e.estado = "ok";
          const faltas = !umbral
            ? ""
            : e.estado === "perdida"
              ? "die Schwelle ist nicht mehr erreichbar, selbst wenn du immer da bist"
              : e.faltasPermitidas == null
                ? ""
                : e.restantes === 0
                  ? "keine Termine mehr übrig"
                  : e.faltasPermitidas < 0
                    ? "du darfst nicht mehr fehlen"
                    : `du darfst noch ${e.faltasPermitidas}-mal fehlen bei ${e.restantes} verbleibenden Terminen`;
          partes.push(
            `- ${ICONO[e.estado]} **${mod.name}**: ${v.stats.percentagesessionscompleted ?? "—"} in ${e.registradas} erfassten Terminen (von ${e.total}) · höchstens möglich ${v.stats.maxpossiblepercentage ?? "—"}${faltas ? ` · ${faltas}` : ""}`,
          );
          Object.assign(act, {
            estado: e.estado,
            porcentaje: e.actual,
            maximo: e.maxPct,
            registradas: e.registradas,
            total: e.total,
            restantes: e.restantes,
            faltasPermitidas: e.faltasPermitidas,
            mensaje: faltas || null,
          });
          if (["riesgo", "perdida", "justo"].includes(e.estado)) alertas.push(`${ICONO[e.estado]} ${mod.curso.fullname} · ${mod.name}: ${faltas || `${v.stats.percentagesessionscompleted} (< ${umbral} %)`}`);
        }
      }
      for (const m of datos.materias) {
        m.total = totalAsistencia(m.actividades, umbral);
        if (m.total && m.actividades.length > 1) {
          const i = partes.indexOf(`## ${m.curso}`);
          const lin = `  **Gesamt (Mittelwert aus ${m.total.partes}): ${String(m.total.porcentaje).replace(".", ",")} %**${
            m.total.estado === "pasa" ? " ✅ erreicht das Minimum" : m.total.estado === "riesgo" ? " ⚠ unter dem Minimum (noch erreichbar)" : m.total.estado === "perdida" ? " ⛔ Minimum nicht mehr erreichbar" : ""
          }`;
          let j = i + 1;
          while (j < partes.length && partes[j].startsWith("- ")) j++;
          partes.splice(j, 0, lin);
        }
      }
      if (abiertas.length)
        partes.splice(1, 0, "", `## 📍 Du kannst jetzt Anwesenheit erfassen (${abiertas.length})`, ...abiertas, escritura ? "Nutze preparar_asistencia, um sie zu erfassen." : "Erfasse sie in Moodle oder schalte den Schreibmodus ein, um es von hier aus zu tun.");
      if (alertas.length) partes.push("", "## Achtung", ...alertas);
      partes.push(
        "",
        "Hinweise: „höchstens möglich“ setzt voraus, dass du bei allen verbleibenden Terminen da bist; Fehlzeiten werden mit 0 Punkten gerechnet. " +
          "Moodle zeigt der App keine Einzelheiten je Termin (die „?“ auf der Webseite); um eine künftige Fehlzeit zu entschuldigen, schreibe der Lehrperson.",
      );
      return { texto: partes.join("\n"), datos };
    },
    { ui: "asistencia" },
  );

  if (!escritura || !confirmaciones) return;

  herramienta(
    "preparar_asistencia",
    "SCHRITT 1 von 2, um deine Anwesenheit für einen JETZT offenen Termin zu erfassen. Prüft nur (erfasst nichts): zeigt den Termin und die möglichen Status und gibt einen Code für `confirmar` zurück.",
    {
      curso: z.string().optional().describe("Kurs (optional, wenn nur ein Termin offen ist)"),
      estado: z.string().default("Anwesend").describe("Status, genau wie er in Moodle steht (Standard: Anwesend)"),
      clave: z.string().optional().describe("Kennwort des Termins, nur wenn die Lehrperson es im Unterricht genannt hat"),
    },
    async ({ curso, estado = "Anwesend", clave }) => {
      const m = moodle();
      const mods = await actividades(curso);
      const abiertas = [];
      const vistas = await Promise.all(mods.map((mod) => vista(mod).catch(() => null)));
      mods.forEach((mod, i) => {
        for (const s of vistas[i]?.sesiones ?? []) abiertas.push({ mod, s });
      });
      if (!abiertas.length) return `Gerade ist kein Anwesenheitstermin zum Erfassen offen${curso ? " in diesem Kurs" : ""}. Termine sind meist nur während der Unterrichtszeit offen.`;
      if (abiertas.length > 1)
        return `Es sind ${abiertas.length} Termine offen; gib den Kurs an:\n${abiertas.map(({ mod, s }) => `- ${mod.curso.fullname} · ${mod.name} · ${s.cuando}`).join("\n")}`;
      const { mod, s } = abiertas[0];
      const r = await m.contenidoMovil("mod_attendance", "mobile_user_form", { cmid: mod.id, courseid: mod.curso.id, sessid: s.sessid });
      const f = parsearFormularioAsistencia(r.templates?.[0]?.html ?? "");
      if (!f.estados.length) return `⛔ Moodle bietet für diesen Termin keine Status zum Erfassen an.${f.aviso ? `\n${f.aviso.slice(0, 300)}` : ""}`;
      const buscados = PRESENTE.has(normalizar(estado)) ? PRESENTE : new Set([normalizar(estado)]);
      const elegido = f.estados.find((x) => buscados.has(normalizar(x.nombre))) ?? f.estados.find((x) => normalizar(x.nombre).includes(normalizar(estado)));
      if (!elegido) return `⛔ „${estado}“ ist hier kein gültiger Status. Möglich: ${f.estados.map((x) => x.nombre).join(", ")}.`;
      if (f.requiereClave && !clave) return "⛔ Dieser Termin verlangt ein Kennwort, das die Lehrperson im Unterricht nennt. Bereite ihn erneut mit `clave` vor.";
      const codigo = confirmaciones.crear({ tipo: "asistencia", cmid: mod.id, courseid: mod.curso.id, sessid: s.sessid, statusid: elegido.id, estado: elegido.nombre, clave, nombre: `${mod.curso.fullname} · ${mod.name} · ${s.cuando}` });
      return [
        "# Anwesenheit erfassen",
        `Kurs: ${mod.curso.fullname}`,
        `Aktivität: ${mod.name}`,
        `Termin: ${s.cuando}`,
        `Erfasst wird: **${elegido.nombre}** (möglich: ${f.estados.map((x) => x.nombre).join(", ")})`,
        "",
        "⚠ Erfasse „Anwesend“ nur, wenn du wirklich im Unterricht bist: Eine falsche Anwesenheit kann ein Verstoß gegen die Studienordnung sein.",
        "Normalerweise lässt sich das danach nicht mehr ändern; wenn du dich vertust, gib der Lehrperson Bescheid.",
        "",
        `Bestätigungscode: ${codigo} (10 min gültig, nur einmal verwendbar).`,
        "Es wurde noch NICHTS erfasst. Zeige diese Zusammenfassung und rufe `confirmar` NUR auf, wenn sie ausdrücklich freigegeben wird.",
      ].join("\n");
    },
  );
}

/** Führt das Erfassen aus (Aufruf durch `confirmar`). Prüft erneut, ob der Termin noch offen ist, und kontrolliert das Ergebnis. */
export async function ejecutarAsistencia(m, acc) {
  const { userid } = await m.sitio();
  const antes = parsearVistaAsistencia((await m.contenidoMovil("mod_attendance", "mobile_view_activity", { cmid: acc.cmid, courseid: acc.courseid, userid })).templates?.[0]?.html ?? "");
  if (!antes.sesiones.some((s) => s.sessid === acc.sessid)) throw new MoodleError("Abgebrochen: Der Termin ist nicht mehr zum Erfassen offen (Zeit vorbei oder schon erfasst).");
  const args = { cmid: acc.cmid, courseid: acc.courseid, sessid: acc.sessid, status: acc.statusid };
  if (acc.clave) args.studentpass = acc.clave;
  const r = await m.contenidoMovil("mod_attendance", "mobile_view_activity", args);
  const despues = parsearVistaAsistencia(r.templates?.[0]?.html ?? "");
  const sigueAbierta = despues.sesiones.some((s) => s.sessid === acc.sessid);
  const subio = (numero(despues.stats.sessionscompleted) ?? 0) > (numero(antes.stats.sessionscompleted) ?? 0);
  if (sigueAbierta && !subio) throw new MoodleError("Moodle hat die Anwesenheit nicht erfasst (eventuell musst du im Netz der Hochschule sein oder ein anderes Kennwort verwenden).");
  return {
    texto: `✔ Anwesenheit erfasst: ${acc.estado} · ${acc.nombre}\nJetzt: ${despues.stats.percentagesessionscompleted ?? "—"} in ${despues.stats.sessionscompleted ?? "?"} erfassten Terminen.\nErfasst am ${fecha(Math.floor(Date.now() / 1000))}.`,
    detalle: { sessid: acc.sessid, estado: acc.estado },
    enlace: `${m.url}/mod/attendance/view.php?id=${acc.cmid}`,
  };
}
