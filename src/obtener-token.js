#!/usr/bin/env node
// Assistent, um das Token der mobilen Moodle-App zu holen und in der .env zu speichern.
// Nutzung: npm run token            (fragt alles ab)
//      npm run token -- https://moodle.meine-uni.de
//      npm run token -- --perfil instituto https://moodle.institut.de   (zweites Moodle)

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { configPublica, decodificarLaunch, enlaceLaunch, nuevoPasaporte, tokenConContrasena } from "./credenciales.js";

const preguntar = (texto, oculto = false) =>
  new Promise((ok) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (oculto) {
      rl._writeToOutput = (s) => rl.output.write(s.startsWith(texto) ? texto : s.includes("\n") ? "\n" : "*");
    }
    rl.question(texto, (r) => {
      rl.close();
      ok(r.trim());
    });
  });

/** Speichert die Seite in der .env. Ohne Profil wird die Hauptseite ersetzt; mit Profil kommt MOODLE_*_<PROFIL> hinzu oder wird aktualisiert. */
function guardarEnv(url, token, perfil) {
  const ruta = ".env";
  const sufijo = perfil ? `_${perfil.toUpperCase().replace(/[^A-Z0-9]/g, "")}` : "";
  const claves = perfil ? ["URL", "TOKEN", "NOMBRE"].map((k) => `MOODLE_${k}${sufijo}`) : ["MOODLE_URL", "MOODLE_TOKEN"];
  let lineas = existsSync(ruta) ? readFileSync(ruta, "utf8").split(/\r?\n/) : [];
  lineas = lineas.filter((l) => l && !claves.includes(l.split("=")[0].trim()));
  const nuevas = [`MOODLE_URL${sufijo}=${url}`, `MOODLE_TOKEN${sufijo}=${token}`, ...(perfil ? [`MOODLE_NOMBRE${sufijo}=${perfil}`] : [])];
  if (perfil) lineas.push(...nuevas);
  else lineas.unshift(...nuevas);
  writeFileSync(ruta, lineas.join("\n") + "\n");
}

const argv = process.argv.slice(2);
const iPerfil = argv.indexOf("--perfil");
const perfil = iPerfil >= 0 ? argv.splice(iPerfil, 2)[1] : undefined;
if (iPerfil >= 0 && !perfil) {
  console.error("Nach --perfil fehlt der Name (z. B. --perfil instituto)");
  process.exit(1);
}

async function comprobar(url, token) {
  const res = await fetch(`${url}/webservice/rest/server.php`, {
    method: "POST",
    body: new URLSearchParams({ wstoken: token, wsfunction: "core_webservice_get_site_info", moodlewsrestformat: "json" }),
  });
  const d = await res.json();
  if (d.exception) throw new Error(`${d.message} (${d.errorcode})`);
  return d;
}

let url = argv[0] || (await preguntar(`URL deines Moodle${perfil ? ` (${perfil})` : ""} (z. B. https://moodle.meine-uni.de): `));
url = url.replace(/\/+$/, "");
if (!/^https?:\/\//.test(url)) url = `https://${url}`;

// Erkennt selbst, wie man sich bei diesem Moodle anmeldet (Microsoft/Google, Formular oder beides).
let conf = { sso: [], formulario: true, siteurl: url };
try {
  conf = await configPublica(url);
} catch {}
let modo;
if (conf.sso.length && !conf.formulario) {
  console.log(`\nDein Moodle nutzt die Anmeldung mit ${conf.sso.join(" / ")}.`);
  modo = "2";
} else if (!conf.sso.length) {
  modo = "1";
} else {
  console.log(`
Wie meldest du dich bei Moodle an?
  1) Mit Anmeldename und Passwort von Moodle
  2) Mit ${conf.sso.join(" / ")}`);
  modo = await preguntar("Wähle 1 oder 2: ");
}

let token;
if (modo === "1") {
  const username = await preguntar("Anmeldename: ");
  const password = await preguntar("Passwort: ", true);
  try {
    token = await tokenConContrasena(url, username, password);
  } catch (e) {
    console.error(`\nDas Token ließ sich nicht holen: ${e.message}`);
    process.exit(1);
  }
} else {
  const passport = nuevoPasaporte();
  console.log(`
1. Öffne am Computer deinen Browser (Chrome oder Edge) und drücke F12 → Tab „Konsole“ (Console).
2. Öffne in genau diesem Browser-Tab den folgenden Link und melde dich an:

   ${enlaceLaunch(conf.siteurl, passport)}

3. Am Ende zeigt die Konsole "Failed to launch 'moodlemobile://token=…'".
   Kopiere diesen Link (alles zwischen den Anführungszeichen). Er steht auch unter Netzwerk (Network) → launch.php → Location.
`);
  try {
    token = decodificarLaunch(await preguntar("Füge hier den Link moodlemobile://token=… ein: "), { siteurl: conf.siteurl, passport });
  } catch (e) {
    console.error(`\n${e.message}`);
    process.exit(1);
  }
}

try {
  const sitio = await comprobar(url, token);
  guardarEnv(url, token, perfil);
  console.log(`\n✔ Token gültig für ${sitio.fullname} auf „${sitio.sitename}“. Gespeichert in .env${perfil ? ` als „${perfil}“` : ""}`);
} catch (e) {
  console.error(`\nDas Token hat nicht funktioniert: ${e.message}`);
  process.exit(1);
}
