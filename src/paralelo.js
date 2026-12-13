// Hilfen für gleichzeitige Arbeit: mehrere Abfragen auf einmal, ohne Moodle zu überlasten.

/** Führt fn für items mit höchstens `n` gleichzeitig aus; die Reihenfolge der Ergebnisse bleibt erhalten. */
export async function enParalelo(items, n, fn) {
  const salida = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        salida[k] = await fn(items[k], k);
      }
    }),
  );
  return salida;
}

/** Lässt höchstens `n` Aufgaben gleichzeitig laufen; die übrigen warten, bis ein Platz frei wird. */
export function limitador(n) {
  let activos = 0;
  const cola = [];
  return async (fn) => {
    if (activos >= n) await new Promise((r) => cola.push(r)); // übernimmt den Platz direkt von der fertigen Aufgabe
    else activos++;
    try {
      return await fn();
    } finally {
      const siguiente = cola.shift();
      if (siguiente) siguiente();
      else activos--;
    }
  };
}
