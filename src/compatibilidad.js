// Kompatibilität zwischen Hochschulen: Jedes Moodle hat seine Version und gibt andere Funktionen für die
// mobile App frei. Beim Verbinden wird core_webservice_get_site_info gelesen (die Liste der Funktionen, die
// das Token erlaubt), und Werkzeuge, die dort nicht funktionieren könnten, werden ausgeblendet statt zu scheitern.
//
// Ausgeblendet wird nur, wenn eine UNVERZICHTBARE Funktion fehlt. Meldet Moodle gar keine Funktionen
// (leere Liste), wird nichts ausgeblendet.

/** Werkzeug → Moodle-Funktionen, ohne die es nicht arbeiten kann. */
export const REQUISITOS = {
  listar_tareas: ["mod_assign_get_assignments"],
  ver_tarea: ["mod_assign_get_assignments"],
  trabajos_atrasados: ["mod_assign_get_assignments"],
  proximos_vencimientos: ["core_calendar_get_action_events_by_timesort"],
  calendario: ["core_calendar_get_calendar_events"],
  calificaciones: ["gradereport_user_get_grade_items"],
  resumen_notas: ["gradereport_overview_get_course_grades"],
  cuestionarios: ["mod_quiz_get_quizzes_by_courses"],
  revisar_intento: ["mod_quiz_get_attempt_review"],
  novedades: ["core_course_get_updates_since"],
  anuncios: ["mod_forum_get_forums_by_courses", "mod_forum_get_forum_discussions"],
  ver_discusion: ["mod_forum_get_discussion_posts"],
  notificaciones: ["message_popup_get_popup_notifications"],
  mensajes: ["core_message_get_conversations"],
  ver_conversacion: ["core_message_get_conversation_messages"],
  participantes: ["core_enrol_get_enrolled_users"],
  mis_grupos: ["core_group_get_course_user_groups"],
  archivos_privados: ["core_files_get_files"],
  asistencia: ["tool_mobile_get_content"],
  preparar_asistencia: ["tool_mobile_get_content"],
  preparar_entrega: ["mod_assign_save_submission"],
  preparar_borrado_entrega: ["mod_assign_remove_submission"],
  preparar_mensaje: ["core_message_send_instant_messages"],
  preparar_publicacion_foro: ["mod_forum_add_discussion_post"],
  preparar_edicion_foro: ["mod_forum_update_discussion_post"],
  preparar_borrado_foro: ["mod_forum_delete_post"],
};

/** Menge der Funktionen, die Moodle nach eigener Angabe unterstützt, oder null, wenn es keine nennt. */
export function funcionesDelSitio(info) {
  const fs = (info?.functions ?? []).map((f) => f.name).filter(Boolean);
  return fs.length ? new Set(fs) : null;
}

/** Fehlende Funktionen für ein Werkzeug (leer, wenn es geht oder nichts bekannt ist). */
export function faltantes(nombre, disponibles) {
  if (!disponibles) return [];
  return (REQUISITOS[nombre] ?? []).filter((f) => !disponibles.has(f));
}

/** { Werkzeug: [fehlende Funktionen] } für die Werkzeuge, die auf dieser Seite nicht funktionieren würden. */
export function noSoportadas(nombres, disponibles) {
  const r = {};
  for (const n of nombres) {
    const f = faltantes(n, disponibles);
    if (f.length) r[n] = f;
  }
  return r;
}

/** Abschaltbar mit MOODLE_OCULTAR_NO_SOPORTADAS=0 (zur Fehlersuche). */
export const ocultarActivo = (env = process.env) => env.MOODLE_OCULTAR_NO_SOPORTADAS !== "0";
