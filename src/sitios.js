// Mehrere Moodles gleichzeitig (z. B. Universität und Institut). Immer eine Seite ist aktiv.
//
// In der .env (oder in Umgebungsvariablen):
//   MOODLE_URL / MOODLE_TOKEN / MOODLE_NOMBRE           → Hauptseite (Standardname „principal“)
//   MOODLE_URL_<X> / MOODLE_TOKEN_<X> / MOODLE_NOMBRE_<X> → weitere Seiten (Standardname <x>)
//   MOODLE_SITIO                                          → Name der beim Start aktiven Seite (optional)

import { Moodle, MoodleError, normalizar } from "./moodle.js";

export function leerSitios(env = process.env) {
  const sitios = [];
  if (env.MOODLE_URL || env.MOODLE_TOKEN) sitios.push({ nombre: (env.MOODLE_NOMBRE || "principal").trim(), url: env.MOODLE_URL, token: env.MOODLE_TOKEN, sufijo: "" });
  for (const clave of Object.keys(env).sort()) {
    const m = clave.match(/^MOODLE_URL_([A-Z0-9]+)$/);
    if (!m) continue;
    const sufijo = m[1];
    sitios.push({ nombre: (env[`MOODLE_NOMBRE_${sufijo}`] || sufijo.toLowerCase()).trim(), url: env[clave], token: env[`MOODLE_TOKEN_${sufijo}`], sufijo });
  }
  const nombres = sitios.map((s) => normalizar(s.nombre));
  const repetido = nombres.find((n, i) => nombres.indexOf(n) !== i);
  if (repetido) throw new MoodleError(`Es gibt zwei Moodle-Seiten mit dem Namen „${repetido}“. Nutze verschiedene MOODLE_NOMBRE_<X>.`, "config");
  return sitios;
}

export class Sitios {
  constructor(lista, { escritura = false, restringido = false, inicial } = {}) {
    this.lista = lista;
    this.escritura = escritura;
    this.restringido = restringido;
    this.instancias = new Map();
    this.alCambiar = [];
    this.anteriores = [];
    this.activo = lista.length ? (inicial ? this.buscar(inicial).nombre : lista[0].nombre) : null;
  }

  buscar(nombre) {
    const q = normalizar(String(nombre ?? ""));
    const s = this.lista.find((x) => normalizar(x.nombre) === q) ?? this.lista.find((x) => normalizar(x.nombre).includes(q));
    if (!s) throw new MoodleError(`Es gibt keine Seite namens „${nombre}“. Seiten: ${this.lista.map((x) => x.nombre).join(", ") || "keine"}.`);
    return s;
  }

  /** Client der aktiven Seite (wird beim ersten Mal erzeugt). */
  actual() {
    if (!this.activo) return new Moodle({ url: undefined, token: undefined }); // wirft den Konfigurationsfehler
    if (!this.instancias.has(this.activo)) {
      const s = this.buscar(this.activo);
      this.instancias.set(this.activo, new Moodle({ url: s.url, token: s.token, escritura: this.escritura, restringido: this.restringido }));
    }
    return this.instancias.get(this.activo);
  }

  usar(nombre) {
    const s = this.buscar(nombre);
    if (s.nombre !== this.activo) {
      this.activo = s.nombre;
      for (const fn of this.alCambiar) fn(s);
    }
    return s;
  }

  /** Tauscht das Token einer Seite im laufenden Betrieb (z. B. erneuert über die Seite „Moodle verbinden“). */
  cambiarToken(nombre, token) {
    const s = this.buscar(nombre);
    if (s.token) this.anteriores.push(s.token);
    s.token = token;
    s.actualizado = Date.now();
    this.instancias.delete(s.nombre);
    return s;
  }

  /** Alle Tokens (aktuelle und frühere), um sie aus jeder Ausgabe zu entfernen. */
  tokens() {
    return [...this.lista.map((s) => s.token), ...this.anteriores].filter(Boolean);
  }
}
