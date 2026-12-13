// Remote-Modus: MCP-Server über HTTP (Streamable HTTP), nutzbar auf claude.ai (Web und mobil)
// als „benutzerdefinierter Connector“. Gedacht für EINE Person: Ihr Token liegt nur auf diesem Server.
//
// Sicherheit:
//  - Die URL enthält einen langen geheimen Schlüssel: https://dein-server/mcp/<MOODLE_REMOTO_CLAVE>
//    (die Connectoren von claude.ai erlauben keine eigenen Kopfzeilen). Verglichen wird in konstanter Zeit.
//    Jede andere Route antwortet mit 404, genau wie ein falscher Schlüssel, ohne Hinweise zu geben.
//  - Grenzen für Anfragen pro IP und Größe des Inhalts. Sitzungen laufen bei Inaktivität ab.
//  - Lauscht standardmäßig nur auf 127.0.0.1 (für einen Tunnel); in Containern HOST=0.0.0.0.
//  - Schutz vor DNS-Rebinding, wenn MOODLE_REMOTO_HOSTS gesetzt ist.
//  - Route (enthält den Schlüssel) und Inhalt der Anfragen werden nie protokolliert.

import { createServer } from "node:http";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { disposicion, enlaces, nuevoId, urlPublica } from "./enlaces.js";
import { claveToken, comprobarToken, configPublica, decodificarLaunch, enlaceLaunch, nuevoPasaporte, tokenConContrasena } from "./credenciales.js";

const escHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Minimale Seite ohne JavaScript und externe Inhalte (strenge CSP). */
function pagina(titulo, cuerpo) {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${escHtml(titulo)}</title><style>
body{font-family:system-ui,sans-serif;max-width:32rem;margin:2rem auto;padding:0 1rem;color:#1a1a1a;background:#fafafa}
h1{font-size:1.3rem}.caja{background:#fff;border:1px solid #ddd;border-radius:12px;padding:1rem 1.2rem}
.ok{color:#0a7a2f}.mal{color:#b00020}small{color:#555}button{font-size:1rem;padding:.7rem 1.2rem;border-radius:8px;border:0;background:#1f4fd6;color:#fff;margin-top:1rem}
input[type=file]{margin-top:.8rem;max-width:100%}li{margin:.2rem 0}
@media (prefers-color-scheme:dark){body{background:#111;color:#eee}.caja{background:#1c1c1c;border-color:#333}small{color:#aaa}}
</style></head><body><h1>${escHtml(titulo)}</h1><div class="caja">${cuerpo}</div><p><small>moodle-student-bridge · temporärer Link</small></p></body></html>`;
}

function enviarHtml(res, status, html) {
  if (res.headersSent) return;
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
  });
  res.end(html);
}

/** GET /d/<id>: liefert die Datei (fragt sie in dem Moment bei Moodle ab; das Token verlässt den Server nicht). */
async function servirDescarga(id, res, log) {
  const e = enlaces.tomarDescarga(id);
  if (!e) return enviarHtml(res, 404, pagina("Link nicht verfügbar", '<p class="mal">Dieser Link ist abgelaufen oder wurde schon benutzt.</p><p>Bitte den Assistenten um einen neuen.</p>'));
  try {
    const { nombre, tipo, datos } = await e.generar();
    res.writeHead(200, {
      "Content-Type": tipo || "application/octet-stream",
      "Content-Length": datos.length,
      "Content-Disposition": disposicion(nombre),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    });
    res.end(datos);
  } catch (err) {
    log(`[remoto] Download fehlgeschlagen: ${err.message}`);
    enviarHtml(res, 502, pagina("Herunterladen fehlgeschlagen", `<p class="mal">${escHtml(err.message)}</p>`));
  }
}

// ------------------------------------------------------------------ Moodle verbinden (Token erneuern)

const formularios = new Map(); // ID des Formulars → { sitio, passport, expira }
const limiteConectar = crearLimitador(5); // 5 Versuche pro Minute …
const intentosConectar = new Map(); // … und 10 alle 15 min pro IP
function permitidoConectar(ip) {
  const t = Date.now();
  const lista = (intentosConectar.get(ip) ?? []).filter((x) => t - x < 15 * 60_000);
  lista.push(t);
  intentosConectar.set(ip, lista);
  return limiteConectar(ip) && lista.length <= 10;
}

async function leerFormulario(req) {
  const partes = [];
  let tam = 0;
  for await (const c of req) {
    tam += c.length;
    if (tam > 16 * 1024) throw Object.assign(new Error("Formular zu groß"), { status: 413 });
    partes.push(c);
  }
  return Object.fromEntries(new URLSearchParams(Buffer.concat(partes).toString("utf8")));
}

async function paginaConectar(ruta, conexion, sitioFijo, aviso = "") {
  const { sitios } = conexion;
  const nombre = sitioFijo ?? sitios.activo;
  const s = sitios.buscar(nombre);
  let conf = { sso: [], formulario: true, siteurl: s.url, sitename: s.nombre };
  try {
    conf = await configPublica(s.url);
  } catch {}
  const fid = nuevoId();
  const passport = nuevoPasaporte();
  formularios.set(fid, { sitio: s.nombre, passport, siteurl: conf.siteurl, expira: Date.now() + 30 * 60_000 });
  for (const [k, v] of formularios) if (v.expira < Date.now()) formularios.delete(k);
  const otros = !sitioFijo && sitios.lista.length > 1 ? `<p><small>Seite: <b>${escHtml(s.nombre)}</b>. Für eine andere Seite wechsle zuerst mit cambiar_sitio und bitte um einen neuen Link.</small></p>` : "";
  const sso = conf.sso.length
    ? `<h2 style="font-size:1.05rem">1. Anmelden mit ${escHtml(conf.sso.join(" / "))}</h2>
<p><a href="${escHtml(enlaceLaunch(conf.siteurl, passport))}" target="_blank" rel="noopener noreferrer"><b>➜ Bei Moodle anmelden</b></a></p>
<p><small>Am Ende versucht Moodle, die offizielle App mit einem Link <code>moodlemobile://token=…</code> zu öffnen. Diesen Link musst du kopieren:</small></p>
<ul><li><small><b>Am Computer (Chrome oder Edge):</b> Öffne vor dem Klick F12 → Tab <b>Konsole</b>. Dort erscheint „Failed to launch 'moodlemobile://token=…'“: Kopiere, was zwischen den Anführungszeichen steht. (Es steht auch im Tab Netzwerk bei der Anfrage <i>launch.php</i>, Kopfzeile <i>Location</i>.)</small></li>
<li><small><b>Am Handy</b> zeigt der Browser diesen Link nicht: Mach es an einem Computer.</small></li></ul>
<h2 style="font-size:1.05rem">2. Link hier einfügen</h2>
<textarea name="enlace" aria-label="Link moodlemobile://token=…" rows="3" style="width:100%" placeholder="moodlemobile://token=…" autocomplete="off" spellcheck="false"></textarea>`
    : "";
  const clave = conf.formulario
    ? `${sso ? "<p><small>— oder, wenn dein Konto ein Moodle-Passwort hat —</small></p>" : ""}<p><label>Anmeldename<br><input name="usuario" autocomplete="username" style="width:100%"></label></p>
<p><label>Passwort<br><input name="contrasena" type="password" autocomplete="current-password" style="width:100%"></label></p>
<p><small>Das Passwort dient nur dazu, das Token bei Moodle anzufordern: Es wird nirgends gespeichert.</small></p>`
    : "";
  return pagina(
    "Moodle verbinden",
    `${aviso}<p>Erneuere den Zugang von <b>moodle-student-bridge</b> zu <b>${escHtml(conf.sitename || s.nombre)}</b>.</p>${otros}
<form method="post" action="${escHtml(ruta)}"><input type="hidden" name="f" value="${fid}">${sso}${clave}
<p><label><input type="checkbox" name="otra_cuenta" value="1"> Es ist ein anderes Moodle-Konto (Konto wechseln)</label></p>
<button type="submit">Verbinden</button></form>
<p><small>Dein Token bleibt nur auf deinem Server. Die URL des claude.ai-Connectors ändert sich nicht.</small></p>`,
  );
}

/** GET/POST /conectar/<ID oder Schlüssel>: Token erneuern, ohne die Konfiguration von Hand zu ändern. */
async function servirConectar(req, res, ruta, conexion, entrada, ip, log) {
  if (!conexion) return enviarHtml(res, 404, pagina("Nicht verfügbar", "<p>Auf diesem Server lässt sich das Token nicht über das Web erneuern.</p>"));
  const sitioFijo = entrada?.sitio;
  if (req.method === "GET") return enviarHtml(res, 200, await paginaConectar(ruta, conexion, sitioFijo));
  if (req.method !== "POST") return enviarHtml(res, 405, pagina("Methode nicht erlaubt", ""));
  if (!permitidoConectar(ip)) return enviarHtml(res, 429, pagina("Zu viele Versuche", '<p class="mal">Warte ein paar Minuten, bevor du es wieder versuchst.</p>'));

  const f = await leerFormulario(req);
  const form = formularios.get(f.f ?? "");
  const reintentar = (msg) => paginaConectar(ruta, conexion, sitioFijo, `<p class="mal">${escHtml(msg)}</p>`).then((h) => enviarHtml(res, 400, h));
  if (!form || form.expira < Date.now()) return reintentar("Das Formular ist abgelaufen. Versuche es auf dieser Seite noch einmal.");
  formularios.delete(f.f);
  const s = conexion.sitios.buscar(form.sitio);
  try {
    let token;
    if ((f.enlace ?? "").trim()) token = decodificarLaunch(f.enlace, { siteurl: form.siteurl, passport: form.passport });
    else if (f.usuario && f.contrasena) token = await tokenConContrasena(s.url, f.usuario, f.contrasena);
    else return reintentar("Füge den Link moodlemobile://… ein oder gib Anmeldename und Passwort an.");

    const nuevo = await comprobarToken(s.url, token);
    const anterior = s.token ? await comprobarToken(s.url, s.token).catch(() => null) : null;
    if (anterior && anterior.userid !== nuevo.userid && f.otra_cuenta !== "1")
      return reintentar(`Diese Anmeldung gehört zu einem anderen Konto (${nuevo.fullname}); der Server ist verbunden als ${anterior.fullname}. Wenn du wirklich das Konto wechseln willst, setze das Häkchen.`);

    conexion.sitios.cambiarToken(s.nombre, token);
    let persistencia;
    try {
      persistencia = await conexion.persistencia.guardar(claveToken(s.sufijo), token);
    } catch (e) {
      persistencia = `⚠ Wird schon genutzt, ließ sich aber nicht dauerhaft speichern: ${e.message}`;
    }
    if (entrada) enlaces.borrar(entrada.id);
    log(`[remoto] Token erneuert für die Seite „${s.nombre}“ (${conexion.persistencia.tipo})`);
    return enviarHtml(
      res,
      200,
      pagina("Moodle verbunden", `<p class="ok">✔ Verbunden als <b>${escHtml(nuevo.fullname)}</b> bei ${escHtml(nuevo.sitename)}.</p><p><small>${escHtml(persistencia)}</small></p><p>Du kannst jetzt in den Chat zurückkehren.</p>`),
    );
  } catch (e) {
    return reintentar(e.message);
  }
}

const MAX_CUERPO = 1024 * 1024; // 1 MB
const INACTIVIDAD_MS = 30 * 60_000;

export function claveValida(clave) {
  return typeof clave === "string" && clave.length >= 32 && /^[A-Za-z0-9_-]+$/.test(clave);
}

export function generarClave() {
  return randomBytes(32).toString("base64url");
}

/** Vergleicht in konstanter Zeit (verrät nicht, wie viele Zeichen übereinstimmen). */
export function mismaClave(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Einfache Grenze für Anfragen pro IP (gleitendes Fenster von 1 Minute). */
export function crearLimitador(maxPorMinuto = 120, ahora = () => Date.now()) {
  const marcas = new Map();
  return (ip) => {
    const t = ahora();
    const lista = (marcas.get(ip) ?? []).filter((x) => t - x < 60_000);
    lista.push(t);
    marcas.set(ip, lista);
    if (marcas.size > 10_000) marcas.clear();
    return lista.length <= maxPorMinuto;
  };
}

function leerCuerpo(req) {
  return new Promise((ok, mal) => {
    let tam = 0;
    const partes = [];
    req.on("data", (c) => {
      tam += c.length;
      if (tam > MAX_CUERPO) {
        mal(Object.assign(new Error("Anfrage zu groß"), { status: 413 }));
        req.destroy();
      } else partes.push(c);
    });
    req.on("end", () => {
      if (!partes.length) return ok(undefined);
      try {
        ok(JSON.parse(Buffer.concat(partes).toString("utf8")));
      } catch {
        mal(Object.assign(new Error("Ungültiges JSON"), { status: 400 }));
      }
    });
    req.on("error", mal);
  });
}

const responder = (res, status, cuerpo, tipo = "text/plain; charset=utf-8") => {
  if (res.headersSent) return;
  res.writeHead(status, { "Content-Type": tipo, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
  res.end(cuerpo);
};

/**
 * Startet den HTTP-Server.
 * @param crearServidor  () => McpServer   (pro Sitzung ein neuer)
 */
export async function iniciarRemoto(crearServidor, { escritura = false, puerto, host, clave, silencioso = false, conexion } = {}) {
  puerto = Number(puerto ?? process.env.PORT ?? process.env.MOODLE_REMOTO_PUERTO ?? 3000);
  host = host ?? process.env.HOST ?? process.env.MOODLE_REMOTO_HOST ?? "127.0.0.1";
  clave = clave ?? process.env.MOODLE_REMOTO_CLAVE;
  const log = (...a) => !silencioso && console.error(...a);

  let temporal = false;
  if (!claveValida(clave)) {
    if (clave) throw new Error("MOODLE_REMOTO_CLAVE braucht mindestens 32 Zeichen (Buchstaben, Ziffern, - oder _). Erzeuge einen Schlüssel mit: npm run remoto -- --nueva-clave");
    clave = generarClave();
    temporal = true;
  }

  // Schutz vor DNS-Rebinding: ausdrückliche Hosts oder sonst der aus der erkannten öffentlichen URL (Render, Railway, Fly).
  const publica = urlPublica();
  const hostsPermitidos = (process.env.MOODLE_REMOTO_HOSTS || (publica && !process.env.MOODLE_REMOTO_URL_PUBLICA ? new URL(publica).hostname : ""))
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  const permitido = crearLimitador(Number(process.env.MOODLE_REMOTO_LIMITE ?? 120));
  const sesiones = new Map(); // id → { transporte, ultimo }
  const ruta = `/mcp/${clave}`;

  const limpieza = setInterval(() => {
    const t = Date.now();
    for (const [id, s] of sesiones) if (t - s.ultimo > INACTIVIDAD_MS) s.transporte.close().catch(() => {});
  }, 60_000);
  limpieza.unref();

  const servidor = createServer(async (req, res) => {
    const ip = req.socket.remoteAddress ?? "?";
    try {
      const url = new URL(req.url ?? "/", "http://x");
      if (url.pathname === "/salud") return responder(res, 200, "ok");
      if (!permitido(ip)) return responder(res, 429, "Zu viele Anfragen");
      // Temporäre Links: Die zufällige Kennung im Link ist selbst der Zugangsnachweis.
      const enlace = url.pathname.match(/^\/d\/([A-Za-z0-9_-]{24})$/);
      if (enlace) return await servirDescarga(enlace[1], res, log);
      // Moodle verbinden: über einen temporären Link (/conectar/<id>) oder mit dem Serverschlüssel (/conectar/<clave>).
      const con = url.pathname.match(/^\/conectar\/([A-Za-z0-9_-]+)$/);
      if (con) {
        if (con[1].length === 24) {
          const e = enlaces.verConectar(con[1]);
          if (e) return await servirConectar(req, res, url.pathname, conexion, { ...e, id: con[1] }, ip, log);
          return enviarHtml(res, 404, pagina("Link nicht verfügbar", '<p class="mal">Dieser Link ist abgelaufen oder wurde schon benutzt. Bitte den Assistenten um einen neuen (conectar_moodle).</p>'));
        }
        if (mismaClave(con[1], clave)) return await servirConectar(req, res, url.pathname, conexion, null, ip, log);
        return responder(res, 404, "Nicht gefunden");
      }
      if (!mismaClave(url.pathname, ruta)) return responder(res, 404, "Nicht gefunden");
      if (hostsPermitidos.length && !hostsPermitidos.includes(String(req.headers.host ?? "").toLowerCase().replace(/:\d+$/, "")))
        return responder(res, 403, "Host nicht erlaubt");

      const idSesion = req.headers["mcp-session-id"];
      const cuerpo = req.method === "POST" ? await leerCuerpo(req) : undefined;
      let sesion = idSesion ? sesiones.get(String(idSesion)) : undefined;

      if (!sesion && idSesion && req.method === "POST" && !isInitializeRequest(cuerpo)) {
        // Unbekannte Sitzung (der Server wurde neu gestartet: Deployment oder ein kostenloses Render, das eingeschlafen war).
        // Alles Wichtige liegt außerhalb der Sitzung, deshalb wird die Anfrage ohne Sitzung bedient statt mit 404: So
        // scheitern Widgets nicht, die der Client mit der alten Sitzung lädt („Verbindung nicht möglich“).
        const suelto = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        const srv = crearServidor();
        res.on("close", () => { suelto.close().catch(() => {}); srv.close().catch(() => {}); });
        await srv.connect(suelto);
        return await suelto.handleRequest(req, res, cuerpo);
      }
      if (!sesion) {
        if (req.method !== "POST" || !isInitializeRequest(cuerpo)) {
          return responder(res, idSesion ? 404 : 400, JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: idSesion ? "Sitzung nicht gefunden oder abgelaufen" : "Die Initialisierung fehlt" }, id: null }), "application/json");
        }
        const transporte = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (id) => sesiones.set(id, { transporte, ultimo: Date.now() }),
        });
        transporte.onclose = () => transporte.sessionId && sesiones.delete(transporte.sessionId);
        await crearServidor().connect(transporte);
        return await transporte.handleRequest(req, res, cuerpo);
      }
      sesion.ultimo = Date.now();
      await sesion.transporte.handleRequest(req, res, cuerpo);
    } catch (e) {
      log(`[remoto] Fehler ${e.status ?? 500}: ${e.message}`);
      responder(res, e.status ?? 500, e.status ? e.message : "Interner Fehler");
    }
  });

  await new Promise((ok, mal) => {
    servidor.once("error", mal);
    servidor.listen(puerto, host, ok);
  });
  const real = servidor.address();
  log(
    [
      "",
      `moodle-student-bridge · Remote-Modus lauscht auf http://${host}:${real.port}`,
      `Modus: ${escritura ? "Lesen + SCHREIBEN (mit Bestätigung)" : "nur Lesen"}`,
      "",
      publica ? "URL des Connectors:" : "URL des Connectors (setze deine https-Domain davor, z. B. die des Tunnels):",
      // Der Schlüssel wird nur ausgegeben, wenn er temporär ist: In Docker oder der Cloud werden Protokolle oft gespeichert.
      `  ${publica || "https://<tu-dominio>"}${temporal ? ruta : "/mcp/<deine MOODLE_REMOTO_CLAVE>"}`,
      publica ? `Download-Links: ${publica}/d/…` : "Für Datei-Links richte MOODLE_REMOTO_URL_PUBLICA ein.",
      "",
      temporal
        ? "⚠ Dieser Schlüssel ist TEMPORÄR: Er ändert sich bei jedem Start. Lege einen festen in MOODLE_REMOTO_CLAVE ab (npm run remoto -- --nueva-clave)."
        : "Die URL enthält deinen geheimen Schlüssel: Behandle sie wie ein Passwort.",
      "",
    ].join("\n"),
  );
  return { servidor, puerto: real.port, ruta, cerrar: () => new Promise((ok) => { clearInterval(limpieza); for (const s of sesiones.values()) s.transporte.close().catch(() => {}); servidor.close(() => ok()); }) };
}
