import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { claveToken, crearPersistencia, decodificarLaunch, enlaceLaunch } from "../src/credenciales.js";
import { Sitios } from "../src/sitios.js";
import { generarClave } from "../src/remoto.js";

const fetchReal = globalThis.fetch;
const md5 = (s) => createHash("md5").update(s).digest("hex");
const enlaceDe = (siteurl, passport, token) => `moodlemobile://token=${Buffer.from(`${md5(siteurl + passport)}:::${token}`).toString("base64")}`;

test("decodificarLaunch: Moodle-Signatur, akzeptierte Formate und Ablehnungen", () => {
  const tok = "a".repeat(32);
  const e = enlaceDe("https://m.edu", "abc123", tok);
  assert.equal(decodificarLaunch(e, { siteurl: "https://m.edu", passport: "abc123" }), tok);
  assert.equal(decodificarLaunch(e.replace("moodlemobile://token=", "")), tok, "solo el base64");
  assert.equal(decodificarLaunch(`  ${tok.toUpperCase()}  `), tok, "el token directo");
  assert.throws(() => decodificarLaunch(e, { siteurl: "https://m.edu", passport: "otro" }), /gehört nicht zu dieser Anmeldung/);
  assert.throws(() => decodificarLaunch("hola"), /sieht nicht nach/i);
  assert.match(enlaceLaunch("https://m.edu/", "p1"), /^https:\/\/m\.edu\/admin\/tool\/mobile\/launch\.php\?service=moodle_mobile_app&passport=p1&urlscheme=moodlemobile$/);
});

test("Speichern in Render: aktualisiert die Variable und startet ein neues Deployment", async () => {
  const llamadas = [];
  globalThis.fetch = async (url, init) => {
    llamadas.push({ url: String(url), metodo: init.method, auth: init.headers.Authorization, cuerpo: init.body });
    return new Response("{}", { status: 200 });
  };
  const p = crearPersistencia({ RENDER_API_KEY: "rnd_x", RENDER_SERVICE_ID: "srv-1" });
  assert.equal(p.tipo, "render");
  const msg = await p.guardar(claveToken(""), "b".repeat(32));
  assert.match(msg, /neu bereitgestellt/);
  assert.deepEqual(llamadas.map((l) => [l.metodo, l.url]), [
    ["PUT", "https://api.render.com/v1/services/srv-1/env-vars/MOODLE_TOKEN"],
    ["POST", "https://api.render.com/v1/services/srv-1/deploys"],
  ]);
  assert.equal(llamadas[0].auth, "Bearer rnd_x");
  assert.equal(JSON.parse(llamadas[0].cuerpo).value, "b".repeat(32));
  assert.equal(claveToken("INST"), "MOODLE_TOKEN_INST");
  globalThis.fetch = fetchReal;
});

test("Speichern in Datei und im Arbeitsspeicher", async () => {
  const dir = await mkdtemp(join(tmpdir(), "msb-datos-"));
  const a = crearPersistencia({ MOODLE_DATOS: dir });
  await a.guardar("MOODLE_TOKEN", "c".repeat(32));
  assert.deepEqual(await a.cargar(), { MOODLE_TOKEN: "c".repeat(32) });
  const m = crearPersistencia({});
  assert.equal(m.tipo, "memoria");
  assert.match(await m.guardar("MOODLE_TOKEN", "x"), /Nur im Arbeitsspeicher/);
});

test("Sitios.cambiarToken: neuer Client, und das alte Token bleibt verborgen", () => {
  const s = new Sitios([{ nombre: "uni", url: "https://u.edu", token: "viejo".padEnd(32, "0"), sufijo: "" }]);
  const antes = s.actual();
  s.cambiarToken("uni", "nuevo".padEnd(32, "0"));
  assert.notEqual(s.actual(), antes);
  assert.equal(s.actual().token, "nuevo".padEnd(32, "0"));
  assert.deepEqual(s.tokens().sort(), ["nuevo".padEnd(32, "0"), "viejo".padEnd(32, "0")].sort());
});

// ---------------- de punta a punta: Moodle falso con inicio de sesión de Microsoft

function moodleSso() {
  const usuarios = new Map([["d".repeat(32), { userid: 9, fullname: "Ana Pérez" }]]); // token vencido no está aquí
  const srv = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const partes = [];
    for await (const c of req) partes.push(c);
    const p = new URLSearchParams(Buffer.concat(partes).toString());
    const json = (o) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(o));
    };
    const base = `http://127.0.0.1:${srv.address().port}`;
    if (url.pathname === "/lib/ajax/service-nologin.php")
      return json([{ error: false, data: { identityproviders: [{ name: "Microsoft Office 365" }], showloginform: 0, httpswwwroot: base, sitename: "Moodle SSO" } }]);
    const u = usuarios.get(p.get("wstoken"));
    if (!u) return json({ exception: "x", errorcode: "invalidtoken", message: "Token no válido" });
    return json({ ...u, sitename: "Moodle SSO", functions: [] });
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok({ srv, base: `http://127.0.0.1:${srv.address().port}`, usuarios })));
}

test("Moodle verbinden: abgelaufenes Token → Link → Anmeldung mit Microsoft → neues Token aktiv und gespeichert", async () => {
  const moodle = await moodleSso();
  const datos = await mkdtemp(join(tmpdir(), "msb-conectar-"));
  const clave = generarClave();
  const puerto = 43000 + Math.floor(Math.random() * 2000);
  const base = `http://127.0.0.1:${puerto}`;
  const srv = spawn(process.execPath, ["src/index.js", "--http"], {
    env: { ...process.env, MOODLE_URL: moodle.base, MOODLE_TOKEN: "0".repeat(32), MOODLE_REMOTO_CLAVE: clave, PORT: String(puerto), MOODLE_REMOTO_URL_PUBLICA: base, MOODLE_DATOS: datos },
    stdio: ["ignore", "ignore", "pipe"],
  });
  await new Promise((ok) => srv.stderr.on("data", (d) => String(d).includes("lauscht auf") && ok()));
  const c = new Client({ name: "t", version: "0" });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${clave}`)));
  const t = async (n, a = {}) => (await c.callTool({ name: n, arguments: a })).content.map((x) => x.text).join("\n");
  try {
    // 1. El token está vencido: la herramienta lo dice y sugiere conectar_moodle
    assert.match(await t("quien_soy"), /conectar_moodle/);

    // 2. Enlace temporal (sin la clave del servidor)
    const r = await t("conectar_moodle");
    const enlace = r.match(/\[Moodle verbinden\]\(([^)]+)\)/)[1];
    assert.ok(!r.includes(clave), "la clave del conector no aparece en el chat");

    // 3. La página ofrece Microsoft y NO el formulario de contraseña (el sitio no lo tiene)
    const html = await (await fetch(enlace)).text();
    assert.match(html, /Anmelden mit Microsoft Office 365/);
    assert.doesNotMatch(html, /name="contrasena"/);
    const f = html.match(/name="f" value="([^"]+)"/)[1];
    const passport = decodeURIComponent(html.match(/passport=([0-9a-f]+)/)[1]);

    const enviar = (cuerpo) => fetch(enlace, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(cuerpo) });

    // 4. Un enlace con otro passport se rechaza
    const malo = await enviar({ f, enlace: enlaceDe(moodle.base, "otro", "b".repeat(32)) });
    assert.match(await malo.text(), /gehört nicht zu dieser Anmeldung/);

    // 5. Con el passport correcto: conectado y guardado
    moodle.usuarios.set("b".repeat(32), { userid: 9, fullname: "Ana Pérez" });
    const html2 = await (await fetch(enlace)).text();
    const f2 = html2.match(/name="f" value="([^"]+)"/)[1];
    const pp2 = html2.match(/passport=([0-9a-f]+)/)[1];
    const ok = await enviar({ f: f2, enlace: enlaceDe(moodle.base, pp2, "b".repeat(32)) });
    const okHtml = await ok.text();
    assert.equal(ok.status, 200, okHtml);
    assert.match(okHtml, /Verbunden als <b>Ana Pérez<\/b>/);
    assert.ok(!okHtml.includes("b".repeat(32)), "el token no se muestra");

    // 6. El MCP ya usa el token nuevo y quedó guardado en disco
    assert.match(await t("quien_soy"), /Ana Pérez/);
    assert.equal(JSON.parse(await readFile(join(datos, "token.json"), "utf8")).MOODLE_TOKEN, "b".repeat(32));
    assert.equal((await fetch(enlace)).status, 404, "el enlace era de un solo uso");

    // 7. Puerta de respaldo con la clave, y una clave incorrecta da 404
    assert.equal((await fetch(`${base}/conectar/${clave}`)).status, 200);
    assert.equal((await fetch(`${base}/conectar/${"x".repeat(43)}`)).status, 404);

    // 8. Otra cuenta sin marcar la casilla se rechaza
    moodle.usuarios.set("c".repeat(32), { userid: 77, fullname: "Otra Persona" });
    const h3 = await (await fetch(`${base}/conectar/${clave}`)).text();
    const r3 = await fetch(`${base}/conectar/${clave}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ f: h3.match(/name="f" value="([^"]+)"/)[1], enlace: enlaceDe(moodle.base, h3.match(/passport=([0-9a-f]+)/)[1], "c".repeat(32)) }),
    });
    assert.match(await r3.text(), /gehört zu einem anderen Konto/);
    assert.match(await t("quien_soy"), /Ana Pérez/, "sigue conectado a la cuenta original");
  } finally {
    await c.close().catch(() => {});
    srv.kill();
    moodle.srv.close();
  }
});
