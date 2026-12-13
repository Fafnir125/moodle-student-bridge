// Was ein Werkzeug an den Client schickt: kurzer Text für die KI, Daten fürs Widget.
//
// Clients lesen ein MCP-Ergebnis verschieden:
//  - Claude Code gibt der KI nur `structuredContent`, sobald es da ist, und verwirft den Text.
//  - ChatGPT gibt der KI Text und `structuredContent`.
//  - `_meta` sieht die KI nie. Claude und VS Code reichen es ans Widget weiter, Cursor und (je nach Stand)
//    ChatGPT nicht.
// Deshalb liegen die Widget-Daten in `_meta`. Nur Clients, die `_meta` verschlucken, bekommen sie wie früher als
// `structuredContent`. Kommt beides nicht an, zeigt das Widget den Text.

/** Schlüssel der Widget-Daten in `_meta`. */
export const CLAVE_DATOS = "moodle-student-bridge/datos";

const OHNE_META = /openai|chatgpt|cursor/i;

/** Wohin mit den Widget-Daten: "meta", "structured" oder "0" (weglassen). MOODLE_WIDGETS geht vor dem Client. */
export function modoDatos(cliente, ajuste = process.env.MOODLE_WIDGETS) {
  const a = String(ajuste ?? "").trim().toLowerCase();
  if (["0", "false"].includes(a)) return "0";
  if (["meta", "structured"].includes(a)) return a;
  return OHNE_META.test(cliente ?? "") ? "structured" : "meta";
}

/** Hängt die Widget-Daten so an ein Ergebnis, wie der Client sie braucht. */
export function conDatos(salida, datos, modo) {
  if (!datos || modo === "0") return salida;
  if (modo === "structured") return { ...salida, structuredContent: datos };
  return { ...salida, _meta: { ...salida._meta, [CLAVE_DATOS]: datos } };
}
