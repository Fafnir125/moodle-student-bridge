// Temporäre Links im Remote-Modus: Downloads (Datei, ZIP, .ics) und die Seite „Moodle verbinden“.
//
// - Jeder Link hat eine zufällige Kennung mit 144 Bit (nicht zu erraten), läuft ab und lässt sich nur
//   begrenzt oft nutzen. Das Moodle-Token steht NIE im Link: Der Server lädt die Datei aus Moodle
//   und reicht sie weiter.
// - Abgaben laufen NICHT hierüber: Studierende laden ihre Datei direkt auf der Moodle-Seite hoch.

import { randomBytes } from "node:crypto";
import { MoodleError } from "./moodle.js";

export const DESCARGA_TTL_MS = 15 * 60_000;
const MAX_ENLACES = 500;

export const nuevoId = () => randomBytes(18).toString("base64url");

/**
 * Öffentliche Adresse des Servers. MOODLE_REMOTO_URL_PUBLICA hat Vorrang; fehlt sie, wird sie auf
 * bekannten Plattformen (Render, Railway, Fly.io) erkannt und muss nicht von Hand gesetzt werden.
 */
export function urlPublica(env = process.env) {
  const candidata =
    env.MOODLE_REMOTO_URL_PUBLICA ||
    env.RENDER_EXTERNAL_URL ||
    (env.RAILWAY_PUBLIC_DOMAIN && `https://${env.RAILWAY_PUBLIC_DOMAIN}`) ||
    (env.FLY_APP_NAME && `https://${env.FLY_APP_NAME}.fly.dev`) ||
    "";
  return candidata.replace(/\/+$/, "");
}

export class Enlaces {
  constructor(ahora = () => Date.now()) {
    this.ahora = ahora;
    this.mapa = new Map();
  }

  baseUrl() {
    const b = urlPublica();
    if (!/^https?:\/\/[^/]+/.test(b))
      throw new MoodleError("Es fehlt MOODLE_REMOTO_URL_PUBLICA (die https-Adresse deines Servers, z. B. https://mein-moodle.onrender.com), um Links zu erzeugen.", "config");
    return b;
  }

  limpiar() {
    const t = this.ahora();
    for (const [id, e] of this.mapa) if (e.expira < t || e.usos <= 0) this.mapa.delete(id);
  }

  _guardar(entrada) {
    this.limpiar();
    if (this.mapa.size >= MAX_ENLACES) throw new MoodleError("Es sind zu viele Links aktiv; warte ein paar Minuten.", "limite");
    const id = nuevoId();
    this.mapa.set(id, entrada);
    return id;
  }

  /**
   * Download-Link. `generar` läuft beim Öffnen und liefert { nombre, tipo, datos }.
   * Standardmäßig nur einmal nutzbar.
   */
  descarga(generar, { nombre, usos = 1, ttl = DESCARGA_TTL_MS } = {}) {
    const id = this._guardar({ clase: "descarga", generar, nombre, usos, expira: this.ahora() + ttl });
    return { id, url: `${this.baseUrl()}/d/${id}`, expira: this.ahora() + ttl };
  }

  /** Löst einen Download-Link ein (verbraucht eine Nutzung). */
  tomarDescarga(id) {
    this.limpiar();
    const e = this.mapa.get(id);
    if (!e || e.clase !== "descarga") return null;
    e.usos--;
    return e;
  }

  /** Einmal-Link zur Seite „Moodle verbinden“ (Token erneuern). */
  conectar(datos, { ttl = DESCARGA_TTL_MS } = {}) {
    const id = this._guardar({ clase: "conectar", ...datos, usos: 1, expira: this.ahora() + ttl });
    return { id, url: `${this.baseUrl()}/conectar/${id}`, expira: this.ahora() + ttl };
  }

  verConectar(id) {
    this.limpiar();
    const e = this.mapa.get(id);
    return e?.clase === "conectar" ? e : null;
  }

  borrar(id) {
    this.mapa.delete(id);
  }
}

/** Gemeinsamer Speicher für alle Sitzungen des Remote-Servers. */
export const enlaces = new Enlaces();

/** Sicheres Content-Disposition für jeden Dateinamen (RFC 6266 / 5987). */
export function disposicion(nombre = "archivo") {
  const ascii = nombre.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`;
}
