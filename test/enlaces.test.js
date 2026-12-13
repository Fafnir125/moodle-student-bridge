import { test } from "node:test";
import assert from "node:assert/strict";
import { Enlaces, disposicion } from "../src/enlaces.js";

test("Download-Links: nicht erratbare ID, nur einmal nutzbar und mit Ablauf", () => {
  process.env.MOODLE_REMOTO_URL_PUBLICA = "https://mi.servidor/";
  let t = 0;
  const e = new Enlaces(() => t);
  const a = e.descarga(async () => ({}), { nombre: "a.pdf" });
  const b = e.descarga(async () => ({}), { nombre: "b.pdf" });
  assert.match(a.url, /^https:\/\/mi\.servidor\/d\/[A-Za-z0-9_-]{24}$/);
  assert.notEqual(a.id, b.id);
  assert.ok(e.tomarDescarga(a.id));
  assert.equal(e.tomarDescarga(a.id), null, "segundo uso");
  t = 16 * 60_000;
  assert.equal(e.tomarDescarga(b.id), null, "caducado");
});

test("ohne öffentliche URL werden keine Links erzeugt", () => {
  delete process.env.MOODLE_REMOTO_URL_PUBLICA;
  assert.throws(() => new Enlaces().descarga(async () => ({})), /MOODLE_REMOTO_URL_PUBLICA/);
});

test("sicheres Content-Disposition mit Akzenten und Anführungszeichen", () => {
  assert.equal(disposicion('Física "final".pdf'), `attachment; filename="F_sica _final_.pdf"; filename*=UTF-8''F%C3%ADsica%20%22final%22.pdf`);
});

test("urlPublica: zuerst die ausdrückliche Variable, dann Render, Railway und Fly", async () => {
  const { urlPublica } = await import("../src/enlaces.js");
  assert.equal(urlPublica({ MOODLE_REMOTO_URL_PUBLICA: "https://propio.dev/", RENDER_EXTERNAL_URL: "https://x.onrender.com" }), "https://propio.dev");
  assert.equal(urlPublica({ RENDER_EXTERNAL_URL: "https://msb.onrender.com" }), "https://msb.onrender.com");
  assert.equal(urlPublica({ RAILWAY_PUBLIC_DOMAIN: "msb.up.railway.app" }), "https://msb.up.railway.app");
  assert.equal(urlPublica({ FLY_APP_NAME: "msb" }), "https://msb.fly.dev");
  assert.equal(urlPublica({}), "");
});
