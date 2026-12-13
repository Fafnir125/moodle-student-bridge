// Gemeinsame Formatierung für den MCP-Server (resumen_semanal) und die Push-Erinnerungen.

import { extracto, fecha, faltan, htmlATexto } from "./moodle.js";

/** „Protokoll 2 ist fällig.“ / „Sellos 2 is due“ / „Vencimiento de Guía APE 6“ → „Protokoll 2“ / „Sellos 2“ / „Guía APE 6“ */
export function nombreEvento(e) {
  return e.name
    .replace(/\s+(is due(?: to be graded)?|ist (?:zur Bewertung )?fällig|endet|beginnt|öffnet|schließt|se debe entregar|vence|closes|cierra|opens|abre)\.?$/i, "")
    .replace(/^(Vencimiento de|Cierre de|Apertura de|Due:?)\s+/i, "")
    .trim();
}

/** Link zur Aufgabe im Abgabemodus (die Datei wird in Moodle hochgeladen) oder null, wenn es keine Aufgabe ist. */
export function enlaceEntregaEvento(e) {
  if (e.modulename !== "assign" || !/\/mod\/assign\/view\.php\?id=\d+/.test(e.url ?? "") || /action=/.test(e.url)) return null;
  return `${e.url}&action=editsubmission`;
}

export function formatearEvento(e) {
  const accion = e.action?.actionable ? ` · offen: ${e.action.name}` : "";
  const entregar = e.action?.actionable ? enlaceEntregaEvento(e) : null;
  return `- ${nombreEvento(e)}\n  Kurs: ${e.course?.fullname ?? "?"} · Typ: ${e.modulename ?? e.eventtype}\n  Fällig: ${fecha(e.timesort)} (${faltan(e.timesort)})${accion}\n  ${e.url}${
    entregar ? `\n  📤 In Moodle abgeben: ${entregar}` : ""
  }`;
}

/** Daten eines Termins für das Fristen-Widget. */
export function datosEvento(e) {
  const pend = pendiente(e);
  return {
    nombre: nombreEvento(e),
    curso: e.course?.fullname ?? "",
    tipo: TIPOS[e.modulename] ?? e.modulename ?? e.eventtype ?? "",
    vence: e.timesort,
    pendiente: pend,
    accion: e.action?.name ?? null,
    url: e.url ?? null,
    entregar: pend ? enlaceEntregaEvento(e) : null,
  };
}
const TIPOS = { assign: "Aufgabe", quiz: "Test", forum: "Forum", workshop: "Workshop", lesson: "Lektion", choice: "Abstimmung", attendance: "Anwesenheit" };

/** Ein Termin gilt als offen, wenn Moodle eine Aktion anbietet (Abgabe hinzufügen, Test versuchen …). */
export const pendiente = (e) => e.action?.actionable !== false && !!e.action;

/** Text mit dem Wichtigsten der nächsten `dias` Tage. Jeder Abschnitt scheitert für sich allein. */
export async function resumen(m, { dias = 7, conDatos = false } = {}) {
  const ahora = Math.floor(Date.now() / 1000);
  const seguro = (p) => p.catch((e) => ({ error: e.message }));

  const [eventos, notifs, anuncios] = await Promise.all([
    seguro(m.vencimientos({ adelante: dias * 86400, atras: 3 * 86400 })),
    seguro(m.notificaciones(30)),
    seguro(m.foros().then((fs) => m.discusiones(fs.filter((f) => f.type === "news"), { desde: ahora - 7 * 86400, porForo: 5 }))),
  ]);

  const s = [`# Moodle-Übersicht · ${fecha(ahora)}`];
  const datos = { fecha: ahora, dias, porEntregar: [], vencidas: [], anuncios: [], notificaciones: null, errores: {} };

  if (eventos.error) {
    s.push("", `## Abgaben\n(Fehler: ${eventos.error})`);
    datos.errores.entregas = eventos.error;
  } else {
    const vencidas = eventos.filter((e) => e.timesort < ahora && pendiente(e));
    const proximas = eventos.filter((e) => e.timesort >= ahora);
    const porHacer = proximas.filter(pendiente);
    const hechas = proximas.filter((e) => !pendiente(e));
    datos.porEntregar = porHacer.map(datosEvento);
    datos.vencidas = vencidas.map(datosEvento);
    s.push("", `## Abzugeben (nächste ${dias} Tage): ${porHacer.length}`);
    s.push(porHacer.length ? porHacer.map(formatearEvento).join("\n") : "Nichts offen. 🎉");
    if (vencidas.length) s.push("", `## ⚠ Überfällig, nicht abgegeben (letzte 3 Tage): ${vencidas.length}`, vencidas.map(formatearEvento).join("\n"));
    if (hechas.length) s.push("", `## Mit naher Frist, aber ohne offene Aktion`, hechas.map((e) => `- ${nombreEvento(e)} (${faltan(e.timesort)})`).join("\n"));
  }

  if (anuncios.error) {
    s.push("", `## Ankündigungen\n(Fehler: ${anuncios.error})`);
    datos.errores.anuncios = anuncios.error;
  } else if (anuncios.length) {
    datos.anuncios = anuncios.map((d) => ({
      titulo: d.name,
      curso: d.curso,
      fecha: d.created,
      extracto: extracto(d.message, 250),
      url: `${m.url}/mod/forum/discuss.php?d=${d.discussion}`,
    }));
    s.push("", `## Ankündigungen der Lehrenden (letzte 7 Tage): ${anuncios.length}`);
    s.push(
      anuncios
        .map((d) => `- [Diskussion ${d.discussion}] ${d.name} — ${d.curso} (${fecha(d.created)})\n  ${extracto(d.message, 250)}`)
        .join("\n"),
    );
  }

  if (notifs.error) {
    s.push("", `## Benachrichtigungen\n(Fehler: ${notifs.error})`);
    datos.errores.notificaciones = notifs.error;
  } else {
    const noLeidas = notifs.notifications.filter((n) => !n.read && !/inicio de sesi[oó]n|new sign-?in|neue anmeldung/i.test(n.subject));
    datos.notificaciones = { sinLeer: notifs.unreadcount, lista: noLeidas.slice(0, 10).map((n) => ({ asunto: n.subject, fecha: n.timecreated, url: n.contexturl || null })) };
    s.push("", `## Ungelesene Benachrichtigungen: ${notifs.unreadcount}`);
    if (noLeidas.length) s.push(noLeidas.slice(0, 10).map((n) => `- ${n.subject} (${fecha(n.timecreated)})`).join("\n"));
    if (noLeidas.length > 10) s.push(`… und ${noLeidas.length - 10} weitere (nutze notificaciones).`);
  }

  return conDatos ? { texto: s.join("\n"), datos } : s.join("\n");
}
