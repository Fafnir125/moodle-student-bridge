/**
 * MCP-Anmerkungen zu jedem Werkzeug: lesbarer Titel und ob es etwas liest oder verändert.
 *
 * - `readOnlyHint: true`: ändert weder in Moodle noch auf dem Gerät etwas. Das gilt auch für `preparar_*`: Sie
 *   liefern nur eine Vorschau und einen Code; die eigentliche Änderung macht `confirmar`.
 * - `destructiveHint`: zählt nur, wenn `readOnlyHint` false ist. true = kann etwas löschen oder überschreiben.
 *
 * Das Claude-Verzeichnis verlangt `title` und `readOnlyHint` oder `destructiveHint` bei allen Werkzeugen
 * (test/anotaciones.test.js prüft das).
 */
const LECTURA = { readOnlyHint: true };
const CAMBIA = { readOnlyHint: false, destructiveHint: false };
const DESTRUYE = { readOnlyHint: false, destructiveHint: true };

export const ANOTACIONES = {
  // Lesen
  quien_soy: { title: "Wer bin ich in Moodle", ...LECTURA },
  fristen_suchen: { title: "Fristen suchen", ...LECTURA },
  schwerpunkte_suchen: { title: "Schwerpunkte suchen", ...LECTURA },
  listar_cursos: { title: "Meine Kurse", ...LECTURA },
  proximos_vencimientos: { title: "Nächste Fristen", ...LECTURA },
  resumen_semanal: { title: "Wochenübersicht", ...LECTURA },
  notificaciones: { title: "Benachrichtigungen", ...LECTURA },
  mensajes: { title: "Mitteilungen", ...LECTURA },
  anuncios: { title: "Ankündigungen im Kurs", ...LECTURA },
  ver_discusion: { title: "Forumsdiskussion ansehen", ...LECTURA },
  cuestionarios: { title: "Tests", ...LECTURA },
  listar_tareas: { title: "Aufgaben im Kurs", ...LECTURA },
  ver_tarea: { title: "Aufgabe ansehen", ...LECTURA },
  ver_curso: { title: "Kurs ansehen", ...LECTURA },
  leer_archivo: { title: "Datei lesen", ...LECTURA },
  calificaciones: { title: "Bewertungen", ...LECTURA },
  participantes: { title: "Teilnehmer/innen", ...LECTURA },
  mis_grupos: { title: "Meine Gruppen", ...LECTURA },
  estado_conexion: { title: "Verbindungsstatus", ...LECTURA },
  revisar_intento: { title: "Testversuch durchsehen", ...LECTURA },
  ver_actividad: { title: "Aktivität ansehen", ...LECTURA },
  novedades: { title: "Neuigkeiten", ...LECTURA },
  buscar: { title: "In Moodle suchen", ...LECTURA },
  calendario: { title: "Kalender", ...LECTURA },
  resumen_notas: { title: "Notenübersicht", ...LECTURA },
  trabajos_atrasados: { title: "Überfällige Arbeiten", ...LECTURA },
  ver_conversacion: { title: "Unterhaltung ansehen", ...LECTURA },
  archivos_privados: { title: "Meine Dateien", ...LECTURA },
  asistencia: { title: "Anwesenheit", ...LECTURA },
  historial_acciones: { title: "Aktionsverlauf", ...LECTURA },
  sitios: { title: "Moodle-Seiten", ...LECTURA },
  conectar_moodle: { title: "Moodle verbinden", ...LECTURA },

  // Ändern nichts in Moodle, aber etwas lokal (heruntergeladene Dateien, aktive Seite)
  descargar_materiales: { title: "Materialien herunterladen", ...CAMBIA },
  cambiar_sitio: { title: "Moodle-Seite wechseln", ...CAMBIA },

  // Schreiben in zwei Schritten: preparar_* (Vorschau) und confirmar (führt aus)
  preparar_entrega: { title: "Abgabe vorbereiten", ...LECTURA },
  preparar_borrado_entrega: { title: "Löschen der Abgabe vorbereiten", ...LECTURA },
  preparar_mensaje: { title: "Mitteilung vorbereiten", ...LECTURA },
  preparar_publicacion_foro: { title: "Forumsbeitrag vorbereiten", ...LECTURA },
  preparar_edicion_foro: { title: "Bearbeiten im Forum vorbereiten", ...LECTURA },
  preparar_borrado_foro: { title: "Löschen im Forum vorbereiten", ...LECTURA },
  preparar_asistencia: { title: "Anwesenheit erfassen vorbereiten", ...LECTURA },
  confirmar: { title: "Aktion in Moodle bestätigen", ...DESTRUYE },

  // Eingeschränkter Modus (nur Entwicklung und Vorführung)
  restringido_ver_cuestionario: { title: "Test ansehen (eingeschränkt)", ...LECTURA },
  restringido_preparar_intento: { title: "Versuch vorbereiten (eingeschränkt)", ...LECTURA },
  restringido_ver_preguntas: { title: "Aufbau des Versuchs ansehen (eingeschränkt)", ...LECTURA },
  restringido_marcar: { title: "Antwort markieren (eingeschränkt)", ...DESTRUYE },
  restringido_preparar_envio: { title: "Abgabe des Versuchs vorbereiten (eingeschränkt)", ...LECTURA },
};

/** Anmerkungen eines Werkzeugs; wirft einen Fehler, wenn sie fehlen, damit keins ohne sie veröffentlicht wird. */
export function anotacionesDe(nombre) {
  const a = ANOTACIONES[nombre];
  if (!a) throw new Error(`Es fehlt die Anmerkung zum Werkzeug „${nombre}“ in src/anotaciones.js`);
  return a;
}
