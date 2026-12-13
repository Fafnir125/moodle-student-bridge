// Moodle-Token holen und erneuern (genutzt von der Seite „Moodle verbinden“ im Remote-Modus und vom
// Assistenten `npm run token`). Ein Passwort wird NIE gespeichert: Es dient nur dazu, das Token anzufordern.
//
// Dauerhaftes Speichern des erneuerten Tokens (damit es Neustarts übersteht):
//  - Render:  RENDER_API_KEY (+ RENDER_SERVICE_ID, setzt Render selbst) → aktualisiert die Umgebungsvariable
//             des Dienstes und startet ein neues Deployment.
//  - Datei:   MOODLE_DATOS=/dauerhafter/pfad → speichert token.json (Rechte 600).
//  - Ohne beides gilt das neue Token im Arbeitsspeicher, bis der Server neu startet.

import { createHash, randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MoodleError } from "./moodle.js";

const md5 = (s) => createHash("md5").update(s).digest("hex");

export const nuevoPasaporte = () => randomBytes(9).toString("hex");

/** Offizieller Moodle-Link zum Anmelden (SSO), um das Token der mobilen App zu erhalten. */
export function enlaceLaunch(url, passport) {
  return `${url.replace(/\/+$/, "")}/admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=${passport}&urlscheme=moodlemobile`;
}

/**
 * „moodlemobile://token=BASE64“ (oder nur das BASE64 oder das 32-stellige Token) → Token.
 * Mit siteurl und passport wird Moodles Signatur md5(siteurl + passport) geprüft, um sicherzustellen,
 * dass der Link von GENAU DIESER Anmeldung stammt.
 */
export function decodificarLaunch(entrada, { siteurl, passport } = {}) {
  const t = String(entrada ?? "").trim();
  if (/^[0-9a-f]{32}$/i.test(t)) return t.toLowerCase();
  const b64 = t.replace(/^.*token=/, "").replace(/[^A-Za-z0-9+/=_-]/g, "");
  let partes;
  try {
    partes = Buffer.from(b64, "base64").toString("utf8").split(":::");
  } catch {
    partes = [];
  }
  if (partes.length < 2 || !/^[0-9a-f]{32}$/i.test(partes[1])) throw new MoodleError("Das sieht nicht nach einem gültigen Link moodlemobile://token=… aus.", "launch");
  if (siteurl && passport) {
    const esperado = [md5(`${siteurl}${passport}`), md5(`${siteurl.replace(/\/+$/, "")}${passport}`)];
    if (!esperado.includes(partes[0].toLowerCase())) throw new MoodleError("Der Link gehört nicht zu dieser Anmeldung. Nutze den Knopf auf dieser Seite und versuche es noch einmal.", "launch");
  }
  return partes[1].toLowerCase();
}

/** Öffentliche Moodle-Konfiguration (ohne Anmeldung): wie man sich anmeldet, Anbieter usw. */
export async function configPublica(url) {
  const base = url.replace(/\/+$/, "");
  const res = await fetch(`${base}/lib/ajax/service-nologin.php?args=${encodeURIComponent(JSON.stringify([{ index: 0, methodname: "tool_mobile_get_public_config", args: {} }]))}`, { method: "POST" });
  const r = await res.json().catch(() => null);
  const c = Array.isArray(r) ? r[0]?.data : null;
  if (!c) throw new MoodleError("Die öffentliche Moodle-Konfiguration ließ sich nicht lesen.", "config");
  return {
    sso: (c.identityproviders ?? []).map((p) => p.name),
    formulario: c.showloginform !== 0 && c.showloginform !== false,
    siteurl: c.httpswwwroot || c.wwwroot || base,
    sitename: c.sitename,
  };
}

/** Anmeldename und Passwort → Token (nur auf Seiten ohne verpflichtendes SSO). */
export async function tokenConContrasena(url, usuario, contrasena) {
  const res = await fetch(`${url.replace(/\/+$/, "")}/login/token.php`, {
    method: "POST",
    body: new URLSearchParams({ username: usuario, password: contrasena, service: "moodle_mobile_app" }),
  });
  const d = await res.json().catch(() => ({}));
  if (!d.token) throw new MoodleError(d.error ? `Moodle hat die Anmeldung abgelehnt: ${d.error}` : "Moodle hat kein Token zurückgegeben.", d.errorcode ?? "login");
  return d.token;
}

/** Prüft ein Token und liefert Nutzer/in und Seite. */
export async function comprobarToken(url, token) {
  const res = await fetch(`${url.replace(/\/+$/, "")}/webservice/rest/server.php`, {
    method: "POST",
    body: new URLSearchParams({ wstoken: token, wsfunction: "core_webservice_get_site_info", moodlewsrestformat: "json" }),
  });
  const d = await res.json().catch(() => ({}));
  if (!d.userid) throw new MoodleError(`Das Token funktioniert nicht: ${d.message ?? "ungültige Antwort"}`, d.errorcode ?? "token");
  return { userid: d.userid, fullname: d.fullname, sitename: d.sitename };
}

// ------------------------------------------------------------------ Dauerhaftes Speichern

/** Name der Token-Variable einer Seite („principal“ → MOODLE_TOKEN; „inst“ → MOODLE_TOKEN_INST). */
export function claveToken(sufijo) {
  return sufijo ? `MOODLE_TOKEN_${sufijo}` : "MOODLE_TOKEN";
}

export function crearPersistencia(env = process.env) {
  if (env.RENDER_API_KEY && env.RENDER_SERVICE_ID) {
    const api = (ruta, init) =>
      fetch(`https://api.render.com/v1/services/${env.RENDER_SERVICE_ID}${ruta}`, {
        ...init,
        headers: { Authorization: `Bearer ${env.RENDER_API_KEY}`, Accept: "application/json", "Content-Type": "application/json" },
      });
    return {
      tipo: "render",
      async guardar(variable, valor) {
        const r = await api(`/env-vars/${variable}`, { method: "PUT", body: JSON.stringify({ value: valor }) });
        if (!r.ok) throw new MoodleError(`Render hat die Variable nicht gespeichert (HTTP ${r.status}). Prüfe RENDER_API_KEY.`, "persistencia");
        const d = await api("/deploys", { method: "POST", body: JSON.stringify({ clearCache: "do_not_clear" }) });
        return d.ok
          ? "In Render gespeichert; es wird gerade neu bereitgestellt (1–3 min). Das neue Token funktioniert bis dahin schon."
          : "In Render gespeichert, aber das neue Deployment ließ sich nicht starten: Starte es im Dashboard, damit es dauerhaft gilt.";
      },
      async cargar() {
        return {};
      },
    };
  }
  if (env.MOODLE_DATOS) {
    const ruta = join(env.MOODLE_DATOS, "token.json");
    return {
      tipo: "archivo",
      async guardar(variable, valor) {
        await mkdir(env.MOODLE_DATOS, { recursive: true });
        let actual = {};
        try {
          actual = JSON.parse(await readFile(ruta, "utf8"));
        } catch {}
        actual[variable] = valor;
        actual.actualizado = new Date().toISOString();
        await writeFile(ruta, JSON.stringify(actual, null, 2));
        await chmod(ruta, 0o600).catch(() => {});
        return `Gespeichert in ${ruta}.`;
      },
      async cargar() {
        try {
          const d = JSON.parse(await readFile(ruta, "utf8"));
          delete d.actualizado;
          return d;
        } catch {
          return {};
        }
      },
    };
  }
  return {
    tipo: "memoria",
    async guardar() {
      return "⚠ Nur im Arbeitsspeicher: Geht bei einem Neustart des Servers verloren. Richte RENDER_API_KEY (Render) oder MOODLE_DATOS ein, um es zu speichern.";
    },
    async cargar() {
      return {};
    },
  };
}
