#!/usr/bin/env node
// Push-Erinnerungen aufs Handy mit ntfy (https://ntfy.sh): kostenlos, ohne Konto.
//
// Gedacht für eine stündliche Ausführung (GitHub Actions, Windows-Aufgabenplanung, cron …).
// Speichert keinen Stand: Es meldet sich, wenn eine Frist ins „Fenster“ einer Erinnerung fällt.
// Beispiel: Mit RECORDAR_HORAS=24,3 und Ausführung alle 60 min kommt eine Meldung ~24 h und eine ~3 h vorher.
//
// Nutzung:
//   node src/recordar.js                 prüft und sendet Erinnerungen
//   node src/recordar.js --resumen       sendet die Tagesübersicht (einmal täglich einplanen)
//   node src/recordar.js --prueba        sendet nichts: zeigt, was gesendet würde
//
// Variablen: MOODLE_URL, MOODLE_TOKEN, NTFY_TOPIC (Pflicht)
//            NTFY_SERVER (Standard https://ntfy.sh), NTFY_TOKEN (falls dein ntfy-Server eine Anmeldung verlangt)
//            RECORDAR_HORAS (Standard "24,3"), INTERVALO_MIN (Standard 60)

import { Moodle, cargarEnv, faltan, fecha } from "./moodle.js";
import { nombreEvento, pendiente } from "./resumen.js";
import { limpiarSecretos } from "./seguridad.js";

/**
 * Welche Erinnerungen in diesem Durchlauf fällig sind. Reine Funktion (ohne Netz), damit sie testbar ist.
 * Eine Erinnerung von H Stunden wird ausgelöst, wenn die Frist innerhalb von (H - Intervall, H] liegt.
 */
export function avisosPendientes(eventos, { ahora, horas, intervaloMin }) {
  const intervalo = intervaloMin * 60;
  const avisos = [];
  for (const e of eventos) {
    if (!pendiente(e)) continue;
    const restante = e.timesort - ahora;
    for (const h of horas) {
      if (restante <= h * 3600 && restante > h * 3600 - intervalo) {
        avisos.push({ evento: e, horas: h });
        break;
      }
    }
  }
  return avisos;
}

/** Neue Moodle-Benachrichtigungen seit dem letzten Durchlauf, die einen Push wert sind (Noten, Feedback). */
export function notificacionesNuevas(notifs, { ahora, intervaloMin }) {
  const desde = ahora - intervaloMin * 60;
  return notifs.filter(
    (n) => n.timecreated > desde && !n.read && /bewert|benotet|rückmeldung|calificaci|retroaliment|feedback|grade|calificad/i.test(`${n.subject} ${n.eventtype ?? ""} ${n.component ?? ""}`),
  );
}

/** Termine mit Anwesenheit, die vor dem nächsten Durchlauf beginnen (die Zeitfenster zum Erfassen sind kurz). */
export function clasesPorEmpezar(eventos, { ahora, intervaloMin }) {
  const hasta = ahora + intervaloMin * 60;
  return eventos.filter((e) => (e.eventtype === "attendance" || e.modulename === "attendance") && e.timestart > ahora && e.timestart <= hasta);
}

// In GitHub Actions kann jeder die Protokolle eines öffentlichen Repos lesen:
// Dort wird der Inhalt der Meldungen nie ausgegeben (Namen von Aufgaben, Kurse, Noten).
const LOGS_PUBLICOS = process.env.GITHUB_ACTIONS === "true";

async function enviar({ titulo, mensaje, url, prioridad = 3, etiquetas = [] }, prueba) {
  if (prueba) {
    if (LOGS_PUBLICOS) console.log("[Probe] Meldung erzeugt (Inhalt verborgen, weil Actions-Protokolle öffentlich sein können)");
    else console.log(`[Probe] ${titulo}\n${mensaje}${url ? `\n→ ${url}` : ""}\n`);
    return;
  }
  const servidor = (process.env.NTFY_SERVER || "https://ntfy.sh").replace(/\/+$/, "");
  const headers = {
    // HTTP-Kopfzeilen erlauben nur ASCII: ntfy nimmt den Titel nach RFC 2047 kodiert an.
    Title: `=?UTF-8?B?${Buffer.from(titulo).toString("base64")}?=`,
    Priority: String(prioridad),
  };
  if (etiquetas.length) headers.Tags = etiquetas.join(",");
  if (url) headers.Click = url;
  if (process.env.NTFY_TOKEN) headers.Authorization = `Bearer ${process.env.NTFY_TOKEN}`;
  const res = await fetch(`${servidor}/${encodeURIComponent(process.env.NTFY_TOPIC)}`, { method: "POST", headers, body: mensaje });
  if (!res.ok) throw new Error(`ntfy antwortete mit HTTP ${res.status}${LOGS_PUBLICOS ? "" : `: ${await res.text()}`}`);
}

/** Kalendereinträge der Kurse im nächsten Zeitfenster (dort stehen die Unterrichtstermine). */
async function eventosDeClase(m, ahora, intervaloMin) {
  const r = await m.llamar("core_calendar_get_calendar_events", {
    events: { courseids: (await m.cursos()).map((c) => c.id) },
    options: { userevents: 0, siteevents: 0, timestart: ahora, timeend: ahora + intervaloMin * 60 },
  });
  return r.events ?? [];
}

async function main() {
  cargarEnv();
  const args = new Set(process.argv.slice(2));
  const prueba = args.has("--prueba");
  if (!prueba && !process.env.NTFY_TOPIC) {
    console.error("Es fehlt NTFY_TOPIC. Wähle einen langen, schwer zu erratenden Themennamen (z. B. moodle-ana-8f3k2q9z) und abonniere ihn in der ntfy-App.");
    process.exit(1);
  }
  const m = new Moodle({ url: process.env.MOODLE_URL, token: process.env.MOODLE_TOKEN });
  const ahora = Math.floor(Date.now() / 1000);

  if (args.has("--resumen")) {
    const eventos = (await m.vencimientos({ adelante: 7 * 86400 })).filter(pendiente);
    const hoy = eventos.filter((e) => e.timesort - ahora < 36 * 3600);
    const lineas = eventos.map((e) => `${e.timesort - ahora < 36 * 3600 ? "🔴" : "•"} ${nombreEvento(e)} — ${faltan(e.timesort)}`);
    await enviar(
      {
        titulo: eventos.length ? `📚 ${eventos.length} Abgaben diese Woche${hoy.length ? ` (${hoy.length} dringend)` : ""}` : "📚 Diese Woche steht nichts an",
        mensaje: lineas.join("\n") || "Genieße den Tag 🎉",
        url: `${m.url}/my/`,
        prioridad: hoy.length ? 4 : 2,
        etiquetas: ["books"],
      },
      prueba,
    );
    return;
  }

  const horas = (process.env.RECORDAR_HORAS || "24,3").split(",").map(Number).filter((h) => h > 0).sort((a, b) => a - b);
  const intervaloMin = Number(process.env.INTERVALO_MIN || 60);
  // Alles gleichzeitig abfragen; verschickt wird danach der Reihe nach.
  const [eventos, { notifications: notifs }, clasesCrudas] = await Promise.all([
    m.vencimientos({ adelante: (Math.max(...horas) + 1) * 3600 }),
    m.notificaciones(20),
    process.env.RECORDAR_ASISTENCIA === "0" ? null : eventosDeClase(m, ahora, intervaloMin),
  ]);
  const avisos = avisosPendientes(eventos, { ahora, horas, intervaloMin });

  for (const { evento: e, horas: h } of avisos) {
    await enviar(
      {
        titulo: `⏰ ${nombreEvento(e)} — ${faltan(e.timesort)}`,
        mensaje: `${e.course?.fullname ?? ""}\nFällig: ${fecha(e.timesort)}\n${e.action?.name ?? ""}`.trim(),
        url: e.url,
        prioridad: h <= 3 ? 5 : 4,
        etiquetas: [h <= 3 ? "rotating_light" : "alarm_clock"],
      },
      prueba,
    );
  }

  const nuevas = notificacionesNuevas(notifs, { ahora, intervaloMin });
  for (const n of nuevas) {
    await enviar({ titulo: `📝 ${n.subject}`, mensaje: n.smallmessage || n.subject, url: n.contexturl ?? undefined, etiquetas: ["memo"] }, prueba);
  }

  let clases = [];
  if (clasesCrudas) {
    const porId = new Map((await m.cursos()).map((c) => [c.id, c]));
    clases = clasesPorEmpezar(clasesCrudas, { ahora, intervaloMin });
    for (const e of clases) {
      const hora = new Date(e.timestart * 1000).toLocaleTimeString("de", { timeZone: process.env.MOODLE_TZ || undefined, hour: "2-digit", minute: "2-digit" });
      await enviar(
        {
          titulo: `📍 Unterricht um ${hora}: Erfasse deine Anwesenheit`,
          mensaje: `${porId.get(e.courseid)?.fullname ?? ""}\n${e.name}${e.timeduration ? ` · ${Math.round(e.timeduration / 60)} min` : ""}`.trim(),
          url: `${m.url}/course/view.php?id=${e.courseid}`,
          prioridad: 4,
          etiquetas: ["round_pushpin"],
        },
        prueba,
      );
    }
  }

  console.log(`${new Date().toISOString()} · ${avisos.length} Erinnerungen, ${nuevas.length} Benachrichtigungen, ${clases.length} Termine${prueba ? " (Probe)" : ""}`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  main().catch((e) => {
    console.error(limpiarSecretos(`Fehler: ${e.message}`, [process.env.MOODLE_TOKEN, process.env.NTFY_TOKEN, process.env.NTFY_TOPIC]));
    process.exit(1);
  });
}
