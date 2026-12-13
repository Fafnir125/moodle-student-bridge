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

// ---------------- Namen erkennen: Wort für Wort, nicht als feste Zeichenkette

const PALABRA = /[\p{L}\p{N}][\p{L}\p{M}\p{N}­‌‍⁠]*/gu;
const CORREO = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
const ESPACIO = /^\**(?:[^\S\n]|​)*\n?(?:[^\S\n]|​)*\**$/u;
const COMA = /^\**,\**[^\S\n]*\n?[^\S\n]*\**$/;
const CELDA = /^[^\S\n]*\|[^\S\n]*$/;
const GUION = /^[-‐‑]$/;
const APOSTROFO = /^['’‘`´]$/;

const juego = (s) => new Set(s.split(" "));
/** Zählen nicht als Namensbestandteil: „de la“ allein ist niemand. */
const PARTICULAS = juego("VON VOM VAN DER DEN DE DEL DELLA DI DA DO DOS DAS DU LA LE LAS LOS EL AL BIN IBN ZU ZUM ZUR TEN TER Y E PROF DR");
/** Auch Nachnamen, aber nach einem Namen meist ein Datum („… Freitag 10 Uhr“): werden nicht mit ersetzt. */
const CALENDARIO = juego("MONTAG DIENSTAG MITTWOCH DONNERSTAG FREITAG SAMSTAG SONNABEND SONNTAG JANUAR FEBRUAR MAERZ MARZ APRIL MAI JUNI JULI AUGUST SEPTEMBER OKTOBER NOVEMBER DEZEMBER SOMMER WINTER HERBST");

const simple = (s) => s.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[ØŁĐÆŒ]/g, (c) => ({ Ø: "O", Ł: "L", Đ: "D", Æ: "AE", Œ: "OE" })[c]);

/** Vergleichsformen eines Wortes: ohne Groß-/Kleinschreibung und Akzente, Umlaute auch als ae/oe/ue, ß als ss. */
function claves(palabra) {
  const w = palabra.normalize("NFC").replace(/[­‌‍⁠]/g, "").toLowerCase().toUpperCase();
  const a = simple(w);
  const b = simple(w.replace(/[ÄÖÜØÅ]/g, (c) => ({ Ä: "AE", Ö: "OE", Ü: "UE", Ø: "OE", Å: "AA" })[c]));
  return a === b ? [a] : [a, b];
}

/** Namensteile; `tipo`: "N" Vorname, "A" Nachname, null unbekannt (Moodle hat nur den Anzeigenamen geliefert). */
function partes(texto, tipo) {
  const ps = (String(texto ?? "").match(PALABRA) ?? []).filter((p) => /\p{L}/u.test(p)).map((p) => {
    const cs = claves(p);
    return { claves: cs, tipo, particula: cs.some((c) => PARTICULAS.has(c)) };
  });
  // Besteht der Name nur aus solchen Wörtern (z. B. Nachname „Le“), zählen sie doch.
  if (ps.filter((p) => !p.particula).length < (tipo ? 1 : 2)) for (const p of ps) p.particula = false;
  return ps;
}

/** Eine Person als Liste von Namensteilen. Ohne getrennten Vor- und Nachnamen zählt der Anzeigename. */
function perfil(u, alias) {
  const n = partes(u.firstname, "N");
  const a = partes(u.lastname, "A");
  const todas = n.length && a.length ? [...n, ...a] : partes(u.fullname, null);
  const fuertes = todas.filter((p) => !p.particula);
  return { alias, partes: todas, total: fuertes.length, apellidos: fuertes[0]?.tipo ? fuertes.filter((p) => p.tipo === "A") : fuertes.slice(1).slice(-1) };
}

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const coincide = (parte, ks) => parte.claves.some((c) => ks.includes(c));
const mayuscula = (t) => /^[\p{Lu}\p{Lt}]/u.test(t.texto);

export class Anonimizador {
  constructor({ activo = false, semilla = "" } = {}) {
    this.activo = activo;
    this.semilla = semilla;
    this.porAlias = new Map();
    this.indice = new Map();
    this.sinLista = 0; // Kurse, deren Teilnehmerliste Moodle nicht herausgibt
    this.listoHasta = 0;
  }

  /** Lädt die Mitstudierenden aller Kurse (30 min zwischengespeichert). */
  async preparar(m) {
    if (!this.activo || Date.now() < this.listoHasta) return;
    const { userid } = await m.sitio();
    const cursos = await m.cursos();
    const gente = new Map();
    const protegidos = new Map();
    const listas = await Promise.all(cursos.map((c) => m.participantes(c.id).catch(() => null)));
    for (const us of listas) {
      for (const u of us ?? []) (u.id !== userid && !esProfesor(u) ? gente : protegidos).set(u.id, u);
    }
    this.cargar([...gente.values()], [...protegidos.values()].filter((u) => !gente.has(u.id)));
    this.sinLista = listas.filter((l) => !l).length;
    // Fehlt eine Liste, fehlen Namen: dann schon nach 5 Minuten wieder versuchen.
    this.listoHasta = Date.now() + (this.sinLista ? 5 : 30) * 60_000;
  }

  /**
   * Baut das Namensverzeichnis (getrennt von preparar, um es ohne Netz testen zu können).
   * `protegidos` (Lehrende, eigenes Konto) bleiben stehen, wenn ihr vollständiger Name im Text steht.
   */
  cargar(usuarios, protegidos = []) {
    this.porAlias.clear();
    this.indice = new Map(); // Wort → Personen, damit pro Text nur passende geprüft werden
    this.correos = new Map();
    this.literales = [];
    this.apellidos = new Set();
    this.cacheClaves = new Map();
    const indexar = (p) => {
      for (const c of new Set(p.partes.filter((x) => !x.particula).flatMap((x) => x.claves))) {
        if (this.indice.has(c)) this.indice.get(c).push(p);
        else this.indice.set(c, [p]);
      }
    };
    for (const u of usuarios) {
      const alias = aliasDe(u.id, this.semilla);
      this.porAlias.set(alias, { id: u.id, fullname: u.fullname });
      const p = perfil(u, alias);
      indexar(p);
      for (const a of p.apellidos) for (const c of a.claves) if (!CALENDARIO.has(c)) this.apellidos.add(c);
      if (u.email) this.correos.set(u.email.toLowerCase(), alias);
      // Anzeigenamen mit Zusätzen („Vorname (Rufname) Nachname“) genau so ersetzen, wie Moodle sie schreibt.
      const completo = (u.fullname ?? "").replace(/\s+/g, " ").trim();
      if (completo.includes(" ") && /[^\p{L}\p{M}\s'’-]/u.test(completo))
        this.literales.push([claves(completo.match(PALABRA)?.[0] ?? "")[0], new RegExp(`(?<![\\p{L}\\p{N}])${escapar(completo)}(?![\\p{L}\\p{N}])`, "giu"), alias]);
    }
    this.literales.sort((a, b) => b[1].source.length - a[1].source.length);
    for (const u of protegidos) {
      indexar(perfil(u, null));
      if (u.email) this.correos.set(u.email.toLowerCase(), null);
    }
  }

  _palabras(texto) {
    return Array.from(texto.matchAll(PALABRA), (m) => {
      let ks = this.cacheClaves.get(m[0]);
      if (!ks) {
        if (this.cacheClaves.size > 50_000) this.cacheClaves.clear();
        this.cacheClaves.set(m[0], (ks = claves(m[0])));
      }
      return { texto: m[0], ini: m.index, fin: m.index + m[0].length, claves: ks };
    });
  }

  /** Längster Treffer einer Person ab dem Wort `i`: mindestens zwei Namensteile, in beliebiger Reihenfolge. */
  _recorrer(texto, ts, i, p) {
    const sep = (j) => texto.slice(ts[j - 1].fin, ts[j].ini);
    const usadas = []; // Positionen in p.partes
    let corte = null; // Komma oder Tabellenstrich: { tipo, en }
    let hueco = false;
    let debil = false;
    let espacio = false;
    let mejor = null;
    const buscar = (j) => {
      const libre = (k) => p.partes[k] && !usadas.includes(k) && coincide(p.partes[k], ts[j].claves);
      const sig = usadas.length ? usadas.at(-1) + 1 : 0;
      if (libre(sig)) return sig;
      const k = p.partes.findIndex((_, x) => libre(x));
      if (k >= 0) return k;
      // Von uns gekürzter Text: „Vorname Nachn…“
      if (usadas.length && texto[ts[j].fin] === "…" && ts[j].texto.length >= 2)
        return p.partes.findIndex((x, y) => !usadas.includes(y) && !x.particula && x.claves.some((c) => ts[j].claves.some((t) => c.startsWith(t))));
      return -1;
    };
    for (let j = i; j < ts.length; j++) {
      if (j > i) {
        const s = sep(j);
        if (ESPACIO.test(s)) {
          espacio = true;
          if (s.includes("\n")) debil = true;
        } else if (COMA.test(s) || CELDA.test(s)) {
          if (corte) break;
          corte = { celda: s.includes("|"), en: usadas.length, fin: ts[j - 1].fin, ini: ts[j].ini };
          espacio = debil = true;
        } else if (!GUION.test(s) && !APOSTROFO.test(s)) break;
      }
      let k = buscar(j);
      if (k < 0) {
        // Ein unbekanntes Wort zwischen Vor- und Nachname: zweiter Vorname, Initiale oder „de“.
        const t = ts[j];
        const previa = usadas.length && p.partes[usadas.at(-1)];
        if (hueco || !previa || j + 1 >= ts.length || /[\n,|]/.test(sep(j))) break;
        if (!mayuscula(t) && !t.claves.some((c) => PARTICULAS.has(c))) break;
        const s = sep(j + 1);
        if (!(/^ $|^ $/.test(s) || GUION.test(s) || (t.texto.length === 1 && /^\.\s?$/.test(s)))) break;
        k = buscar(j + 1);
        if (k < 0 || p.partes[k].particula || (previa.tipo && previa.tipo === p.partes[k].tipo)) break;
        hueco = espacio = true;
        j++;
      }
      usadas.push(k);
      if (p.partes[k].particula || !espacio) continue; // „vorname-nachname“ in Links bleibt, sonst gingen sie kaputt
      const fuertes = usadas.filter((x) => !p.partes[x].particula);
      const n = fuertes.length;
      const tipos = new Set(fuertes.map((x) => p.partes[x].tipo));
      if (p.partes[k].tipo ? tipos.size < 2 : n < 2) continue;
      if (corte) {
        const antes = usadas.slice(0, corte.en).filter((x) => !p.partes[x].particula);
        const tras = usadas.slice(corte.en).filter((x) => !p.partes[x].particula);
        const solo = (xs, tipo) => xs.every((x) => p.partes[x].tipo === tipo);
        const bien = p.partes[k].tipo
          ? (solo(antes, "A") && solo(tras, "N")) || (corte.celda && solo(antes, "N") && solo(tras, "A"))
          : n === p.total || (!corte.celda && Math.max(...tras) < Math.min(...antes));
        if (!bien) continue;
      }
      // Nur der Anzeigename ist bekannt: Die ersten zwei von drei Teilen können zwei Vornamen sein. Folgt ein
      // fremdes Wort in Großschreibung, ist es wohl jemand anderes.
      if (!p.partes[k].tipo && p.total > 2 && n === 2 && fuertes.every((x) => p.partes.slice(0, x).filter((y) => !y.particula).length < 2)) {
        const t = ts[j + 1];
        if (t && /^[^\S\n]$/.test(sep(j + 1)) && mayuscula(t) && buscar(j + 1) < 0) continue;
      }
      mejor = { p, ini: i, fin: j, n, hueco, debil, celda: corte?.celda ? corte : null, exacto: n === p.total && !hueco, primera: usadas[0] };
    }
    if (mejor?.debil) {
      // „Vorname NACHNAME, VORNAME Nachname“: zwei Personen einer Liste, nicht eine.
      const junto = (j) => j > 0 && j < ts.length && /^[^\S\n]$/.test(sep(j)) ;
      if (junto(i) && mayuscula(ts[i - 1]) && junto(mejor.fin + 1) && mayuscula(ts[mejor.fin + 1])) return null;
    }
    return mejor;
  }

  /** Bester Treffer ab dem Wort `i` (meiste Namensteile, dann vollständiger Name, dann ohne Lücke). */
  _hallar(texto, ts, i) {
    let mejor = null;
    for (const p of new Set(ts[i].claves.flatMap((c) => this.indice.get(c) ?? []))) {
      const h = this._recorrer(texto, ts, i, p);
      if (!h || (!p.alias && !h.exacto)) continue;
      const d = mejor ? h.n - mejor.n || h.exacto - mejor.exacto || mejor.hueco - h.hueco || !!p.alias - !!mejor.p.alias : 1;
      if (d > 0) mejor = h;
    }
    return mejor;
  }

  _correo(correo) {
    const exacto = this.correos.get(correo.toLowerCase());
    if (exacto !== undefined) return exacto ?? correo;
    // Unbekannte Adresse der Form vorname.nachname@…
    const local = correo.split("@")[0].replace(/[^\p{L}\p{M}]+/gu, " ").trim();
    const ts = this._palabras(local);
    const h = ts.length > 1 ? this._hallar(local, ts, 0) : null;
    return h?.p.alias && h.fin === ts.length - 1 ? h.p.alias : correo;
  }

  aplicar(texto) {
    if (!this.activo || typeof texto !== "string" || !this.porAlias.size) return texto;
    let t = texto.includes("@") ? texto.replace(CORREO, (c) => this._correo(c)) : texto;
    let ts = this._palabras(t);
    if (this.literales.length) {
      const presentes = new Set(ts.map((x) => x.claves[0]));
      const antes = t;
      for (const [primera, re, alias] of this.literales) if (presentes.has(primera)) t = t.replace(re, alias);
      if (t !== antes) ts = this._palabras(t);
    }
    const sep = (j) => t.slice(ts[j - 1].fin, ts[j].ini);
    const trozos = [];
    let copiado = 0;
    let libre = 0; // erstes noch nicht verbrauchte Wort
    for (let i = 0; i < ts.length; i++) {
      const h = this._hallar(t, ts, i);
      if (!h) continue;
      // Über Zeile oder Komma hinweg nur, wenn darin kein anderer, zusammenhängender Name beginnt.
      if (h.debil) {
        let otro = false;
        for (let k = i + 1; k <= h.fin && !otro; k++) {
          const x = this._hallar(t, ts, k);
          otro = !!x && !x.debil && x.fin > h.fin;
        }
        if (otro) continue;
      }
      let { ini, fin } = h;
      if (h.p.alias) {
        // Davor: „von der“ und der erste Teil eines Doppelnamens („Anna-“).
        for (let k = h.primera - 1; ini > libre && h.p.partes[k]?.particula && coincide(h.p.partes[k], ts[ini - 1].claves) && ESPACIO.test(sep(ini)); k--) ini--;
        while (ini > libre && GUION.test(sep(ini)) && mayuscula(ts[ini - 1])) ini--;
        // Danach: weiterer Nachname, mit Bindestrich immer, sonst nur, wenn er im Kurs als Nachname vorkommt.
        for (let extra = false; fin + 1 < ts.length; fin++) {
          const s = sep(fin + 1);
          const sig = ts[fin + 1];
          const guion = GUION.test(s);
          if (!mayuscula(sig) || !(guion || (!extra && /^[^\S\n]$/.test(s) && sig.claves.some((c) => this.apellidos.has(c))))) break;
          if (this._hallar(t, ts, fin + 1)) break;
          if (!guion) extra = true;
        }
        const hasta = ts[fin].fin;
        const estrellas = (t.slice(ts[ini].ini, hasta).match(/\*/g) ?? []).join("");
        trozos.push(t.slice(copiado, ts[ini].ini), h.p.alias, estrellas);
        if (h.celda) trozos.push(t.slice(h.celda.fin, h.celda.ini), h.p.alias); // die Tabelle behält ihre Spalten
        copiado = hasta;
      }
      libre = fin + 1;
      i = fin;
    }
    return trozos.length ? trozos.join("") + t.slice(copiado) : t;
  }

  /** „Studi-7KQ2“ → { id, fullname } (um jemandem unter dem Alias zu schreiben). */
  resolver(texto) {
    if (!this.activo) return null;
    const m = String(texto).match(/(?:Studi|Estudiante)-([A-Z2-9]{4})/i);
    return m ? this.porAlias.get(`Studi-${m[1].toUpperCase()}`) ?? null : null;
  }
}
