// Zentrale Sicherheitsregeln (leicht zu prüfen):
//  1. Welche Moodle-Funktionen in welchem Modus aufgerufen werden dürfen (geschlossene Liste).
//  2. Welche lokalen Dateien NIE zu Moodle hochgeladen werden dürfen.
//  3. Entfernen des Tokens aus jedem Text, der an den Client geht.

import { homedir } from "node:os";
import { basename, dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// ------------------------------------------------------------------ 1. erlaubte Funktionen

/** Nur Lesen. Ohne view_*-Funktionen (die Aktivitäten als angesehen/abgeschlossen markieren). */
export const FUNCIONES_LECTURA = new Set([
  "core_webservice_get_site_info",
  "core_enrol_get_users_courses",
  "core_enrol_get_enrolled_users",
  "core_course_get_contents",
  "core_calendar_get_action_events_by_timesort",
  "mod_assign_get_assignments",
  "mod_assign_get_submission_status",
  "mod_quiz_get_quizzes_by_courses",
  "mod_quiz_get_user_quiz_attempts",
  "mod_quiz_get_user_best_grade",
  "mod_forum_get_forums_by_courses",
  "mod_forum_get_forum_discussions",
  "mod_forum_get_discussion_posts",
  "mod_forum_get_discussion_post",
  "mod_forum_can_add_discussion",
  "gradereport_user_get_grade_items",
  "message_popup_get_popup_notifications",
  "core_message_get_conversations",
  "core_message_get_self_conversation",
  "core_message_message_search_users",
  "core_group_get_course_user_groups",
  "core_group_get_groups_for_selector",
  // Phase 2
  "mod_quiz_get_attempt_review", // nur schon beendete Versuche (wird vorher geprüft)
  "mod_quiz_get_combined_review_options",
  "core_course_get_updates_since",
  // Phase 3
  "core_calendar_get_calendar_events",
  "core_calendar_get_calendar_export_token",
  "gradereport_overview_get_course_grades",
  "core_message_get_conversation_messages", // markiert nichts als gelesen
]);

/** Funktionen, die Moodle verändern: nur mit aktiviertem Schreibmodus. */
export const FUNCIONES_ESCRITURA = new Set([
  "core_files_get_unused_draft_itemid",
  "mod_assign_start_submission",
  "mod_assign_save_submission",
  "mod_assign_submit_for_grading",
  "mod_assign_remove_submission",
  "core_message_send_messages_to_conversation",
  "core_message_send_instant_messages",
  "mod_forum_add_discussion_post",
  "mod_forum_add_discussion",
  "mod_forum_update_discussion_post",
  "mod_forum_delete_post",
]);

/**
 * tool_mobile_get_content führt „mobile Ansichten“ beliebiger Plugins aus, deshalb ist es auf eine geschlossene
 * Liste aus Komponente + Methode beschränkt. Argumente, mit denen die Ansicht etwas SPEICHERT
 * (z. B. `status` bei der Anwesenheit), verlangen den Schreibmodus.
 */
const CONTENIDO_MOVIL = {
  mod_attendance: {
    metodos: new Set(["mobile_view_activity", "mobile_user_form"]),
    argsEscritura: new Set(["status", "studentpass"]),
    metodoEscritura: "mobile_view_activity",
  },
};

function motivoContenidoMovil(params = {}, escritura) {
  const regla = CONTENIDO_MOVIL[params.component];
  if (!regla) return `tool_mobile_get_content ist nur erlaubt für: ${Object.keys(CONTENIDO_MOVIL).join(", ")}.`;
  if (!regla.metodos.has(params.method)) return `Methode „${params.method}“ von ${params.component} nicht erlaubt.`;
  const nombres = (params.args ?? []).map((a) => a?.name);
  if (nombres.some((n) => regla.argsEscritura.has(n))) {
    if (!escritura) return `Erfassen oder Speichern in ${params.component} verändert Moodle, und der Schreibmodus ist ausgeschaltet.`;
    if (params.method !== regla.metodoEscritura) return "Kombination aus Methode und Argumenten nicht erlaubt.";
  }
  return null;
}

/** Laufende Tests: NUR im eingeschränkten Modus (dreifach gesichert, siehe restringido.js). */
export const FUNCIONES_RESTRINGIDO = new Set([
  "mod_quiz_get_quiz_access_information",
  "mod_quiz_get_attempt_access_information",
  "mod_quiz_get_attempt_summary",
  "mod_quiz_get_attempt_data",
  "mod_quiz_start_attempt",
  "mod_quiz_save_attempt",
  "mod_quiz_process_attempt",
]);

/** Liefert null, wenn es erlaubt ist, sonst den Grund der Ablehnung. */
export function motivoFuncionNoPermitida(funcion, { escritura = false, restringido = false, params } = {}) {
  if (funcion === "tool_mobile_get_content") return motivoContenidoMovil(params, escritura);
  // Nur Lesen von „Meine Dateien“ (keine anderen Dateibereiche).
  if (funcion === "core_files_get_files")
    return params?.component === "user" && params?.filearea === "private" ? null : "core_files_get_files ist nur für deine eigenen Dateien erlaubt.";
  if (FUNCIONES_LECTURA.has(funcion)) return null;
  if (FUNCIONES_ESCRITURA.has(funcion)) return escritura ? null : `„${funcion}“ verändert Moodle, und der Schreibmodus ist ausgeschaltet.`;
  if (FUNCIONES_RESTRINGIDO.has(funcion)) return restringido ? null : `„${funcion}“ gibt es nur im eingeschränkten Modus (ausgeschaltet).`;
  return `„${funcion}“ steht nicht auf der Liste erlaubter Funktionen von moodle-student-bridge.`;
}

// ------------------------------------------------------------------ 2. Dateien, die nie hochgeladen werden

const RAIZ_PROYECTO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Dateinamen, die oft Geheimnisse enthalten. */
const NOMBRES_SECRETOS = [
  /^\.env(\..*)?$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /\.(pem|key|p12|pfx|jks|keystore|kdbx|ovpn|asc|gpg|ppk)$/i,
  /^(credentials|secrets?)(\.[a-z]+)?$/i,
  /^\.?(npmrc|netrc|git-credentials|pgpass|htpasswd)$/i,
  /^\.claude\.json(\..*)?$/i,
  /^historial\.jsonl$/i,
  /^(login data|cookies|web data)$/i, // Browserprofile
];

/** Geschützte Ordner (zusätzlich zu jedem versteckten Ordner). */
function carpetasProtegidas() {
  const h = homedir();
  return [
    RAIZ_PROYECTO,
    resolve(h, ".moodle-student-bridge"),
    resolve(h, ".claude"),
    resolve(h, "AppData", "Roaming"),
    resolve(h, "Library"),
    ...(process.env.MOODLE_HISTORIAL ? [dirname(resolve(process.env.MOODLE_HISTORIAL))] : []),
  ];
}

/** AppData\Local ist geschützt, außer dem Ordner Temp (dort werden oft Dateien erzeugt). */
function enAppDataLocalNoTemp(ruta) {
  const local = resolve(homedir(), "AppData", "Local");
  return dentroDe(ruta, local) && !dentroDe(ruta, resolve(local, "Temp"));
}

const comparar = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
export function dentroDe(ruta, carpeta) {
  const r = comparar(resolve(ruta));
  const c = comparar(resolve(carpeta));
  return r === c || r.startsWith(c.endsWith(sep) ? c : c + sep);
}

/**
 * Grund, warum eine lokale Datei NICHT zu Moodle hochgeladen werden darf, oder null, wenn es erlaubt ist.
 * Erwartet den echten Pfad (symbolische Links schon aufgelöst), damit man es nicht mit Links umgehen kann.
 */
export function motivoArchivoBloqueado(rutaReal) {
  const ruta = resolve(rutaReal);
  const nombre = basename(ruta);
  if (NOMBRES_SECRETOS.some((re) => re.test(nombre))) return `„${nombre}“ enthält offenbar Zugangsdaten oder Schlüssel.`;
  const partes = ruta.split(/[\\/]+/).filter(Boolean);
  if (partes.some((p) => p.startsWith(".") && p !== "." && p !== ".."))
    return "Liegt in einem versteckten Ordner oder ist eine versteckte Datei (z. B. .ssh, .config, .git).";
  for (const c of carpetasProtegidas()) if (dentroDe(ruta, c)) return `Liegt in einem geschützten Ordner (${c}).`;
  if (enAppDataLocalNoTemp(ruta)) return "Liegt in Programmdaten (AppData\\Local).";
  return null;
}

// ------------------------------------------------------------------ 3. Entfernen von Geheimnissen

/** Ersetzt das Token (und jeden Parameter token=/wstoken=) durch [verborgen]. */
export function limpiarSecretos(texto, secretos = []) {
  if (typeof texto !== "string" || !texto) return texto;
  let t = texto;
  for (const s of secretos) if (s && s.length >= 8) t = t.split(s).join("[verborgen]");
  return t
    .replace(/(\b(?:ws)?token=)[^&\s"'<>]+/gi, "$1[verborgen]")
    .replace(/(moodlemobile:\/\/token=)[A-Za-z0-9+/=]+/gi, "$1[verborgen]");
}
