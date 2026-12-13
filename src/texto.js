// Spart Token: lange Texte in Teilen ausgeben und Links kurz halten.

import { enlaceNavegador } from "./widgets.js";

/** Höchstgrenze pro Aufruf, wenn ein bestimmter Bereich verlangt wird. */
export const MAX_TEXTO = 60_000;
/** Zeichen beim ersten Lesen ohne Bereich (rund 4000–5000 Token). */
export const TEXTO_POR_DEFECTO = 15_000;

/** Zeichen beim ersten Lesen (einstellbar mit MOODLE_TEXTO_POR_LECTURA, 2000 bis 60000). */
export function textoPorLectura(env = process.env) {
  const n = Number.parseInt(env.MOODLE_TEXTO_POR_LECTURA ?? "", 10);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.max(n, 2000), MAX_TEXTO) : TEXTO_POR_DEFECTO;
}

/**
 * Ein Teil eines langen Textes. Ohne `desde` nur der Anfang; mit `desde` (Zeichenposition) bis zur Höchstgrenze.
 * Bleibt danach nur ein kleiner Rest, kommt er gleich mit: Ein zweiter Aufruf wäre teurer.
 */
export function trozo(texto, desde, { limite = textoPorLectura() } = {}) {
  const inicio = desde ?? 0;
  if (inicio && inicio >= texto.length) return `[Der Text endet bei Zeichen ${texto.length}; danach kommt nichts mehr.]`;
  const tope = desde === undefined ? limite : MAX_TEXTO;
  if (texto.length - inicio <= tope * 1.2) return texto.slice(inicio);
  let fin = inicio + tope;
  const salto = texto.lastIndexOf("\n", fin);
  if (salto > inicio + tope * 0.8) fin = salto + 1; // möglichst am Zeilenende trennen (Tabellen)
  return `${texto.slice(inicio, fin)}\n\n[Gekürzt: Zeichen ${inicio}–${fin} von ${texto.length}. Brauchst du mehr, rufe erneut mit desde=${fin} auf; sonst fordere es nicht an.]`;
}

/** Kürzt eine Beschreibung an einer Wortgrenze; `pista` sagt, wo der ganze Text steht. */
export function acortar(texto, max, pista = "") {
  if (texto.length <= max) return texto;
  const corte = texto.lastIndexOf(" ", max);
  return `${texto.slice(0, corte > max * 0.7 ? corte : max).trimEnd()}…${pista ? ` [${pista}]` : ""}`;
}

/** Datei-Link ohne Moodle-Adresse und Anhängsel: „/pluginfile.php/12/…/Skript.pdf“. leer_archivo versteht ihn. */
export function rutaArchivo(fileurl, base) {
  const u = (enlaceNavegador(fileurl) ?? "").replace(/\?forcedownload=1$/, "");
  return u.startsWith(`${base}/`) ? u.slice(base.length) : u;
}

/** Zeile für eine Datei: Der Name wird nur genannt, wenn er nicht schon lesbar im Pfad steht. */
export function lineaArchivo(f, base) {
  const r = rutaArchivo(f.fileurl ?? f.url, base);
  return r.endsWith(`/${f.filename}`) ? r : `${f.filename} → ${r}`;
}

/** Gegenstück zu rutaArchivo: kurzer Pfad → vollständige Adresse. */
export const urlCompleta = (ruta, base) => (ruta.startsWith("/") ? `${base}${ruta}` : ruta);
