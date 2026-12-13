import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { claveValida, crearLimitador, generarClave, mismaClave } from "../src/remoto.js";

test("Schlüssel: Mindestlänge, sichere Zeichen und konstanter Vergleich", () => {
  const c = generarClave();
  assert.ok(claveValida(c) && c.length >= 43);
  assert.equal(claveValida("corta"), false);
  assert.equal(claveValida("x".repeat(40) + "/../"), false);
  assert.equal(mismaClave("/mcp/abc", "/mcp/abc"), true);
  assert.equal(mismaClave("/mcp/abd", "/mcp/abc"), false);
  assert.equal(mismaClave("/mcp/ab", "/mcp/abc"), false);
});

test("Begrenzer: sperrt beim Überschreiten und erholt sich nach einer Minute", () => {
  let t = 0;
  const ok = crearLimitador(3, () => t);
  assert.deepEqual([ok("a"), ok("a"), ok("a"), ok("a")], [true, true, true, false]);
  assert.equal(ok("b"), true, "otra IP tiene su propio cupo");
  t = 61_000;
  assert.equal(ok("a"), true);
});

/** Arranca el servidor remoto real en un puerto libre (Moodle inalcanzable: no se usa la red). */
async function arrancar(env) {
  const clave = generarClave();
  const srv = spawn(process.execPath, ["src/index.js", "--http"], {
    env: { ...process.env, MOODLE_URL: "http://127.0.0.1:9", MOODLE_TOKEN: "f".repeat(32), MOODLE_REMOTO_CLAVE: clave, PORT: "0", ...env },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let log = "";
  const puerto = await new Promise((ok, mal) => {
    const t = setTimeout(() => mal(new Error(`no arrancó: ${log}`)), 15_000);
    srv.stderr.on("data", (d) => {
      log += d;
      const m = log.match(/lauscht auf http:\/\/127\.0\.0\.1:(\d+)/);
      if (m) {
        clearTimeout(t);
        ok(Number(m[1]));
      }
    });
  });
  return { srv, clave, base: `http://127.0.0.1:${puerto}`, log: () => log };
}

test("Remote-Server: Routen, Schlüssel und Werkzeuge über HTTP", async () => {
  const { srv, clave, base, log } = await arrancar({});
  try {
    assert.ok(!log().includes(clave), "la clave no se imprime si viene de la configuración");
    assert.equal((await fetch(`${base}/salud`)).status, 200);
    assert.equal((await fetch(`${base}/`)).status, 404);
    assert.equal((await fetch(`${base}/mcp/${"x".repeat(43)}`, { method: "POST" })).status, 404);
    assert.equal((await fetch(`${base}/mcp/${clave}`, { method: "GET" })).status, 400, "sin sesión ni inicialización");
    const c = new Client({ name: "t", version: "0" });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${clave}`)));
    const nombres = (await c.listTools()).tools.map((t) => t.name);
    assert.ok(nombres.includes("resumen_semanal") && nombres.includes("asistencia"));
    assert.ok(nombres.includes("descargar_materiales") && nombres.includes("archivos_privados"), "en remoto descarga con enlaces");
    assert.ok(!nombres.some((n) => n.startsWith("preparar_")), "sin modo escritura");
    assert.equal((await c.listPrompts()).prompts.length, 7);
    await c.close();
  } finally {
    srv.kill();
  }
});

test("Remote-Server: Schreiben verlangt doppelte Sicherung und lädt nie lokale Dateien hoch", async () => {
  const solo = await arrancar({ MOODLE_ESCRITURA: "1" });
  try {
    const c = new Client({ name: "t", version: "0" });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${solo.base}/mcp/${solo.clave}`)));
    assert.ok(!(await c.listTools()).tools.some((t) => t.name === "preparar_entrega"), "MOODLE_ESCRITURA sola no basta en remoto");
    await c.close();
  } finally {
    solo.srv.kill();
  }
  const doble = await arrancar({ MOODLE_ESCRITURA: "1", MOODLE_REMOTO_ESCRITURA: "1" });
  try {
    const c = new Client({ name: "t", version: "0" });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${doble.base}/mcp/${doble.clave}`)));
    assert.ok((await c.listTools()).tools.some((t) => t.name === "preparar_entrega"));
    const r = await c.callTool({ name: "preparar_entrega", arguments: { tarea: "1", archivos: ["C:/tarea.zip"] } });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /Im Remote-Modus lassen sich keine Dateien vom Gerät lesen/);
    assert.ok(!(await c.listTools()).tools.some((t) => t.name === "preparar_subida"), "ya no hay página de subida");
    await c.close();
  } finally {
    doble.srv.kill();
  }
});

test("Remote-Server: der eingeschränkte Modus verlangt einen eigenen Schlüssel", async () => {
  const base = { MOODLE_ESCRITURA: "1", MOODLE_REMOTO_ESCRITURA: "1", MOODLE_MODO_RESTRINGIDO: "1", MOODLE_ACEPTO_RESPONSABILIDAD: "si" };
  for (const [extra, esperado] of [[{}, false], [{ MOODLE_REMOTO_RESTRINGIDO: "1" }, true]]) {
    const s = await arrancar({ ...base, ...extra });
    try {
      const c = new Client({ name: "t", version: "0" });
      await c.connect(new StreamableHTTPClientTransport(new URL(`${s.base}/mcp/${s.clave}`)));
      const hay = (await c.listTools()).tools.some((t) => t.name.startsWith("restringido_"));
      assert.equal(hay, esperado, JSON.stringify(extra));
      await c.close();
    } finally {
      s.srv.kill();
    }
  }
});

test("eine unbekannte Sitzung (Server neu gestartet) wird trotzdem bedient statt mit 404", async () => {
  const { iniciarRemoto } = await import("../src/remoto.js");
  const { McpServer } = await import("@modelcontextprotocol/sdk/server/mcp.js");
  const crear = () => {
    const s = new McpServer({ name: "x", version: "1" });
    s.registerTool("hola", { description: "h" }, async () => ({ content: [{ type: "text", text: "hola!" }] }));
    return s;
  };
  const r = await iniciarRemoto(crear, { puerto: 0, host: "127.0.0.1", clave: "k".repeat(43), silencioso: true });
  try {
    const res = await fetch(`http://127.0.0.1:${r.puerto}/mcp/${"k".repeat(43)}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-session-id": "de-antes-del-reinicio", "mcp-protocol-version": "2025-06-18" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "hola", arguments: {} } }),
    });
    assert.equal(res.status, 200);
    assert.match(await res.text(), /hola!/);
  } finally {
    await r.cerrar();
  }
});
