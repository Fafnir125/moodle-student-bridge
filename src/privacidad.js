// Anonymer Modus (MOODLE_ANONIMO=1): Mitstudierende erscheinen gegenüber der KI als feste Aliase
// („Studi-7KQ2“). Ihre Namen (in mehreren Formen) und E-Mail-Adressen werden in JEDEM Text ersetzt, den
// die Werkzeuge liefern, auch in Foren und Mitteilungen. Lehrende und das eigene Konto bleiben unverändert.

import { createHash } from "node:crypto";
import { esProfesor } from "./moodle.js";

const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Fester Alias für ein Konto: verrät den Namen nicht und lässt sich ohne den Startwert nicht zurückrechnen. */
export function aliasDe(userid, semilla) {
  const h = createHash("sha256").update(`${semilla}:${userid}`).digest();
  return `Studi-${Array.from(h.subarray(0, 4), (b) => ALFABETO[b % ALFABETO.length]).join("")}`;
}

/** Wörter eines Textes, unabhängig von Groß-/Kleinschreibung (so großzügig wie das „iu“ der Regeln). */
const palabrasDe = (s) => (s.match(/[\p{L}\p{N}]+/gu) ?? []).map((p) => p.toLowerCase().toUpperCase());

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Übliche Schreibweisen eines Namens: vollständig, Vorname + Nachname, Nachname + Vorname, E-Mail. */
export function variantesNombre(u) {
  const v = new Set();
  const limpio = (s) => (s ?? "").replace(/\s+/g, " ").trim();
  const nombres = limpio(u.firstname).split(" ").filter(Boolean);
  const apellidos = limpio(u.lastname).split(" ").filter(Boolean);
  if (limpio(u.fullname)) v.add(limpio(u.fullname));
  if (nombres.length && apellidos.length) {
    v.add(`${nombres.join(" ")} ${apellidos.join(" ")}`);
    v.add(`${apellidos.join(" ")} ${nombres.join(" ")}`);
    v.add(`${nombres[0]} ${apellidos[0]}`);
    v.add(`${apellidos[0]} ${nombres[0]}`);
  }
  if (u.email) v.add(u.email);
  return [...v].filter((x) => x.split(" ").length >= 2 || x.includes("@")); // nie ein einzelnes Wort allein
}

export class Anonimizador {
  constructor({ activo = false, semilla = "" } = {}) {
    this.activo = activo;
    this.semilla = semilla;
    this.porAlias = new Map();
    this.reglas = [];
    this.listoHasta = 0;
  }

  /** Lädt die Mitstudierenden aller Kurse (30 min zwischengespeichert). */
  async preparar(m) {
    if (!this.activo || Date.now() < this.listoHasta) return;
    const { userid } = await m.sitio();
    const cursos = await m.cursos();
    const gente = new Map();
    for (const us of await Promise.all(cursos.map((c) => m.participantes(c.id).catch(() => [])))) {
      for (const u of us) if (u.id !== userid && !esProfesor(u)) gente.set(u.id, u);
    }
    this.cargar([...gente.values()]);
    this.listoHasta = Date.now() + 30 * 60_000;
  }

  /** Baut die Ersetzungsregeln (getrennt von preparar, um es ohne Netz testen zu können). */
  cargar(usuarios) {
    this.porAlias.clear();
    const pares = [];
    for (const u of usuarios) {
      const alias = aliasDe(u.id, this.semilla);
      this.porAlias.set(alias, { id: u.id, fullname: u.fullname });
      for (const variante of variantesNombre(u)) pares.push([variante, alias]);
    }
    pares.sort((a, b) => b[0].length - a[0].length); // zuerst die längsten Formen
    this.reglas = pares.map(([variante, alias]) => [new RegExp(`(?<![\\p{L}\\p{N}])${escapar(variante)}(?![\\p{L}\\p{N}])`, "giu"), alias]);
    // Verzeichnis „erstes Wort → Regeln“: Pro Text werden nur die Regeln geprüft, deren erstes Wort vorkommt.
    this.indice = new Map();
    this.siempre = [];
    pares.forEach(([variante], i) => {
      const primera = palabrasDe(variante)[0];
      if (!primera) this.siempre.push(i);
      else if (this.indice.has(primera)) this.indice.get(primera).push(i);
      else this.indice.set(primera, [i]);
    });
  }

  aplicar(texto) {
    if (!this.activo || typeof texto !== "string" || !this.reglas.length) return texto;
    const candidatas = new Set(this.siempre);
    for (const p of new Set(palabrasDe(texto))) for (const i of this.indice.get(p) ?? []) candidatas.add(i);
    let t = texto;
    // Gleiche Reihenfolge wie die Regeln (längste Formen zuerst).
    for (const i of [...candidatas].sort((a, b) => a - b)) t = t.replace(...this.reglas[i]);
    return t;
  }

  /** „Studi-7KQ2“ → { id, fullname } (um jemandem unter dem Alias zu schreiben). */
  resolver(texto) {
    if (!this.activo) return null;
    const m = String(texto).match(/(?:Studi|Estudiante)-([A-Z2-9]{4})/i);
    return m ? this.porAlias.get(`Studi-${m[1].toUpperCase()}`) ?? null : null;
  }
}
