import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Moodle, MoodleError } from "../src/moodle.js";
import { leerArchivosLocales } from "../src/escritura.js";
import {
  FUNCIONES_ESCRITURA,
  FUNCIONES_LECTURA,
  limpiarSecretos,
  motivoArchivoBloqueado,
  motivoFuncionNoPermitida,
} from "../src/seguridad.js";

const H = homedir();
const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// ---------------- funciones permitidas

test("Funktionsliste: Lesen immer, Schreiben nur mit aktivem Modus, der Rest nie", () => {
  assert.equal(motivoFuncionNoPermitida("mod_assign_get_assignments"), null);
  assert.match(motivoFuncionNoPermitida("mod_assign_save_submission"), /Schreibmodus ist ausgeschaltet/);
  assert.equal(motivoFuncionNoPermitida("mod_assign_save_submission", { escritura: true }), null);
  for (const f of ["core_user_update_users", "mod_assign_view_assign", "core_course_view_course", "x"])
    assert.match(motivoFuncionNoPermitida(f, { escritura: true }), /steht nicht auf der Liste/);
});

test("keine Lesefunktion ändert Daten oder markiert Aktivitäten als angesehen", () => {
  for (const f of FUNCIONES_LECTURA) {
    if (/_can_/.test(f)) continue; // solo consultan permisos
    assert.doesNotMatch(f, /_(view|save|submit|update|delete|add|send|remove|start|process|mark|set|create)_/, f);
    assert.ok(!FUNCIONES_ESCRITURA.has(f));
  }
});

test("Moodle.llamar blockiert das Schreiben, BEVOR etwas ins Netz geht", async () => {
  let llamadas = 0;
  globalThis.fetch = async () => {
    llamadas++;
    return Response.json({});
  };
  const m = new Moodle({ url: "https://m.test", token: "t" });
  await assert.rejects(m.llamar("mod_assign_remove_submission", { userid: 1, assignid: 2 }), (e) => e instanceof MoodleError && e.codigo === "no_permitida");
  await assert.rejects(m.llamar("core_user_update_users"), /steht nicht auf der Liste/);
  await assert.rejects(m.subirBorrador([{ nombre: "a.zip", datos: Buffer.from("x") }]), /Schreibmodus/);
  assert.equal(llamadas, 0);
});

// ---------------- archivos que nunca se suben

test("sensible Dateien gesperrt", () => {
  const bloqueados = [
    join(H, ".ssh", "id_rsa"),
    join(H, "Documents", "id_ed25519"),
    join(H, "Documents", ".env"),
    join(H, "proyecto", ".env.local"),
    join(H, "Documents", "certificado.pem"),
    join(H, "Documents", "server.key"),
    join(H, "Documents", "claves.kdbx"),
    join(H, ".config", "algo", "config.json"),
    join(H, "repo", ".git", "config"),
    join(H, ".aws", "credentials"),
    join(H, "Documents", ".npmrc"),
    join(H, ".claude.json"),
    join(H, ".moodle-student-bridge", "historial.jsonl"),
    join(H, "AppData", "Roaming", "Mozilla", "perfil.zip"),
    join(H, "AppData", "Local", "Google", "Chrome", "User Data", "Default", "Login Data"),
    join(RAIZ, "src", "index.js"),
    join(RAIZ, "README.md"),
  ];
  for (const r of bloqueados) assert.ok(motivoArchivoBloqueado(r), `debería bloquear ${r}`);
});

test("normale Dateien erlaubt", () => {
  const permitidos = [
    join(H, "Documents", "GuiaAPE6.zip"),
    join(H, "Desktop", "informe final.pdf"),
    join(H, "OneDrive", "Escritorio", "tarea", "ejercicios.java"),
    join(H, "AppData", "Local", "Temp", "exportado", "trabajo.docx"),
    join(tmpdir(), "x", "presentacion.pptx"),
  ];
  for (const r of permitidos) assert.equal(motivoArchivoBloqueado(r), null, `debería permitir ${r}`);
});

test("leerArchivosLocales lehnt Geheimnisse ab und nimmt normale Dateien an", async () => {
  const d = await mkdtemp(join(tmpdir(), "msb-seg-"));
  await writeFile(join(d, "tarea.zip"), "zip");
  await writeFile(join(d, ".env"), "MOODLE_TOKEN=x");
  await mkdir(join(d, ".ssh"));
  await writeFile(join(d, ".ssh", "notas.txt"), "x");
  assert.equal((await leerArchivosLocales([join(d, "tarea.zip")]))[0].nombre, "tarea.zip");
  await assert.rejects(leerArchivosLocales([join(d, ".env")]), /aus Sicherheitsgründen/);
  await assert.rejects(leerArchivosLocales([join(d, ".ssh", "notas.txt")]), /versteckten Ordner/);
  await assert.rejects(leerArchivosLocales([join(d, "tarea.zip"), join(d, ".env")]), /aus Sicherheitsgründen/);
});

test("leerArchivosLocales lässt sich nicht von einem symbolischen Link auf ein Geheimnis täuschen", async (t) => {
  const d = await mkdtemp(join(tmpdir(), "msb-link-"));
  await mkdir(join(d, ".ssh"));
  await writeFile(join(d, ".ssh", "id_rsa"), "CLAVE PRIVADA");
  try {
    await symlink(join(d, ".ssh", "id_rsa"), join(d, "tarea.zip"));
  } catch {
    t.skip("el sistema no permite crear enlaces simbólicos sin privilegios");
    return;
  }
  await assert.rejects(leerArchivosLocales([join(d, "tarea.zip")]), /aus Sicherheitsgründen/);
});

// ---------------- limpieza del token

test("limpiarSecretos verbirgt das Token in jeder Form", () => {
  const tok = "0123456789abcdef0123456789abcdef";
  const t = limpiarSecretos(
    `token ${tok} · https://m.test/webservice/pluginfile.php/1/a.pdf?forcedownload=1&token=${tok} · wstoken=abc123xyz · moodlemobile://token=OTQ2NGYzNzE4MGEx==`,
    [tok],
  );
  assert.ok(!t.includes(tok));
  assert.ok(!t.includes("abc123xyz"));
  assert.ok(!t.includes("OTQ2NGYz"));
  assert.match(t, /token=\[verborgen\]/);
  assert.equal(limpiarSecretos("sin secretos", [tok]), "sin secretos");
  assert.equal(limpiarSecretos("corto abc", ["abc"]), "corto abc", "no reemplaza secretos demasiado cortos");
});

test("Fehler von Moodle verraten das Token nicht", async () => {
  const tok = "fedcba9876543210fedcba9876543210";
  globalThis.fetch = async () => Response.json({ exception: "x", errorcode: "e", message: `fallo con wstoken=${tok}` });
  const m = new Moodle({ url: "https://m.test", token: tok });
  await assert.rejects(m.llamar("core_webservice_get_site_info"), (e) => !e.message.includes(tok));
});
