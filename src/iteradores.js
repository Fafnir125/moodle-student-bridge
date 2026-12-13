// Kompatibilität mit Node 20: PDF.js (in unpdf) nutzt das globale `Iterator` und seine Methoden
// (filter, find, some ...), die erst mit Node 22 kamen. Ohne dies scheitert das Lesen von PDFs in Node 20 mit
// „ReferenceError: Iterator is not defined“. Ab Node 22 passiert hier nichts.

const ProtoIterador = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));

function* generar(fuente, paso) {
  let i = 0;
  for (const v of { [Symbol.iterator]: () => fuente }) {
    const r = paso(v, i++);
    if (r === FIN) return;
    if (r !== SALTAR) yield* r;
  }
}
const FIN = Symbol("fin");
const SALTAR = Symbol("saltar");

const metodos = {
  map(fn) { return generar(this, (v, i) => [fn(v, i)]); },
  filter(fn) { return generar(this, (v, i) => (fn(v, i) ? [v] : SALTAR)); },
  take(n) { let k = 0; return generar(this, (v) => (k++ < n ? [v] : FIN)); },
  drop(n) { let k = 0; return generar(this, (v) => (k++ < n ? SALTAR : [v])); },
  flatMap(fn) { return generar(this, (v, i) => fn(v, i)); },
  toArray() { const a = []; for (const v of { [Symbol.iterator]: () => this }) a.push(v); return a; },
  forEach(fn) { let i = 0; for (const v of { [Symbol.iterator]: () => this }) fn(v, i++); },
  some(fn) { let i = 0; for (const v of { [Symbol.iterator]: () => this }) if (fn(v, i++)) return true; return false; },
  every(fn) { let i = 0; for (const v of { [Symbol.iterator]: () => this }) if (!fn(v, i++)) return false; return true; },
  find(fn) { let i = 0; for (const v of { [Symbol.iterator]: () => this }) if (fn(v, i++)) return v; return undefined; },
  reduce(fn, ...inicial) {
    let i = 0;
    let acc;
    let hay = inicial.length > 0;
    if (hay) acc = inicial[0];
    for (const v of { [Symbol.iterator]: () => this }) {
      if (!hay) { acc = v; hay = true; i++; continue; }
      acc = fn(acc, v, i++);
    }
    if (!hay) throw new TypeError("Reduce of empty iterator with no initial value");
    return acc;
  },
};

export function asegurarIteradores() {
  for (const [nombre, fn] of Object.entries(metodos)) {
    if (typeof ProtoIterador[nombre] !== "function") {
      Object.defineProperty(ProtoIterador, nombre, { value: fn, writable: true, configurable: true });
    }
  }
  if (typeof globalThis.Iterator === "undefined") {
    function Iterator() {}
    Iterator.prototype = ProtoIterador;
    Object.defineProperty(globalThis, "Iterator", { value: Iterator, writable: true, configurable: true });
  }
}

asegurarIteradores();
