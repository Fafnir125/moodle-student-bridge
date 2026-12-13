// Widgets (MCP Apps): interaktive Ansichten, die manche Clients (Claude, ChatGPT, VS Code …) im Chat
// zeigen. Jedes Werkzeug mit Widget liefert weiterhin seinen üblichen Text, Clients ohne MCP Apps
// verlieren also nichts; die Daten fürs Widget kommen getrennt vom Text (siehe salida.js).
//
//  - Keine Netzanfragen aus dem Widget (leere CSP): Alles kommt mit dem Ergebnis des Werkzeugs.
//  - Links öffnen sich über `openLink` des Clients (Anmeldung in Moodle mit der eigenen Sitzung).
//  - Kein Widget greift in Tests ein: Es werden nur Termine gezeigt, wie im Text.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { RESOURCE_MIME_TYPE, RESOURCE_URI_META_KEY, registerAppResource } from "@modelcontextprotocol/ext-apps/server";
import { htmlATexto } from "./moodle.js";
import { CLAVE_DATOS } from "./salida.js";

export const UI = Object.fromEntries(
  ["vencimientos", "notas", "cursos", "calendario", "participantes", "calificaciones", "tarea", "asistencia", "inicio", "atrasados", "curso", "mensajes", "conversacion", "anuncios", "discusion", "notificaciones", "grupos", "previa", "archivos", "resultado"].map((c) => [c, `ui://moodle-student-bridge/${c}.html`]),
);

/** `_meta` eines Werkzeugs mit Widget (neuer Schlüssel und der alte für Clients, die ihn noch nutzen). */
export function metaUi(clave) {
  const uri = UI[clave];
  if (!uri) throw new Error(`Unbekanntes Widget: ${clave}`);
  return { ui: { resourceUri: uri }, [RESOURCE_URI_META_KEY]: uri };
}

/** Wendet `fn` auf jeden Text eines Objekts an (um das Token zu entfernen oder auch die Widget-Daten zu anonymisieren). */
export function sanear(valor, fn) {
  if (typeof valor === "string") return fn(valor);
  if (Array.isArray(valor)) return valor.map((v) => sanear(v, fn));
  if (valor && typeof valor === "object") return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, sanear(v, fn)]));
  return valor;
}

// ------------------------------------------------------------------ Daten

const MAX_RETRO = 4000;
const limpio = (html) => (html ? htmlATexto(html).trim().slice(0, MAX_RETRO) || null : null);
const valor = (t) => {
  const v = htmlATexto(t ?? "").trim();
  return v && v !== "-" ? v : null;
};

/** Link zu einer Moodle-Datei, der sich mit der Browsersitzung öffnet (ohne Token). */
export const enlaceNavegador = (fileurl) => (fileurl ? fileurl.replace("/webservice/pluginfile.php", "/pluginfile.php").replace(/[?&]token=[^&]*/g, "") : null);

/**
 * Baum der Bewertungsübersicht (gradereport_user_get_grade_items) wie im Moodle-Bericht: Kategorien mit
 * ihren Aktivitäten und ihrer Summe. Kategorien haben `iteminstance` = ID der Kategorie und
 * `parentcategoryid`; Aktivitäten `categoryid`. Moodles Reihenfolge ist schon die des Berichts.
 */
export function arbolNotas(items, urlMoodle) {
  const cats = new Map();
  const raiz = { tipo: "categoria", nombre: null, hijos: [], total: null };
  let idRaiz = null;
  for (const i of items) {
    if (i.itemtype === "category") cats.set(i.iteminstance, { tipo: "categoria", nombre: i.itemname || "Kategorie", padre: i.parentcategoryid ?? null, hijos: [], total: null, puesto: false });
    if (i.itemtype === "course") idRaiz = i.iteminstance;
  }
  const nodo = (id) => (id == null || id === idRaiz || !cats.has(id) ? raiz : cats.get(id));
  const colocar = (id) => {
    const n = nodo(id);
    if (n === raiz || n.puesto) return n;
    n.puesto = true;
    colocar(n.padre).hijos.push(n);
    return n;
  };
  const cifras = (i) => ({
    ponderacion: valor(i.weightformatted),
    nota: valor(i.gradeformatted),
    rango: valor(i.rangeformatted),
    porcentaje: valor(i.percentageformatted),
  });
  let total = null;
  for (const i of items) {
    if (i.itemtype === "course") total = cifras(i);
    else if (i.itemtype === "category") colocar(i.iteminstance).total = cifras(i);
    else
      colocar(i.categoryid).hijos.push({
        tipo: "item",
        nombre: i.itemname || "(ohne Namen)",
        modulo: i.itemmodule ?? null,
        ...cifras(i),
        retro: limpio(i.feedback),
        url: i.cmid && i.itemmodule ? `${urlMoodle}/mod/${i.itemmodule}/view.php?id=${i.cmid}` : null,
      });
  }
  const sinInternos = (n) => (n.tipo === "categoria" ? { tipo: n.tipo, nombre: n.nombre, total: n.total, hijos: n.hijos.map(sinInternos) } : n);
  return { total, arbol: raiz.hijos.map(sinInternos) };
}

/**
 * Vorschau einer preparar_*-Aktion: wandelt die Textzusammenfassung in Blöcke fürs Widget um.
 * Ohne den Bestätigungscode: Bestätigt wird weiterhin im Chat.
 */
export function vistaPrevia(texto) {
  const lineas = String(texto).split("\n");
  const d = { titulo: null, filas: [], bloques: [], notas: [], listo: /Bestätigungscode:/.test(texto) };
  let bloque = null;
  let campo = null;
  for (const l of lineas) {
    if (/^Bestätigungscode:|^Es wurde noch NICHTS|^Es wurde kein Bestätigungscode/.test(l)) { bloque = null; campo = null; continue; }
    if (!d.titulo && /^# /.test(l)) { d.titulo = l.slice(2).trim(); continue; }
    if (!d.titulo && /^⛔/.test(l)) { d.titulo = "Nicht möglich"; d.bloques.push({ tipo: "bloqueo", titulo: null, items: [l.replace(/^⛔\s*/, "")] }); continue; }
    const cab = l.match(/^\s*(⚠|⛔)?\s*([^:]{2,40}):\s*$/);
    if (cab && (cab[1] || /So wird es danach aussehen/.test(cab[2]))) {
      bloque = { tipo: cab[1] === "⛔" ? "bloqueo" : cab[1] === "⚠" ? "aviso" : "lista", titulo: cab[2].trim(), items: [] };
      d.bloques.push(bloque);
      campo = null;
      continue;
    }
    if (bloque && /^- /.test(l)) { bloque.items.push(l.slice(2).replace(/^(⚠|⛔)\s*/, "")); continue; }
    const kv = l.match(/^([A-ZÄÖÜ][^:]{1,30}):\s?(.*)$/);
    if (kv && !/^https?$/i.test(kv[1])) {
      bloque = null;
      campo = [kv[1], kv[2]];
      d.filas.push(campo);
      continue;
    }
    if (!l.trim()) { if (campo && campo[1]) campo[1] += "\n"; continue; }
    const nota = l.replace(/^\s*⚠\s*/, "");
    if (campo && !/^\s*⚠/.test(l)) campo[1] += (campo[1] ? "\n" : "") + l;
    else if (/^\s*⚠/.test(l)) d.notas.push(nota);
    else d.notas.push(l);
  }
  for (const f of d.filas) f[1] = f[1].trim();
  return d;
}

// ------------------------------------------------------------------ HTML

let biblioteca;
/**
 * Die Bibliothek auf Widget-Seite (Klasse App aus @modelcontextprotocol/ext-apps samt Abhängigkeiten)
 * wird ins HTML eingebettet: So braucht es keinen Build-Schritt und keine externen Domains in der CSP.
 */
function bibliotecaApp() {
  if (biblioteca) return biblioteca;
  const require = createRequire(import.meta.url);
  const ruta = require.resolve("@modelcontextprotocol/ext-apps/app-with-deps");
  const codigo = readFileSync(ruta, "utf8");
  const m = codigo.match(/export\s*\{([^}]*)\};?\s*$/);
  if (!m) throw new Error("Die Exporte von ext-apps/app-with-deps ließen sich nicht lesen");
  const exportados = Object.fromEntries(
    m[1].split(",").map((par) => {
      const [local, nombre] = par.trim().split(/\s+as\s+/);
      return [nombre ?? local, local];
    }),
  );
  const quiero = ["App", "applyDocumentTheme", "applyHostStyleVariables", "applyHostFonts"];
  const faltan = quiero.filter((n) => !exportados[n]);
  if (faltan.length) throw new Error(`ext-apps exportiert nicht: ${faltan.join(", ")}`);
  biblioteca = `${codigo.slice(0, m.index)}\nconst MCPAPPS = { ${quiero.map((n) => `${n}: ${exportados[n]}`).join(", ")} };\n`;
  return biblioteca;
}

// Aussehen angelehnt an Moodle (Design Boost: Marineblau, helle Tabellen, Statuszeilen in Grün),
// aber besser lesbar: weniger Spalten, vollständige Texte und Farben nach Dringlichkeit oder Note.
const ESTILOS = `
:root {
  color-scheme: light;
  --fondo: #ffffff; --panel: #f5f6f8; --texto: #1d2125; --suave: #5f6872; --borde: #dee2e6;
  --primario: #1f3a8a; --primario-texto: #ffffff; --enlace: #1d4ed8;
  --exito: #d1e7dd; --exito-fuerte: #0f5132; --peligro: #f8d7da; --peligro-fuerte: #b02a37;
  --aviso: #fff3cd; --aviso-fuerte: #8a5a00; --info: #dbe7ff;
  --entregas: #e8590c; --examenes: #7048e8; --clases: #0c8599; --otros: #1c7ed6;
  --radio: 8px;
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --fondo: #1f2023; --panel: #2a2c30; --texto: #e8e9eb; --suave: #a4a9b0; --borde: #3d4046;
  --primario: #8fb0ff; --primario-texto: #10172a; --enlace: #9db8ff;
  --exito: #1e3a2b; --exito-fuerte: #8fd6a8; --peligro: #45242a; --peligro-fuerte: #ff9aa5;
  --aviso: #3f3417; --aviso-fuerte: #f2c66d; --info: #23304d;
}
* { box-sizing: border-box; }
body { margin: 0; padding: 8px; background: var(--fondo); color: var(--texto);
  font: 13.5px/1.4 var(--font-sans, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif); }
h1 { font-size: 15.5px; margin: 0; font-weight: 700; }
h2 { font-size: 13.5px; margin: 12px 0 4px; font-weight: 600; }
.cabecera { display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-bottom: 6px; }
.sub { color: var(--suave); font-size: 12px; }
.panel { background: var(--panel); border-radius: var(--radio); padding: 8px 10px; }
.vacio { padding: 14px; text-align: center; color: var(--suave); }
button, .boton { font: inherit; font-size: 12.5px; cursor: pointer; padding: 4px 10px; border-radius: 6px;
  border: 1px solid var(--borde); background: var(--fondo); color: var(--texto); white-space: nowrap; }
button.principal { background: var(--primario); color: var(--primario-texto); border-color: transparent; font-weight: 600; }
button.enlace { border: 0; background: none; padding: 0; color: var(--enlace); text-align: left; white-space: normal; font-size: inherit; }
button.enlace:hover { text-decoration: underline; }
button:focus-visible, input:focus-visible { outline: 2px solid var(--primario); outline-offset: 2px; }
.chips { display: flex; gap: 6px; flex-wrap: wrap; }
.chips button[aria-pressed="true"] { background: var(--primario); color: var(--primario-texto); border-color: transparent; }
input[type="search"] { font: inherit; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--borde); background: var(--fondo); color: var(--texto); min-width: 0; }
.etiqueta { font-size: 10.5px; text-transform: uppercase; letter-spacing: .05em; color: var(--suave); }
.pastilla { display: inline-block; font-size: 11px; line-height: 1.5; padding: 0 6px; border-radius: 999px; background: var(--panel); white-space: nowrap; }
.pastilla.peligro { background: var(--peligro); color: var(--peligro-fuerte); }
.pastilla.aviso { background: var(--aviso); color: var(--aviso-fuerte); }
.pastilla.exito { background: var(--exito); color: var(--exito-fuerte); }
table { width: 100%; border-collapse: collapse; }
th { text-align: left; font-size: 12px; font-weight: 700; padding: 5px 8px; border-bottom: 2px solid var(--borde); }
td { padding: 5px 8px; border-bottom: 1px solid var(--borde); vertical-align: middle; }
td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
details summary { cursor: pointer; color: var(--enlace); font-size: 13px; }
.texto { white-space: pre-wrap; overflow-wrap: anywhere; }
.avatar { width: 24px; height: 24px; border-radius: 50%; display: inline-grid; place-items: center; font-size: 10px; font-weight: 700;
  flex: none; color: #fff; }
.fila { display: flex; gap: 8px; align-items: center; }
.arriba > td { vertical-align: top; } .arriba.etiquetada > td.num { padding-top: 17px; } .arriba > td.num { padding-top: 6px; }
details.mas > summary { list-style: none; color: inherit; font-size: inherit; }
details.mas > summary::-webkit-details-marker { display: none; }
details.mas .vmas, details.mas .vmenos { color: var(--enlace); font-size: 12px; white-space: nowrap; }
details.mas[open] .previa, details.mas[open] .vmas, details.mas:not([open]) .vmenos { display: none; }
.rico { overflow-wrap: anywhere; }
.rico p { margin: 0 0 6px; } .rico p:last-child { margin-bottom: 0; }
.rico ul { margin: 0 0 6px; padding-left: 18px; }
.rico .tabla { overflow-x: auto; margin: 4px 0 6px; }
.rico table { width: auto; min-width: 50%; border: 1px solid var(--borde); font-size: 12.5px; }
.rico th, .rico td { border: 1px solid var(--borde); padding: 3px 8px; vertical-align: top; text-align: left; }
.rico th { background: var(--panel); font-weight: 600; }
@media (max-width: 560px) { .ancho { display: none; } body { padding: 8px; } }
`;

/** Gemeinsamer Code: verbindet sich mit dem Client, übernimmt dessen Design und öffnet Links. */
const COMUN = `
const { App, applyDocumentTheme, applyHostFonts } = MCPAPPS;
const raiz = document.getElementById("raiz");
const CLAVE_DATOS = ${JSON.stringify(CLAVE_DATOS)};
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const DIA = 86400;
const ahora = () => Math.floor(Date.now() / 1000);
const fechaLarga = (ts) => new Date(ts * 1000).toLocaleString("de", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const fechaDia = (ts) => new Date(ts * 1000).toLocaleDateString("de", { weekday: "long", day: "numeric", month: "long" });
const hora = (ts) => new Date(ts * 1000).toLocaleTimeString("de", { hour: "2-digit", minute: "2-digit" });
function duracion(seg, dativo) {
  const s = Math.abs(seg);
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + " min";
  if (s < DIA) return Math.round(s / 3600) + " h";
  let d = Math.floor(s / DIA), h = Math.round((s % DIA) / 3600);
  if (h === 24) { d++; h = 0; }
  return d + (d === 1 ? " Tag" : dativo ? " Tagen" : " Tage") + (d < 3 && h ? " " + h + " h" : "");
}
const cuando = (ts) => (ts < ahora() ? "überfällig seit " + duracion(ahora() - ts, true) : "noch " + duracion(ts - ahora()));
const hace = (ts) => (ts ? "vor " + duracion(ahora() - ts, true) : "nie");
const boton = (url, texto, principal) => url ? '<button class="' + (principal ? "principal" : "") + '" data-url="' + esc(url) + '">' + texto + "</button>" : "";
const enlace = (url, texto) => url ? '<button class="enlace" data-url="' + esc(url) + '">' + esc(texto) + "</button>" : esc(texto);
function tono(texto) { let h = 0; for (const c of String(texto)) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; }
function iniciales(nombre) { return (String(nombre).match(/\\p{L}+/gu) ?? ["?"]).slice(0, 2).map((p) => p[0]).join("").toUpperCase(); }
function avatar(nombre) {
  const colores = ["#1f6feb", "#0f9d8a", "#7048e8", "#d9480f", "#c2255c", "#2f9e44", "#5c7cfa", "#e67700"];
  return '<span class="avatar" style="background:' + colores[tono(nombre) % colores.length] + '" aria-hidden="true">' + esc(iniciales(nombre)) + "</span>";
}
// Moodle-Text (schon aus HTML umgewandelt) mit Format: Tabellen "a | b |", Listen "- " und Links.
function enlacesEn(t) {
  return esc(t).replace(/(https?:\\/\\/[^\\s<>()"']+)/g, (u) => '<button class="enlace" data-url="' + u + '">' + u + "</button>");
}
function rico(texto) {
  const lineas = String(texto ?? "").split("\\n");
  let html = "", parrafo = [], lista = [], filas = [];
  const cerrar = () => {
    if (parrafo.length) html += "<p>" + parrafo.map(enlacesEn).join("<br>") + "</p>";
    if (lista.length) html += "<ul>" + lista.map((l) => "<li>" + enlacesEn(l) + "</li>").join("") + "</ul>";
    if (filas.length) {
      const n = Math.max(...filas.map((f) => f.length));
      const celdas = (f, tag) => "<tr>" + Array.from({ length: n }, (_, i) => "<" + tag + ">" + enlacesEn(f[i] ?? "") + "</" + tag + ">").join("") + "</tr>";
      html += '<div class="tabla"><table>' + (filas.length > 1 ? "<thead>" + celdas(filas[0], "th") + "</thead>" : "") +
        "<tbody>" + filas.slice(filas.length > 1 ? 1 : 0).map((f) => celdas(f, "td")).join("") + "</tbody></table></div>";
    }
    parrafo = []; lista = []; filas = [];
  };
  for (const l of lineas) {
    if (/^\\|[\\s:|-]+\\|\\s*$/.test(l) && filas.length) {
      continue;
    } else if (/\\|\\s*$/.test(l) && /\\S/.test(l.replace(/\\|/g, ""))) {
      if (!filas.length) cerrar();
      filas.push(l.replace(/^\\s*\\|/, "").replace(/\\|\\s*$/, "").split("|").map((c) => c.trim()));
    } else if (/^\\s*\\|\\s*$/.test(l)) {
      continue;
    } else if (/^- /.test(l)) {
      if (!lista.length) cerrar();
      lista.push(l.slice(2));
    } else if (!l.trim()) {
      cerrar();
    } else {
      if (lista.length || filas.length) cerrar();
      parrafo.push(l);
    }
  }
  cerrar();
  return '<div class="rico">' + html + "</div>";
}
// Langer Text eingeklappt: zwei Zeilen Vorschau und „Mehr anzeigen“, um ihn hier ganz zu lesen (mit Tabellen).
function plano(texto) {
  return String(texto ?? "").split("\\n").filter((l) => !/^\\|[\\s:|-]+\\|$/.test(l)).join(" ").replace(/\\s*\\|\\s*/g, " · ").replace(/(\\s*·\\s*)+/g, " · ").replace(/^\\s*·\\s*|\\s*·\\s*$/g, "").replace(/([:.])\\s*·/g, "$1").replace(/\\s+/g, " ").trim();
}
function plegable(texto, limite = 160) {
  if (!texto) return "";
  const p = plano(texto);
  if (p.length <= limite && !/\\n|\\|/.test(texto)) return '<div class="sub">' + enlacesEn(texto) + "</div>";
  return '<details class="mas"><summary><span class="previa sub">' + esc(p.slice(0, limite)) + (p.length > limite ? "…" : "") + '</span> <span class="vmas">Mehr anzeigen</span><span class="vmenos">Weniger anzeigen</span></summary>' +
    '<div class="panel" style="margin-top:4px">' + rico(texto) + "</div></details>";
}
const app = new App({ name: "moodle-student-bridge", version: "1" });
function tema(ctx) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
}
async function abrir(url) {
  try { await app.openLink({ url }); } catch { window.open(url, "_blank", "noopener"); }
}
let datos = null;
raiz.addEventListener("click", (e) => {
  const b = e.target.closest("[data-url]");
  if (b) { e.preventDefault(); abrir(b.dataset.url); return; }
  const a = e.target.closest("[data-accion]");
  if (a && typeof accion === "function") accion(a.dataset.accion, a.dataset.valor, a);
});
raiz.addEventListener("input", (e) => { if (typeof alEscribir === "function") alEscribir(e.target); });
app.onhostcontextchanged = (ctx) => tema(ctx);
app.ontoolresult = (r) => {
  // Üblich ist _meta; ChatGPT und Cursor bekommen structuredContent (siehe salida.js).
  const d = r._meta?.[CLAVE_DATOS] ?? r.structuredContent ?? window.openai?.toolResponseMetadata?.[CLAVE_DATOS];
  if (r.isError || !d) {
    raiz.innerHTML = '<div class="vacio texto">' + esc(r.content?.find((c) => c.type === "text")?.text ?? "Keine Daten.") + "</div>";
    return;
  }
  datos = d;
  pintar();
};
if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) document.documentElement.dataset.theme = "dark";
app.connect().then(() => tema(app.getHostContext())).catch(() => {});
`;

/** Zeitleiste der Fristen, nach Tagen gruppiert wie im Moodle-Block „Zeitleiste“. */
const VENCIMIENTOS = `
let filtro = "pendientes";
const ICONO = { Aufgabe: "📝", Test: "❓", Forum: "💬", Anwesenheit: "🏫" };
function accion(a, v) { if (a === "filtro") { filtro = v; pintar(); } }
function urgencia(e) {
  if (!e.pendiente) return ["exito", "hecho"];
  const d = e.vence - ahora();
  return [d < 0 || d < 2 * DIA ? "peligro" : d < 5 * DIA ? "aviso" : "", cuando(e.vence)];
}
function pintar() {
  const t = ahora();
  const lista = datos.eventos.filter((e) => filtro === "todo" || (filtro === "pendientes" ? e.pendiente : e.vence < t && e.pendiente));
  const pendientes = datos.eventos.filter((e) => e.pendiente && e.vence >= t).length;
  const vencidas = datos.eventos.filter((e) => e.pendiente && e.vence < t).length;
  const chip = (v, txt) => '<button data-accion="filtro" data-valor="' + v + '" aria-pressed="' + (filtro === v) + '">' + txt + "</button>";
  let html = '<div class="cabecera"><div><h1>Zeitleiste</h1><div class="sub">' + pendientes + " offen in den nächsten " +
    esc(datos.dias) + " Tagen" + (vencidas ? " · " + vencidas + " überfällig" : "") + '</div></div><div class="chips">' +
    chip("pendientes", "Offen") + chip("vencidas", "Überfällig") + chip("todo", "Alle") + "</div></div>";
  if (!lista.length) html += '<div class="panel vacio">Hier gibt es nichts. 🎉</div>';
  let dia = "";
  for (const e of lista) {
    const d = fechaDia(e.vence);
    if (d !== dia) { html += (dia ? "</table>" : "") + "<h2>" + esc(d) + "</h2><table>"; dia = d; }
    const [clase, estado] = urgencia(e);
    html += "<tr><td class=\\"num\\" style=\\"width:56px\\">" + esc(hora(e.vence)) + "</td><td>" +
      '<div class="fila"><span aria-hidden="true">' + (ICONO[e.tipo] ?? "📌") + "</span><div>" + enlace(e.url, e.nombre) +
      '<div class="sub">' + esc(e.tipo) + " · " + esc(e.curso) + "</div></div></div></td>" +
      '<td class="num"><span class="pastilla ' + clase + '">' + esc(estado) + "</span></td>" +
      '<td class="num">' + (e.entregar && e.pendiente ? boton(e.entregar, "📤 In Moodle abgeben", true) : e.pendiente && e.accion ? boton(e.url, esc(e.accion)) : "") + "</td></tr>";
  }
  raiz.innerHTML = html + (dia ? "</table>" : "");
}
`;

/** Notenübersicht: wie die „Bewertungsübersicht“ in Moodle, von der niedrigsten zur höchsten. */
const NOTAS = `
function pintar() {
  const conNota = datos.materias.filter((m) => m.num != null);
  const baja = conNota[0];
  let html = '<div class="cabecera"><div><h1>Notenübersicht</h1><div class="sub">Gesamtwert, den Moodle gerade zeigt; noch nicht bewertete Aktivitäten fehlen eventuell.</div></div>' +
    '<div class="panel" style="text-align:right"><div class="etiqueta">Einfacher Durchschnitt</div><strong style="font-size:17px">' +
    (datos.promedio != null ? esc(datos.promedio.toLocaleString("de", { minimumFractionDigits: 2, maximumFractionDigits: 2 })) : "—") + '</strong><div class="sub">' + conNota.length + " von " + datos.materias.length + " mit Note</div></div></div>";
  if (!datos.materias.length) { raiz.innerHTML = html + '<div class="panel vacio">Noch keine Bewertungen sichtbar.</div>'; return; }
  const puestos = datos.materias.some((m) => m.puesto);
  html += '<table><tr><th>Kurs</th><th class="num">Bewertung</th>' + (puestos ? '<th class="num ancho">Rang</th>' : "") + "<th></th></tr>";
  for (const m of datos.materias) {
    html += "<tr><td>" + enlace(m.url, m.materia) + (m === baja ? ' <span class="pastilla peligro">niedrigste</span>' : "") + "</td>" +
      '<td class="num"><strong>' + esc(m.nota ?? "—") + "</strong></td>" + (puestos ? '<td class="num ancho">' + esc(m.puesto ?? "") + "</td>" : "") +
      '<td class="num">' + boton(m.url, "Einzelheiten") + "</td></tr>";
  }
  raiz.innerHTML = html + "</table>";
}
`;

/** Meine Kurse: Karten mit einem farbigen geometrischen Muster, wie in der Kartenansicht von Moodle. */
const CURSOS = `
let busqueda = "";
function alEscribir(el) { if (el.id === "buscar") { busqueda = el.value.toLowerCase(); pintarLista(); } }
function dibujo(id) {
  const colores = ["#74b9ff", "#0984e3", "#00b894", "#b2bec3", "#a29bfe", "#81ecec", "#6c5ce7", "#fdcb6e", "#fd79a8", "#55efc4"];
  const base = colores[tono("c" + id) % colores.length];
  let semilla = tono("s" + id) || 1;
  const azar = () => ((semilla = (semilla * 16807) % 2147483647) / 2147483647);
  let tri = "";
  for (let f = 0; f < 3; f++) for (let c = 0; c < 9; c++) {
    const x = c * 40 - (f % 2) * 20, y = f * 34;
    const arriba = (c + f) % 2 === 0;
    const p = arriba ? [x, y + 34, x + 20, y, x + 40, y + 34] : [x, y, x + 20, y + 34, x + 40, y];
    tri += '<polygon points="' + p.join(",") + '" fill="' + (azar() > .5 ? "#fff" : "#000") + '" fill-opacity="' + (0.04 + azar() * 0.14).toFixed(2) + '"/>';
  }
  return '<svg viewBox="0 0 320 100" preserveAspectRatio="xMidYMid slice" width="100%" height="52" aria-hidden="true" style="display:block;background:' + base + '">' + tri + "</svg>";
}
function pintar() {
  raiz.innerHTML = '<div class="cabecera"><div><h1>Meine Kurse</h1><div class="sub">' + datos.cursos.length + ' Kurse</div></div>' +
    '<input type="search" id="buscar" placeholder="Kurs suchen" aria-label="Kurs suchen"></div><div id="lista"></div>';
  pintarLista();
}
function pintarLista() {
  const lista = datos.cursos.filter((c) => !busqueda || (c.nombre + " " + c.corto).toLowerCase().includes(busqueda));
  document.getElementById("lista").innerHTML = lista.length
    ? '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:8px">' + lista.map((c) =>
        '<div class="panel" style="padding:0;overflow:hidden;display:flex;flex-direction:column">' + dibujo(c.id) +
        '<div style="padding:6px 10px 8px;display:grid;gap:2px;flex:1;align-content:start">' + enlace(c.url, c.nombre) +
        '<div class="sub">' + esc(c.corto) + "</div>" +
        (c.progreso != null ? '<div role="progressbar" aria-valuenow="' + c.progreso + '" aria-valuemin="0" aria-valuemax="100" aria-label="Fortschritt" style="height:6px;border-radius:3px;background:var(--borde)"><div style="height:100%;width:' + c.progreso + '%;border-radius:3px;background:var(--primario)"></div></div><div class="sub">' + c.progreso + " % abgeschlossen</div>" : "") +
        (c.ultimoAcceso ? '<div class="sub">Letzter Zugriff ' + esc(hace(c.ultimoAcceso)) + "</div>" : "") +
        "</div></div>").join("") + "</div>"
    : '<div class="panel vacio">Keine passenden Kurse.</div>';
}
`;

/** Monatskalender wie die Monatsansicht in Moodle; auf schmalen Bildschirmen eine Liste nach Tagen. */
const CALENDARIO = `
const COLOR = { entregas: "var(--entregas)", examenes: "var(--examenes)", clases: "var(--clases)", otros: "var(--otros)" };
const NOMBRE = { entregas: "Abgaben", examenes: "Tests", clases: "Unterricht", otros: "Sonstige" };
let mes = null, elegido = null, tipo = "todo";
function accion(a, v) {
  if (a === "mes") { mes = new Date(mes.getFullYear(), mes.getMonth() + Number(v), 1); elegido = null; }
  if (a === "evento") elegido = Number(v);
  if (a === "tipo") { tipo = v; elegido = null; }
  pintar();
}
const punto = (t) => '<span aria-hidden="true" style="display:inline-block;width:9px;height:9px;border-radius:50%;border:2px solid ' + COLOR[t] + ';flex:none"></span>';
function detalle(e) {
  if (!e) return "";
  return '<div class="panel" style="margin-top:12px"><div class="fila" style="align-items:flex-start">' + punto(e.tipo) + '<div style="flex:1"><strong>' + esc(e.nombre) + "</strong>" +
    '<div class="sub">' + esc(e.etiqueta) + (e.curso ? " · " + esc(e.curso) : "") + "</div><div>" + esc(fechaLarga(e.inicio)) +
    (e.duracion ? " · " + esc(duracion(e.duracion)) : "") + (e.lugar ? " · 📍 " + esc(e.lugar) : "") + "</div></div>" + boton(e.url, "In Moodle öffnen") + "</div></div>";
}
function pintar() {
  const eventos = datos.eventos.map((e, i) => ({ ...e, i })).filter((e) => tipo === "todo" || e.tipo === tipo);
  if (!mes) { const d = new Date(); mes = new Date(d.getFullYear(), d.getMonth(), 1); }
  const angosto = window.innerWidth < 560;
  const tipos = [...new Set(datos.eventos.map((e) => e.tipo))];
  const chip = (v, txt) => '<button data-accion="tipo" data-valor="' + v + '" aria-pressed="' + (tipo === v) + '">' + (v !== "todo" ? punto(v) + " " : "") + txt + "</button>";
  let html = '<div class="cabecera"><div><h1>Kalender</h1><div class="sub">' + (datos.curso ? esc(datos.curso) + " · " : "Alle Kurse · ") + "dieser Monat und die nächsten " + esc(datos.dias) + " Tage</div></div>" +
    '<div class="chips">' + chip("todo", "Alle") + tipos.map((t) => chip(t, NOMBRE[t] ?? t)).join("") + "</div></div>";
  if (angosto) {
    let dia = "";
    html += eventos.length ? "" : '<div class="panel vacio">In diesem Zeitraum gibt es keine Termine.</div>';
    for (const e of eventos) {
      const d = fechaDia(e.inicio);
      if (d !== dia) { html += "<h2>" + esc(d) + "</h2>"; dia = d; }
      html += '<div class="fila" style="padding:6px 0;border-bottom:1px solid var(--borde)">' + punto(e.tipo) + '<span class="num" style="width:44px">' + esc(hora(e.inicio)) +
        '</span><div style="flex:1"><button class="enlace" data-accion="evento" data-valor="' + e.i + '">' + esc(e.nombre) + '</button><div class="sub">' + esc(e.curso) + "</div></div></div>";
      if (elegido === e.i) html += detalle(e);
    }
    raiz.innerHTML = html;
    return;
  }
  const anterior = new Date(mes.getFullYear(), mes.getMonth() - 1, 1), siguiente = new Date(mes.getFullYear(), mes.getMonth() + 1, 1);
  const nombreMes = (d, conAnio) => d.toLocaleDateString("de", conAnio ? { month: "long", year: "numeric" } : { month: "long" });
  html += '<div class="cabecera"><button class="enlace" data-accion="mes" data-valor="-1">◂ ' + esc(nombreMes(anterior)) + '</button><h2 style="margin:0">' +
    esc(nombreMes(mes, true)) + '</h2><button class="enlace" data-accion="mes" data-valor="1">' + esc(nombreMes(siguiente)) + " ▸</button></div>";
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const inicio = new Date(mes); inicio.setDate(1 - ((mes.getDay() + 6) % 7));
  html += '<table style="table-layout:fixed"><tr>' + ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((d) => "<th>" + d + "</th>").join("") + "</tr>";
  for (let s = 0; s < 6; s++) {
    const lunes = new Date(inicio); lunes.setDate(inicio.getDate() + s * 7);
    if (s > 3 && lunes.getMonth() !== mes.getMonth()) break;
    html += "<tr>";
    for (let d = 0; d < 7; d++) {
      const dia = new Date(lunes); dia.setDate(lunes.getDate() + d);
      const fuera = dia.getMonth() !== mes.getMonth();
      const delDia = eventos.filter((e) => { const x = new Date(e.inicio * 1000); return x.getFullYear() === dia.getFullYear() && x.getMonth() === dia.getMonth() && x.getDate() === dia.getDate(); });
      const esHoy = dia.getTime() === hoy.getTime();
      html += '<td style="height:64px;padding:3px 5px;vertical-align:top;border:1px solid var(--borde);' + (fuera ? "opacity:.45;" : "") + '">' +
        '<div style="margin-bottom:2px">' + (esHoy ? '<span style="display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;background:var(--primario);color:var(--primario-texto);font-weight:700">' + dia.getDate() + "</span>" : dia.getDate()) + "</div>" +
        delDia.slice(0, 2).map((e) => '<button class="enlace fila" style="gap:4px;font-size:12px;width:100%;color:var(--texto)" title="' + esc(e.nombre) + '" data-accion="evento" data-valor="' + e.i + '">' + punto(e.tipo) +
          '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(e.nombre) + "</span></button>").join("") +
        (delDia.length > 2 ? '<div class="sub">+' + (delDia.length - 2) + " weitere</div>" : "") + "</td>";
    }
    html += "</tr>";
  }
  html += "</table>";
  html += elegido != null ? detalle(eventos.find((e) => e.i === elegido)) : '<div class="sub" style="margin-top:8px">Tippe auf einen Termin, um Einzelheiten zu sehen. ' + boton(datos.calendario, "Kalender in Moodle öffnen") + "</div>";
  raiz.innerHTML = html;
}
window.addEventListener("resize", () => datos && pintar());
`;

/** Teilnehmer/innen: Tabelle wie in Moodle, mit Suche und Filter nach Rolle. */
const PARTICIPANTES = `
let busqueda = "", rol = "todos";
function accion(a, v) { if (a === "rol") { rol = v; pintarTabla(); pintar.chips(); } }
function alEscribir(el) { if (el.id === "buscar") { busqueda = el.value.toLowerCase(); pintarTabla(); } }
function pintar() {
  raiz.innerHTML = '<div class="cabecera"><div><h1>' + esc(datos.curso) + '</h1><div class="sub">Teilnehmer/innen' + (datos.grupo ? " · Gruppe " + esc(datos.grupo) : "") +
    '</div></div><input type="search" id="buscar" placeholder="Nach Namen suchen" aria-label="Nach Namen suchen"></div><div class="chips" id="chips"></div><p class="sub" id="cuenta"></p><div id="tabla"></div>';
  pintar.chips();
  pintarTabla();
}
pintar.chips = () => {
  const chip = (v, txt, n) => '<button data-accion="rol" data-valor="' + v + '" aria-pressed="' + (rol === v) + '">' + txt + " (" + n + ")</button>";
  document.getElementById("chips").innerHTML = chip("todos", "Alle", datos.profesores.length + datos.estudiantes.length) +
    chip("profesores", "Lehrende", datos.profesores.length) + chip("estudiantes", "Studierende", datos.estudiantes.length);
};
function pintarTabla() {
  const lista = [...(rol !== "estudiantes" ? datos.profesores : []), ...(rol !== "profesores" ? datos.estudiantes : [])]
    .filter((p) => !busqueda || p.nombre.toLowerCase().includes(busqueda));
  const correos = lista.some((p) => p.correo);
  document.getElementById("cuenta").textContent = lista.length + " Teilnehmer/innen gefunden";
  document.getElementById("tabla").innerHTML = lista.length
    ? '<table><tr><th>Name</th><th>Rollen</th><th class="ancho">Gruppen</th><th>Letzter Zugriff auf den Kurs</th>' + (correos ? '<th class="ancho">E-Mail</th>' : "") + "</tr>" +
      lista.map((p) => '<tr><td><div class="fila">' + avatar(p.nombre) + "<strong>" + esc(p.nombre) + "</strong>" + (p.tu ? ' <span class="pastilla exito">du</span>' : "") + "</div></td><td>" +
        esc(p.roles.join(", ") || "ohne Rolle") + '</td><td class="ancho">' + esc(p.grupos.join(", ") || "—") + "</td><td>" + esc(hace(p.acceso)) + "</td>" +
        (correos ? '<td class="ancho">' + esc(p.correo ?? "") + "</td>" : "") + "</tr>").join("") + "</table>"
    : '<div class="panel vacio">Keine passenden Teilnehmer/innen.</div>';
}
`;

/** Bewertungen eines Kurses: der Nutzerbericht von Moodle, nach Kategorien und mit eingeklapptem Feedback. */
const CALIFICACIONES = `
const MODULO = { assign: "Aufgabe", quiz: "Test", forum: "Forum", attendance: "Anwesenheit", workshop: "Workshop", lesson: "Lektion" };
const cerradas = new Set();
function accion(a, v) { if (a === "plegar") { cerradas.has(v) ? cerradas.delete(v) : cerradas.add(v); pintar(); } }
function color(p) {
  const n = parseFloat(String(p ?? "").replace(",", "."));
  if (Number.isNaN(n)) return "";
  return n >= 70 ? "exito" : n >= 50 ? "aviso" : "peligro";
}
function filas(nodos, nivel, ruta) {
  let h = "";
  nodos.forEach((n, k) => {
    const id = ruta + "." + k;
    const sangria = "padding-left:" + (8 + nivel * 16) + "px";
    if (n.tipo === "categoria") {
      const abierta = !cerradas.has(id);
      h += '<tr style="background:var(--panel)"><td colspan="5" style="' + sangria + '"><button class="enlace" style="color:var(--texto);font-weight:700" data-accion="plegar" data-valor="' + id +
        '" aria-expanded="' + abierta + '">' + (abierta ? "▾ " : "▸ ") + esc(n.nombre) + "</button></td></tr>";
      if (abierta) h += filas(n.hijos, nivel + 1, id);
      if (n.total) h += '<tr><td style="' + sangria + '"><div class="etiqueta">Gesamt</div><strong>' + esc(n.nombre) + '</strong></td><td class="num ancho">' + esc(n.total.ponderacion ?? "") +
        '</td><td class="num"><strong>' + esc(n.total.nota ?? "—") + '</strong></td><td class="num ancho">' + esc(n.total.rango ?? "") + '</td><td class="num">' +
        (n.total.porcentaje ? '<span class="pastilla ' + color(n.total.porcentaje) + '">' + esc(n.total.porcentaje) + "</span>" : "—") + "</td></tr>";
    } else {
      h += '<tr class="arriba etiquetada"><td style="' + sangria + '"><div class="etiqueta">' + esc(MODULO[n.modulo] ?? n.modulo ?? "Aspekt") + "</div>" + enlace(n.url, n.nombre) +
        (n.retro ? '<details style="margin-top:4px"><summary>💬 Feedback</summary><div class="panel" style="margin-top:6px">' + rico(n.retro) + "</div></details>" : "") +
        '</td><td class="num ancho">' + esc(n.ponderacion ?? "") + '</td><td class="num">' + esc(n.nota ?? "—") + '</td><td class="num ancho">' + esc(n.rango ?? "") +
        '</td><td class="num">' + (n.porcentaje ? '<span class="pastilla ' + color(n.porcentaje) + '">' + esc(n.porcentaje) + "</span>" : "—") + "</td></tr>";
    }
  });
  return h;
}
function pintar() {
  let html = '<div class="cabecera"><div><h1>' + esc(datos.curso) + '</h1><div class="sub">Bewertungsbericht</div></div>' +
    (datos.total ? '<div class="panel" style="text-align:right"><div class="etiqueta">Gesamt im Kurs</div><strong style="font-size:17px">' + esc(datos.total.nota ?? "—") +
      '</strong><div class="sub">' + esc([datos.total.rango && "Bereich " + datos.total.rango, datos.total.porcentaje].filter(Boolean).join(" · ")) + "</div></div>" : "") + "</div>";
  if (!datos.arbol.length) { raiz.innerHTML = html + '<div class="panel vacio">In diesem Kurs sind keine Bewertungen sichtbar.</div>'; return; }
  html += '<table><tr><th>Bewertungsaspekt</th><th class="num ancho">Gewichtung</th><th class="num">Bewertung</th><th class="num ancho">Bereich</th><th class="num">Prozentsatz</th></tr>' +
    filas(datos.arbol, 0, "r") + "</table>" + '<p style="text-align:right">' + boton(datos.url, "In Moodle ansehen") + "</p>";
  raiz.innerHTML = html;
}
`;

/** Eine Aufgabe: Fristen, Aufgabentext, Abgabestatus und Kommentar der Lehrperson, wie auf der Aufgabenseite in Moodle. */
const TAREA = `
const ESTADO_COLOR = { submitted: "exito", draft: "aviso", reopened: "aviso", new: "" };
function archivos(lista, plegado) {
  if (!lista?.length) return "";
  const orden = [...lista].sort((a, b) => a.nombre.localeCompare(b.nombre, "de", { numeric: true }));
  const fechas = new Set(orden.map((f) => f.fecha).filter(Boolean));
  const una = fechas.size === 1 && orden.length > 1;
  const items = orden.map((f) => '<div class="fila">📄 ' + enlace(f.url, f.nombre) + (f.fecha && !una ? ' <span class="sub">' + esc(fechaLarga(f.fecha)) + "</span>" : "") + "</div>").join("");
  const pie = una ? '<div class="sub">Hochgeladen am ' + esc(fechaLarga([...fechas][0])) + "</div>" : "";
  if (!plegado && orden.length <= 3) return items + pie;
  return '<details><summary>📎 Anzeigen: ' + (orden.length === 1 ? "Datei" : " " + orden.length + " Dateien") + "</summary>" +
    '<div style="margin-top:4px;max-height:320px;overflow:auto">' + items + "</div>" + pie + "</details>";
}
function fila(nombre, valor, clase) {
  return valor ? '<tr><th style="width:34%;border-bottom:1px solid var(--borde)">' + nombre + '</th><td style="' + (clase ? "background:var(--" + clase + ")" : "") + '">' + valor + "</td></tr>" : "";
}
function tiempo(d) {
  const e = d.entrega, limite = d.vence;
  if (!limite) return null;
  if (e?.clave === "submitted" && e.modificada) {
    const dif = limite - e.modificada;
    return ["exito", dif >= 0 ? "Abgegeben " + duracion(dif) + " vor dem Fälligkeitsdatum" : "Abgegeben " + duracion(-dif) + " zu spät"];
  }
  const resta = limite - ahora();
  return resta >= 0 ? [resta < 2 * DIA ? "peligro" : resta < 5 * DIA ? "aviso" : "", "Noch " + duracion(resta)] : ["peligro", "Überfällig seit " + duracion(-resta, true)];
}
function pintar() {
  const d = datos, e = d.entrega, r = d.retro;
  const largo = (d.enunciado ?? "").length > 900;
  let html = '<div class="cabecera"><div class="fila"><span style="font-size:20px" aria-hidden="true">📝</span><div><h1>' + esc(d.nombre) + '</h1><div class="sub">' + esc(d.curso) +
    "</div></div></div>" + '<div class="chips">' + boton(d.entregar, "📤 In Moodle abgeben", true) + boton(d.url, "In Moodle öffnen") + "</div></div>";
  html += '<div class="panel"><div>' + (d.apertura ? "<strong>Abgabebeginn:</strong> " + esc(fechaLarga(d.apertura)) + "<br>" : "") +
    (d.vence ? "<strong>Fälligkeitsdatum:</strong> " + esc(fechaLarga(d.vence)) + "<br>" : "") + (d.corte ? "<strong>Letzte Abgabemöglichkeit:</strong> " + esc(fechaLarga(d.corte)) : "") + "</div>" +
    (d.enunciado ? '<hr style="border:0;border-top:1px solid var(--borde)">' + (largo ? '<details><summary>Ganzen Aufgabentext anzeigen</summary><div style="margin-top:6px">' + rico(d.enunciado) + "</div></details>" : rico(d.enunciado)) : "") +
    (d.adjuntos.length ? '<div style="margin-top:8px">' + archivos(d.adjuntos) + "</div>" : "") + "</div>";
  if (e) {
    const t = tiempo(d);
    html += "<h2>Abgabestatus</h2><table>" +
      fila("Abgabestatus", esc(e.estado), ESTADO_COLOR[e.clave]) +
      fila("Bewertungsstatus", e.calificada == null ? "" : e.calificada ? "Bewertet" : "Nicht bewertet", e.calificada ? "exito" : "") +
      fila("Verbleibende Zeit", t ? esc(t[1]) : "", t?.[0]) +
      fila("Abgabe möglich?", esc(e.disponibilidad)) +
      fila("Zuletzt geändert", e.modificada ? esc(fechaLarga(e.modificada)) : "") +
      fila("Abgegebene Dateien", archivos(e.archivos)) +
      fila("Texteingabe online", e.texto ? '<details><summary>Text anzeigen</summary><div>' + rico(e.texto) + "</div></details>" : "") +
      fila("Hinweise", e.avisos.map(esc).join("<br>")) + "</table>";
  }
  if (r) {
    html += "<h2>Comentario</h2><table>" + fila("Bewertung", "<strong>" + esc(r.nota ?? "—") + (d.notaMaxima ? " / " + esc(d.notaMaxima) : "") + "</strong>") +
      fila("Bewertet am", r.fecha ? esc(fechaLarga(r.fecha)) : "") +
      fila("Feedback als Kommentar", r.comentarios.map((c) => rico(c)).join("<hr>")) +
      fila("Dateien der Lehrperson", archivos(r.archivos, true)) + "</table>";
  }
  raiz.innerHTML = html;
}
`;

/**
 * Anwesenheit: eine Zeile pro Fach, eine Spalte pro Anwesenheits-Aktivität (erste, zweite Semesterhälfte …)
 * und der Gesamtwert (Mittelwert), um zu sehen, ob das Minimum erreicht ist. Geht auch mit nur einer
 * Anwesenheit pro Fach oder ohne verlangtes Minimum (Schwelle 0).
 */
const ASISTENCIA = `
const ESTADO = { ok: "exito", justo: "aviso", riesgo: "peligro", perdida: "peligro", vacia: "", error: "peligro" };
const TOTAL = { pasa: ["exito", "Erreicht"], riesgo: ["aviso", "Darunter"], perdida: ["peligro", "Nicht mehr erreichbar"], sinminimo: ["", ""] };
const pct = (n) => (n == null ? "—" : n.toLocaleString("de", { maximumFractionDigits: 1 }) + " %");
const color = (e) => (["ok", "pasa", "sinminimo"].includes(e) ? "var(--exito-fuerte)" : e === "justo" ? "var(--aviso-fuerte)" : "var(--peligro-fuerte)");
function barra(valor, maximo, estado) {
  if (valor == null) return "";
  const c = color(estado), max = Math.min(100, maximo ?? valor), actual = Math.min(100, valor);
  return '<div aria-hidden="true" style="position:relative;height:6px;border-radius:3px;background:var(--borde);margin-top:3px">' +
    '<div style="position:absolute;inset:0 auto 0 0;width:' + max + '%;border-radius:3px;background:' + c + ';opacity:.25"></div>' +
    '<div style="position:absolute;inset:0 auto 0 0;width:' + actual + '%;border-radius:3px;background:' + c + '"></div>' +
    (datos.umbral ? '<div style="position:absolute;top:-2px;bottom:-2px;left:' + datos.umbral + '%;width:2px;background:var(--texto)"></div>' : "") + "</div>";
}
function faltas(a) {
  if (!datos.umbral) return "";
  if (a.estado === "perdida") return "nicht mehr zu schaffen";
  if (a.faltasPermitidas == null) return "";
  if (a.restantes === 0) return "beendet";
  if (a.faltasPermitidas <= 0) return "kein Fehlen mehr möglich";
  return "darfst fehlen: " + a.faltasPermitidas + " von " + a.restantes;
}
const chip = (txt, clase) => '<div style="margin-top:4px;min-height:17px">' + (txt ? '<span class="pastilla ' + (clase ?? "") + '">' + esc(txt) + "</span>" : "") + "</div>";
function celda(a) {
  if (!a) return '<td class="sub">—</td>';
  if (a.porcentaje == null) return '<td><div class="sub">' + enlace(a.url, a.mensaje ?? "Keine Termine") + "</div></td>";
  const f = faltas(a);
  return '<td title="' + esc(a.nombre + ": " + a.registradas + " von " + a.total + " Terminen erfasst · höchstens möglich " + pct(a.maximo)) + '">' +
    '<button class="enlace" style="color:var(--texto);font-weight:700;white-space:nowrap" data-url="' + esc(a.url) + '">' + pct(a.porcentaje) + "</button>" +
    barra(a.porcentaje, a.maximo, a.estado) + chip(f, ESTADO[a.estado]) + "</td>";
}
function celdaTotal(t) {
  if (!t) return '<td class="sub">—</td>';
  const [clase, txt] = TOTAL[t.estado] ?? ["", ""];
  return '<td style="background:var(--panel)"><strong style="font-size:15px;white-space:nowrap">' + pct(t.porcentaje) + "</strong>" +
    barra(t.porcentaje, t.maximo, t.estado) + chip(txt, clase) + "</td>";
}
function encabezados(n) {
  const cols = [];
  for (let i = 0; i < n; i++) {
    const nombres = [...new Set(datos.materias.filter((m) => m.actividades.length === n).map((m) => m.actividades[i]?.nombre).filter(Boolean))];
    const corto = nombres.length === 1 ? nombres[0].replace(/^(?:anwesenheit|asistencia)\\s+(del?\\s+)?/i, "") : "";
    cols.push(corto ? corto[0].toUpperCase() + corto.slice(1) : n === 1 ? "Anwesenheit" : "Anwesenheit " + (i + 1));
  }
  return cols;
}
function pintar() {
  const u = datos.umbral;
  let html = '<div class="cabecera"><div><h1>Anwesenheit</h1><div class="sub">' +
    (u ? "Verlangtes Minimum: " + u + " % · die schwarze Linie zeigt das Minimum, der helle Teil dein höchstmögliches Ergebnis" : "Deine Hochschule verlangt keine Mindestanwesenheit") + "</div></div></div>";
  if (datos.abiertas.length)
    html += datos.abiertas.map((s) => '<div class="panel fila" style="background:var(--info);margin-bottom:6px;justify-content:space-between"><div>📍 <strong>Offener Termin:</strong> ' +
      esc(s.actividad) + ' <span class="sub">' + esc(s.curso) + " · " + esc(s.cuando) + "</span></div>" + boton(s.url, "In Moodle erfassen", true) + "</div>").join("");
  if (!datos.materias.length) {
    raiz.innerHTML = html + '<div class="panel vacio">In deinen Kursen gibt es keine Anwesenheits-Aktivitäten. Vielleicht erfasst deine Hochschule die Anwesenheit nicht in Moodle.</div>';
    return;
  }
  const n = Math.max(...datos.materias.map((m) => m.actividades.length));
  const conTotal = n > 1;
  if (window.innerWidth < 560) {
    for (const m of datos.materias) {
      html += '<div class="panel" style="margin-bottom:6px"><strong>' + esc(m.curso) + '</strong><table style="margin-top:4px">' +
        m.actividades.map((a) => '<tr><td style="width:45%">' + esc(a.nombre) + "</td>" + celda(a) + "</tr>").join("") +
        (conTotal && m.actividades.length > 1 ? '<tr><td><strong>Gesamt (Mittelwert)</strong></td>' + celdaTotal(m.total) + "</tr>" : "") + "</table></div>";
    }
  } else {
    html += '<table style="table-layout:fixed"><tr><th style="width:' + (conTotal ? 28 : 40) + '%">Fach</th>' +
      encabezados(n).map((c) => "<th>" + esc(c) + "</th>").join("") + (conTotal ? "<th>Gesamt (Mittelwert)</th>" : "") + "</tr>";
    for (const m of datos.materias)
      html += "<tr><td><strong>" + esc(m.curso) + "</strong></td>" + Array.from({ length: n }, (_, i) => celda(m.actividades[i])).join("") +
        (conTotal ? celdaTotal(m.total) : "") + "</tr>";
    html += "</table>";
  }
  raiz.innerHTML = html + '<p class="sub">' + (conTotal ? "Der Gesamtwert ist der Mittelwert der Anwesenheiten jedes Fachs. " : "") +
    "Der Höchstwert setzt voraus, dass du bei allen verbleibenden Terminen da bist; jede Fehlzeit zählt 0 Punkte.</p>";
}
window.addEventListener("resize", () => datos && pintar());
`;

/** Startansicht: die Wochenübersicht auf einen Blick. */
const INICIO = `
const ICONO = { Aufgabe: "📝", Test: "❓", Forum: "💬", Anwesenheit: "🏫" };
function contador(n, texto, clase) {
  return '<div class="panel"><div style="font-size:20px;font-weight:700' + (clase && n ? ";color:var(--" + clase + "-fuerte)" : "") + '">' + n + '</div><div class="sub">' + texto + "</div></div>";
}
function evento(e) {
  const d = e.vence - ahora();
  const clase = d < 0 || d < 2 * DIA ? "peligro" : d < 5 * DIA ? "aviso" : "";
  return "<tr><td>" + '<div class="fila"><span aria-hidden="true">' + (ICONO[e.tipo] ?? "📌") + "</span><div>" + enlace(e.url, e.nombre) +
    '<div class="sub">' + esc(e.curso) + " · " + esc(fechaDia(e.vence)) + " " + esc(hora(e.vence)) + "</div></div></div></td>" +
    '<td class="num"><span class="pastilla ' + clase + '">' + esc(cuando(e.vence)) + "</span>" +
    '<div style="margin-top:4px">' + (e.entregar ? boton(e.entregar, "📤 Abgeben", true) : e.accion ? boton(e.url, esc(e.accion)) : "") + "</div></td></tr>";
}
function pintar() {
  const n = datos.notificaciones;
  let html = '<div class="cabecera"><div><h1>Deine Woche in Moodle</h1><div class="sub">' + esc(fechaDia(datos.fecha)) + "</div></div></div>" +
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:6px">' +
    contador(datos.porEntregar.length, "abzugeben (" + esc(datos.dias) + " Tage)", "aviso") +
    contador(datos.vencidas.length, "überfällig, nicht abgegeben", "peligro") +
    contador(datos.anuncios.length, "neue Ankündigungen", "") +
    contador(n ? n.sinLeer : "—", "ungelesene Benachrichtigungen", "") + "</div>";
  for (const [k, txt] of Object.entries(datos.errores ?? {})) html += '<p class="pastilla peligro">Nicht lesbar: ' + esc(k) + ": " + esc(txt) + "</p>";
  if (datos.vencidas.length) html += "<h2>⚠ Überfällig</h2><table>" + datos.vencidas.map(evento).join("") + "</table>";
  html += "<h2>Abzugeben</h2>" + (datos.porEntregar.length ? "<table>" + datos.porEntregar.map(evento).join("") + "</table>" : '<div class="panel vacio">Diese Woche steht nichts an. 🎉</div>');
  if (datos.anuncios.length) {
    html += "<h2>📢 Ankündigungen</h2><table>" + datos.anuncios.map((a) => "<tr><td>" + enlace(a.url, a.titulo) + '<div class="sub">' + esc(a.curso) + " · " + esc(hace(a.fecha)) + "</div></td></tr>").join("") + "</table>";
  }
  if (n?.lista?.length) {
    html += "<h2>🔔 Ungelesen</h2><table>" + n.lista.map((x) => "<tr><td>" + enlace(x.url, x.asunto) + '</td><td class="num sub">' + esc(hace(x.fecha)) + "</td></tr>").join("") + "</table>";
  }
  raiz.innerHTML = html;
}
`;

/** Überfällige Arbeiten: was sich noch nachholen lässt und was nicht mehr. */
const ATRASADOS = `
function fila(t, derecha, extra) {
  return "<tr><td>" + enlace(t.url, t.nombre) + '<div class="sub">' + esc(t.curso) + (t.vencio ? " · überfällig seit " + esc(duracion(ahora() - t.vencio, true)) : "") + (extra ? " · " + extra : "") +
    '</div></td><td class="num">' + derecha + "</td></tr>";
}
function bloque(titulo, sub, filas) {
  return filas.length ? "<h2>" + titulo + ' <span class="sub">' + sub + "</span></h2><table>" + filas.join("") + "</table>" : "";
}
function pintar() {
  const d = datos;
  const total = d.recuperables.length + d.borradores.length + d.perdidas.length + d.cuestionarios.length;
  let html = '<div class="cabecera"><div><h1>Überfällige Arbeiten</h1><div class="sub">Letzte ' + esc(d.dias) + " Tage" +
    (d.revisadas ? " · geprüft: " + d.revisadas.tareas + " Aufgaben und " + d.revisadas.cuestionarios + " Tests" : "") + "</div></div></div>";
  if (!total) { raiz.innerHTML = html + '<div class="panel vacio">Du hast keine überfälligen Arbeiten. 🎉</div>'; return; }
  html += bloque("✅ Kannst du noch abgeben", "Moodle nimmt die Abgabe noch an (sie gilt als verspätet).",
    d.recuperables.map((t) => fila(t, boton(t.entregar, "📤 Abgeben", true), t.corte ? '<span class="pastilla aviso">schließt endgültig ' + esc("in " + duracion(t.corte - ahora(), true)) + "</span>" : "")));
  html += bloque("📝 Nicht abgegebene Entwürfe", "Du hast sie hochgeladen, aber nicht zur Bewertung abgegeben.",
    d.borradores.map((t) => fila(t, t.bloqueada ? '<span class="pastilla peligro">geschlossen</span>' : boton(t.entregar, "In Moodle abgeben", true))));
  html += bloque("⛔ Abgabe nicht mehr möglich", "Sprich mit der Lehrperson, wenn du eine Verlängerung brauchst.",
    d.perdidas.map((t) => fila(t, '<span class="pastilla peligro">geschlossen</span>', esc(t.motivo))));
  html += bloque("❓ Tests ohne Versuch", "Schon geschlossen.",
    d.cuestionarios.map((q) => "<tr><td>" + esc(q.nombre) + '<div class="sub">' + esc(q.curso) + '</div></td><td class="num sub">geschlossen seit ' + esc(duracion(ahora() - q.cerro, true)) + "</td></tr>"));
  raiz.innerHTML = html;
}
`;

/** Kursseite: ausklappbare Abschnitte mit ihren Aktivitäten, wie die Kursstartseite in Moodle. */
const CURSO = `
const ICONO = { assign: "📝", quiz: "❓", forum: "💬", resource: "📄", folder: "📁", url: "🔗", page: "📃", label: "🏷", attendance: "🏫",
  book: "📚", lesson: "📖", choice: "☑", feedback: "📋", workshop: "🛠", glossary: "🔤", wiki: "🌐", h5pactivity: "🎮", scorm: "📦", lti: "🧩", data: "🗂", chat: "💭", bigbluebuttonbn: "🎥", zoom: "🎥" };
const abiertas = new Set([0]);
let busqueda = "";
function accion(a, v) { if (a === "plegar") { const i = +v; abiertas.has(i) ? abiertas.delete(i) : abiertas.add(i); pintarLista(); } }
function alEscribir(el) { if (el.id === "buscar") { busqueda = el.value.toLowerCase(); pintarLista(); } }
function pintar() {
  const acts = datos.secciones.flatMap((s) => s.actividades);
  const conEstado = acts.filter((a) => a.completada != null);
  const hechas = conEstado.filter((a) => a.completada).length;
  raiz.innerHTML = '<div class="cabecera"><div><h1>' + enlace(datos.url, datos.curso) + '</h1><div class="sub">' + datos.secciones.length + " Abschnitte · " + acts.length + " Aktivitäten" +
    (conEstado.length ? " · " + hechas + " von " + conEstado.length + " abgeschlossen" : "") + '</div></div><input type="search" id="buscar" placeholder="Im Kurs suchen" aria-label="Im Kurs suchen"></div><div id="lista"></div>';
  pintarLista();
}
function actividad(a) {
  const marca = a.completada == null ? "" : a.completada ? '<span class="pastilla exito" title="Abgeschlossen">✓ Erledigt</span>' : '<span class="pastilla">Offen</span>';
  const archivos = a.archivos?.length > 1 ? '<details><summary>' + a.archivos.length + " Dateien</summary>" + a.archivos.map((f) => "<div>" + enlace(f.url, "📎 " + f.nombre) + "</div>").join("") + "</details>"
    : a.archivos?.length === 1 && a.tipo !== "resource" ? "<div>" + enlace(a.archivos[0].url, "📎 " + a.archivos[0].nombre) + "</div>" : "";
  return '<tr class="arriba"><td style="width:28px;text-align:center;padding-top:6px" aria-hidden="true">' + (ICONO[a.tipo] ?? "📌") + "</td><td>" + enlace(a.url, a.nombre) +
    plegable(a.descripcion) + archivos +
    '</td><td class="num">' + marca + "</td></tr>";
}
function pintarLista() {
  const q = busqueda;
  let html = "";
  datos.secciones.forEach((s, i) => {
    const acts = q ? s.actividades.filter((a) => (a.nombre + " " + (a.descripcion ?? "") + " " + (a.archivos ?? []).map((f) => f.nombre).join(" ")).toLowerCase().includes(q)) : s.actividades;
    if (q && !acts.length) return;
    const abierta = q || abiertas.has(i);
    const hechas = s.actividades.filter((a) => a.completada).length, con = s.actividades.filter((a) => a.completada != null).length;
    html += '<div style="border:1px solid var(--borde);border-radius:var(--radio);margin-bottom:6px">' +
      '<button data-accion="plegar" data-valor="' + i + '" aria-expanded="' + !!abierta + '" style="width:100%;border:0;border-radius:var(--radio);display:flex;justify-content:space-between;gap:8px;background:var(--panel);padding:6px 10px;font-weight:600">' +
      "<span>" + (abierta ? "▾ " : "▸ ") + esc(s.nombre || "Abschnitt " + i) + '</span><span class="sub">' + (con ? hechas + "/" + con + " · " : "") + s.actividades.length + " Akt.</span></button>" +
      (abierta ? (s.resumen ? '<div style="padding:6px 10px 0">' + plegable(s.resumen, 220) + "</div>" : "") + (acts.length ? "<table>" + acts.map(actividad).join("") + "</table>" : '<div class="vacio">Keine Aktivitäten.</div>') : "") +
      "</div>";
  });
  document.getElementById("lista").innerHTML = html || '<div class="panel vacio">Keine Treffer.</div>';
}
`;

/** Mitteilungen: Liste der Unterhaltungen mit Zahl der ungelesenen. */
const MENSAJES = `
function pintar() {
  const cs = datos.conversaciones;
  const sinLeer = cs.reduce((s, c) => s + c.sinLeer, 0);
  let html = '<div class="cabecera"><div><h1>Mitteilungen</h1><div class="sub">' + cs.length + " Unterhaltungen" + (sinLeer ? " · " + sinLeer + " ungelesen" : "") +
    "</div></div>" + boton(datos.url, "In Moodle öffnen") + "</div>";
  if (!cs.length) { raiz.innerHTML = html + '<div class="panel vacio">Du hast keine Unterhaltungen.</div>'; return; }
  html += "<table>" + cs.map((c) => '<tr><td style="width:32px">' + avatar(c.nombre) + "</td><td>" +
    '<div style="' + (c.sinLeer ? "font-weight:700" : "") + '">' + enlace(c.url, c.nombre) + "</div>" +
    (c.ultimo ? '<div class="sub" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:60vw">' + (c.ultimo.tuyo ? "Du: " : "") + esc(c.ultimo.texto) + "</div>" : "") +
    '</td><td class="num"><div class="sub">' + (c.ultimo ? esc(hace(c.ultimo.fecha)) : "") + "</div>" +
    (c.sinLeer ? '<span class="pastilla peligro">' + c.sinLeer + "</span>" : "") + "</td></tr>").join("") + "</table>";
  raiz.innerHTML = html;
}
`;

/** Unterhaltung: Sprechblasen wie im Chat. */
const CONVERSACION = `
function pintar() {
  let html = '<div class="cabecera"><div><h1>' + esc(datos.titulo) + '</h1><div class="sub">' + datos.mensajes.length + " Nachrichten</div></div>" + boton(datos.url, "In Moodle antworten") + "</div>";
  if (!datos.mensajes.length) { raiz.innerHTML = html + '<div class="panel vacio">Keine Nachrichten.</div>'; return; }
  let dia = "";
  for (const m of datos.mensajes) {
    const d = fechaDia(m.fecha);
    if (d !== dia) { html += '<div class="sub" style="text-align:center;margin:8px 0 4px">' + esc(d) + "</div>"; dia = d; }
    html += '<div style="display:flex;gap:6px;margin:4px 0;' + (m.tuyo ? "flex-direction:row-reverse" : "") + '">' + (m.tuyo ? "" : avatar(m.autor)) +
      '<div style="max-width:80%;padding:6px 10px;border-radius:12px;' + (m.tuyo ? "background:var(--primario);color:var(--primario-texto);border-bottom-right-radius:4px" : "background:var(--panel);border-bottom-left-radius:4px") + '">' +
      (m.tuyo ? "" : '<div style="font-size:11.5px;font-weight:600">' + esc(m.autor) + "</div>") +
      rico(m.texto) + '</div><div style="font-size:10.5px;opacity:.75;text-align:right">' + esc(hora(m.fecha)) + "</div></div></div>";
  }
  raiz.innerHTML = html;
}
`;

/** Ankündigungen: aktuelle Diskussionen der Ankündigungsforen. */
const ANUNCIOS = `
let curso = "";
function accion(a, v) { if (a === "curso") { curso = v; pintar(); } }
function pintar() {
  const ds = datos.discusiones;
  const cursos = [...new Set(ds.map((d) => d.curso))];
  const lista = curso ? ds.filter((d) => d.curso === curso) : ds;
  const chip = (v, txt) => '<button data-accion="curso" data-valor="' + esc(v) + '" aria-pressed="' + (curso === v) + '">' + esc(txt) + "</button>";
  let html = '<div class="cabecera"><div><h1>📢 Ankündigungen</h1><div class="sub">' + ds.length + " in den letzten " + esc(datos.dias) + " Tagen</div></div></div>";
  if (cursos.length > 1) html += '<div class="chips" style="margin-bottom:6px">' + chip("", "Alle") + cursos.map((c) => chip(c, c)).join("") + "</div>";
  if (!lista.length) { raiz.innerHTML = html + '<div class="panel vacio">Keine aktuellen Ankündigungen.</div>'; return; }
  html += lista.map((d) => '<div style="border-bottom:1px solid var(--borde);padding:6px 0"><div class="fila" style="justify-content:space-between;align-items:flex-start"><div>' +
    '<div style="font-weight:600">' + enlace(d.url, d.titulo) + '</div><div class="sub">' + esc(d.curso) + (d.autor ? " · " + esc(d.autor) : "") + " · " + esc(hace(d.fecha)) + "</div></div>" +
    (d.respuestas ? '<span class="pastilla">💬 ' + d.respuestas + "</span>" : "") + "</div>" +
    (d.texto ? '<div style="margin-top:3px">' + plegable(d.texto, 220) + "</div>" : "") + "</div>").join("");
  raiz.innerHTML = html;
}
`;

/** Forumsdiskussion: verschachtelte Beiträge wie in Moodle. */
const DISCUSION = `
function pintar() {
  let html = '<div class="cabecera"><div><h1>' + esc(datos.titulo) + '</h1><div class="sub">' + datos.posts.length + " Beiträge</div></div>" + boton(datos.url, "In Moodle antworten") + "</div>";
  html += datos.posts.map((p, i) => '<div style="margin:6px 0 6px ' + p.nivel * 16 + "px;border:1px solid var(--borde);border-radius:var(--radio);padding:8px 10px;" + (i === 0 ? "border-left:3px solid var(--primario)" : "") + '">' +
    '<div class="fila">' + avatar(p.autor) + '<div><div style="font-weight:600">' + esc(p.asunto) + '</div><div class="sub">' + esc(p.autor) + " · " + esc(fechaLarga(p.fecha)) + "</div></div></div>" +
    '<div style="margin-top:6px">' + rico(p.texto) + "</div>" +
    (p.adjuntos?.length ? '<div style="margin-top:4px">' + p.adjuntos.map((a) => enlace(a.url, "📎 " + a.nombre)).join(" · ") + "</div>" : "") + "</div>").join("");
  raiz.innerHTML = html;
}
`;

/** Benachrichtigungen: die Moodle-Glocke. */
const NOTIFICACIONES = `
let soloSinLeer = false;
function accion(a) { if (a === "sinleer") { soloSinLeer = !soloSinLeer; pintar(); } }
function pintar() {
  const lista = soloSinLeer ? datos.lista.filter((n) => !n.leida) : datos.lista;
  let html = '<div class="cabecera"><div><h1>🔔 Benachrichtigungen</h1><div class="sub">' + (datos.sinLeer ? datos.sinLeer + " ungelesen" : "Alles gelesen") + '</div></div><div class="chips">' +
    '<button data-accion="sinleer" aria-pressed="' + soloSinLeer + '">Nur ungelesene</button>' + boton(datos.url, "Alle ansehen") + "</div></div>";
  if (!lista.length) { raiz.innerHTML = html + '<div class="panel vacio">Keine Benachrichtigungen.</div>'; return; }
  html += "<table>" + lista.map((n) => '<tr><td style="width:14px">' + (n.leida ? "" : '<span role="img" aria-label="ungelesen" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--enlace)"></span>') +
    '</td><td><div style="' + (n.leida ? "" : "font-weight:600") + '">' + enlace(n.url, n.asunto) + "</div>" +
    (n.extracto ? '<div class="sub" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">' + esc(n.extracto) + "</div>" : "") +
    '</td><td class="num sub">' + esc(hace(n.fecha)) + "</td></tr>").join("") + "</table>";
  raiz.innerHTML = html;
}
`;

/** Meine Gruppen: Karten pro Kurs mit den Mitgliedern. */
const GRUPOS = `
function pintar() {
  const cs = datos.cursos;
  let html = '<div class="cabecera"><div><h1>Meine Gruppen</h1><div class="sub">' + cs.reduce((s, c) => s + c.grupos.length, 0) + " Gruppen in " + cs.length + " Kursen</div></div></div>";
  if (!cs.length) { raiz.innerHTML = html + '<div class="panel vacio">Du gehörst in deinen Kursen zu keiner Gruppe.</div>'; return; }
  for (const c of cs) {
    html += "<h2>" + esc(c.curso) + '</h2><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:6px">';
    html += c.grupos.map((g) => '<div class="panel"><div style="font-weight:600;margin-bottom:4px">' + esc(g.nombre) + ' <span class="sub">· ' + g.integrantes.length + "</span></div>" +
      g.integrantes.map((u) => '<div class="fila" style="margin:2px 0">' + avatar(u.nombre) + "<span" + (u.tu ? ' style="font-weight:700"' : "") + ">" + esc(u.nombre) + (u.tu ? " (du)" : "") + "</span></div>").join("") + "</div>").join("");
    html += "</div>" + (c.otros?.length ? '<div class="sub" style="margin-top:4px">Außerdem: ' + c.otros.map(esc).join(", ") + "</div>" : "");
  }
  raiz.innerHTML = html;
}
`;

/** Vorschau einer preparar_*-Aktion: zeigt nur an; bestätigt wird immer im Chat. */
const PREVIA = `
const CLASE = { bloqueo: "peligro", aviso: "aviso", lista: "" };
function pintar() {
  const d = datos;
  let html = '<div class="cabecera"><div><div class="etiqueta">Vorschau · noch ist nichts passiert</div><h1>' + esc(d.titulo ?? "Vorbereitete Aktion") + "</h1></div></div>";
  if (d.filas.length) html += "<table>" + d.filas.map(([k, v]) => '<tr><th style="width:30%;border-bottom:1px solid var(--borde);font-weight:600;vertical-align:top">' + esc(k) + '</th><td>' + rico(v) + "</td></tr>").join("") + "</table>";
  for (const b of d.bloques) {
    const c = CLASE[b.tipo];
    html += '<div class="panel" style="margin-top:8px;' + (c ? "background:var(--" + c + ");color:var(--" + c + "-fuerte)" : "") + '">' +
      (b.titulo ? '<div style="font-weight:700">' + (b.tipo === "bloqueo" ? "⛔ " : b.tipo === "aviso" ? "⚠ " : "") + esc(b.titulo) + "</div>" : "") +
      (b.items.length ? '<ul style="margin:4px 0 0;padding-left:18px">' + b.items.map((i) => "<li>" + esc(i) + "</li>").join("") + "</ul>" : "") + "</div>";
  }
  if (d.notas.length) html += '<div class="panel texto" style="margin-top:8px;background:var(--aviso);color:var(--aviso-fuerte)">⚠ ' + d.notas.map(esc).join("\\n") + "</div>";
  html += '<div class="panel" style="margin-top:8px;' + (d.listo ? "background:var(--info)" : "") + '">' + (d.listo
    ? "✋ Damit es ausgeführt wird, <b>bestätige es im Chat</b>. Bis dahin ändert sich in Moodle nichts."
    : "Diese Aktion lässt sich nicht bestätigen.") + "</div>";
  raiz.innerHTML = html;
}
`;

/** Meine Dateien: nach Ordner, mit Suche und Sortierung. */
const ARCHIVOS = `
const ICONO = { pdf: "📕", doc: "📘", docx: "📘", odt: "📘", xls: "📗", xlsx: "📗", ods: "📗", csv: "📗", ppt: "📙", pptx: "📙", odp: "📙",
  png: "🖼", jpg: "🖼", jpeg: "🖼", gif: "🖼", webp: "🖼", zip: "🗜", rar: "🗜", "7z": "🗜", mp4: "🎬", mp3: "🎵", txt: "📄", md: "📄" };
let busqueda = "", orden = "fecha";
const ext = (n) => (String(n).match(/\\.([^.]+)$/)?.[1] ?? "").toLowerCase();
function peso(b) { return b < 1024 ? b + " B" : b < 1048576 ? Math.ceil(b / 1024) + " KB" : (b / 1048576).toLocaleString("de", { maximumFractionDigits: 1 }) + " MB"; }
function accion(a, v) { if (a === "orden") { orden = v; pintarLista(); pintarChips(); } }
function alEscribir(el) { if (el.id === "buscar") { busqueda = el.value.toLowerCase(); pintarLista(); } }
function pintarChips() {
  document.getElementById("chips").innerHTML = [["fecha", "Neueste"], ["nombre", "Name"], ["tamano", "Größe"]]
    .map(([v, t]) => '<button data-accion="orden" data-valor="' + v + '" aria-pressed="' + (orden === v) + '">' + t + "</button>").join("");
}
function pintar() {
  const fs = datos.archivos;
  raiz.innerHTML = '<div class="cabecera"><div><h1>Meine Dateien</h1><div class="sub">' + fs.length + " Dateien · " + peso(fs.reduce((s, f) => s + f.tamano, 0)) + "</div></div>" +
    boton(datos.url, "In Moodle verwalten") + "</div>" +
    (fs.length ? '<div class="fila" style="flex-wrap:wrap;justify-content:space-between;margin-bottom:6px"><input type="search" id="buscar" placeholder="Datei suchen" aria-label="Datei suchen"><div class="chips" id="chips"></div></div>' : "") +
    '<div id="lista"></div><p class="sub">Um eine Datei in einer Aufgabe abzugeben, sag es dem Assistenten im Chat: Er zeigt dir eine Vorschau, bevor etwas passiert.</p>';
  if (!fs.length) { document.getElementById("lista").innerHTML = '<div class="panel vacio">Du hast keine eigenen Dateien. Hochladen kannst du sie über die Moodle-App (Menü → Dateien) oder mit „In Moodle verwalten“.</div>'; return; }
  pintarChips();
  pintarLista();
}
function pintarLista() {
  const lista = datos.archivos.filter((f) => !busqueda || (f.carpeta + f.nombre).toLowerCase().includes(busqueda));
  const cmp = { fecha: (a, b) => (b.fecha ?? 0) - (a.fecha ?? 0), nombre: (a, b) => a.nombre.localeCompare(b.nombre, "de"), tamano: (a, b) => b.tamano - a.tamano }[orden];
  const carpetas = [...new Set(lista.map((f) => f.carpeta))].sort((a, b) => a.localeCompare(b, "de"));
  let html = "";
  for (const c of carpetas) {
    if (carpetas.length > 1 || c !== "/") html += "<h2>📁 " + esc(c === "/" ? "Hauptordner" : c.replace(/^\\/|\\/$/g, "")) + "</h2>";
    html += "<table>" + lista.filter((f) => f.carpeta === c).sort(cmp).map((f) => '<tr><td style="width:26px;text-align:center" aria-hidden="true">' + (ICONO[ext(f.nombre)] ?? "📄") + "</td><td>" +
      enlace(f.url, f.nombre) + '</td><td class="num sub" style="width:76px">' + peso(f.tamano) + '</td><td class="num sub ancho" style="width:100px">' + (f.fecha ? esc(hace(f.fecha)) : "") + "</td></tr>").join("") + "</table>";
  }
  document.getElementById("lista").innerHTML = html || '<div class="panel vacio">Keine Treffer.</div>';
}
`;

/** Ergebnis von confirmar: was getan wurde und der Link, um es in Moodle zu prüfen. */
const RESULTADO = `
function pintar() {
  const d = datos;
  raiz.innerHTML = '<div class="panel" style="background:var(--exito);color:var(--exito-fuerte)"><div class="fila" style="justify-content:space-between;flex-wrap:wrap">' +
    '<div><h1>✔ ' + esc(d.titulo) + "</h1>" + (d.nombre ? '<div style="opacity:.85">' + esc(d.nombre) + "</div>" : "") + "</div>" +
    boton(d.enlace, esc(d.boton ?? "In Moodle ansehen"), true) + "</div></div>" +
    (d.detalle?.length > 1 ? '<div class="sub texto" style="margin-top:6px">' + d.detalle.slice(1).map(esc).join("\\n") + "</div>" : "") +
    (d.enlace ? "" : '<p class="sub">Moodle hat für diese Aktion keinen direkten Link geliefert.</p>');
}
`;

function pagina(titulo, codigo) {
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titulo}</title>
<style>${ESTILOS}</style>
</head>
<body>
<main id="raiz" aria-live="polite"><div class="vacio">Wird geladen …</div></main>
<script type="module">
${bibliotecaApp()}
${COMUN}
${codigo}
</script>
</body>
</html>`;
}

const PAGINAS = {
  vencimientos: ["Zeitleiste", VENCIMIENTOS],
  notas: ["Notenübersicht", NOTAS],
  cursos: ["Meine Kurse", CURSOS],
  calendario: ["Kalender", CALENDARIO],
  participantes: ["Teilnehmer/innen", PARTICIPANTES],
  calificaciones: ["Bewertungen", CALIFICACIONES],
  tarea: ["Aufgabe", TAREA],
  asistencia: ["Anwesenheit", ASISTENCIA],
  inicio: ["Deine Woche", INICIO],
  atrasados: ["Überfällige Arbeiten", ATRASADOS],
  curso: ["Kurs", CURSO],
  mensajes: ["Mitteilungen", MENSAJES],
  conversacion: ["Unterhaltung", CONVERSACION],
  anuncios: ["Ankündigungen", ANUNCIOS],
  discusion: ["Diskussion", DISCUSION],
  notificaciones: ["Benachrichtigungen", NOTIFICACIONES],
  grupos: ["Meine Gruppen", GRUPOS],
  previa: ["Vorschau", PREVIA],
  archivos: ["Meine Dateien", ARCHIVOS],
  resultado: ["Aktion erledigt", RESULTADO],
};

/** HTML eines Widgets. Nur die gemeinsame Bibliothek bleibt im Arbeitsspeicher, nicht 20 fertige Seiten mit je einer Kopie davon. */
export function htmlWidget(clave) {
  return pagina(...PAGINAS[clave]);
}

/** Registriert die ui://-Ressourcen der Widgets auf einem MCP-Server. */
export function registrarWidgets(servidor) {
  for (const [clave, uri] of Object.entries(UI)) {
    registerAppResource(servidor, `widget-${clave}`, uri, { description: `Widget: ${PAGINAS[clave][0]}` }, async () => ({
      contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: htmlWidget(clave), _meta: { ui: { csp: {}, prefersBorder: true } } }],
    }));
  }
}
