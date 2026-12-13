// Liest Moodle-Dateien für den Assistenten (leer_archivo).
//
//  - PDF mit Text: Text nach Seiten, optional mit Bereich („6-10“).
//  - Gescanntes PDF (Seiten ohne Text): Jede Seite wird als Bild zurückgegeben, damit der Assistent sie
//    sehen und lesen kann. Ohne OCR-Bibliotheken: Das Bild der Seite wird in Graustufen umgewandelt,
//    verkleinert und als PNG kodiert. Wenige Seiten pro Aufruf (MOODLE_PAGINAS_POR_LECTURA, Standard 5),
//    um keine unnötigen Token zu verbrauchen.
//  - Word (.docx): Markdown mit Überschriften, Listen und Tabellen (mammoth + turndown).
//  - PowerPoint und Excel: Text je Folie / Markdown-Tabellen je Blatt (moodle.js).
//  - HTML und reiner Text: Text. Bilder: unverändert (wenn sie nicht riesig sind).

import { deflateSync } from "node:zlib";
import { extname } from "node:path";
import "./iteradores.js"; // vor unpdf: Node 20 bringt das globale Iterator nicht mit
import { MoodleError, htmlATexto, textoOffice } from "./moodle.js";
import { MAX_TEXTO, textoPorLectura, trozo } from "./texto.js";

// PDF- und Word-Bibliotheken werden erst geladen, wenn wirklich eine solche Datei gelesen wird: Der Start ist
// schneller und braucht weniger Arbeitsspeicher.
const unpdf = () => import("unpdf");

export const PAGINAS_POR_DEFECTO = 5;
const MAX_PAGINAS_POR_LECTURA = 20;
const MAX_IMAGEN_BYTES = 5_000_000;
const LADO_MAXIMO = 1600; // px: für den Assistenten lesbar, ohne Token zu verschwenden
const MAX_PNG_BYTES = 3_500_000;

const recortar = (t, nota = "") => (t.length > MAX_TEXTO ? `${t.slice(0, MAX_TEXTO)}\n\n[Gekürzt${nota}]` : t);

const TIPOS = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".html": "text/html",
  ".htm": "text/html",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".json": "application/json",
  ".xml": "application/xml",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** MIME-Typ: der vom Server, wenn er brauchbar ist; sonst nach der Dateiendung. */
export function tipoArchivo(nombre = "", tipoServidor = "") {
  const t = String(tipoServidor).split(";")[0].trim().toLowerCase();
  if (t && t !== "application/octet-stream" && t !== "application/force-download") return t;
  return TIPOS[extname(nombre).toLowerCase()] ?? "application/octet-stream";
}

/** Seiten pro Aufruf bei gescannten PDFs (einstellbar). */
export function paginasPorLectura(env = process.env) {
  const n = Number.parseInt(env.MOODLE_PAGINAS_POR_LECTURA ?? "", 10);
  if (!Number.isFinite(n) || n < 1) return PAGINAS_POR_DEFECTO;
  return Math.min(n, MAX_PAGINAS_POR_LECTURA);
}

/** „6-10“, „7“, „3-“ → { desde, hasta } innerhalb von 1..total. */
export function rangoPaginas(texto, total) {
  const m = String(texto ?? "").trim().match(/^(\d+)\s*(?:-\s*(\d*))?$/);
  if (!m) throw new MoodleError(`Ungültiger Seitenbereich: „${texto}“. Nutze zum Beispiel „6-10“ oder „7“.`);
  const desde = Number(m[1]);
  const hasta = m[2] === undefined ? desde : m[2] === "" ? total : Number(m[2]);
  if (desde < 1 || hasta < desde) throw new MoodleError(`Ungültiger Seitenbereich: „${texto}“.`);
  if (desde > total) throw new MoodleError(`Das PDF hat ${total} Seiten; es gibt keine Seite ${desde}.`);
  return { desde, hasta: Math.min(hasta, total) };
}

// ------------------------------------------------------------------ PNG (ohne Abhängigkeiten)

const TABLA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = TABLA_CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function bloquePng(tipo, datos) {
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length);
  const cuerpo = Buffer.concat([Buffer.from(tipo, "latin1"), datos]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(cuerpo));
  return Buffer.concat([largo, cuerpo, crc]);
}

/** Graustufen-Pixel (1 Byte pro Pixel) → PNG. */
export function pngGris(gris, ancho, alto) {
  const filas = Buffer.alloc((ancho + 1) * alto);
  for (let y = 0; y < alto; y++) {
    const o = y * (ancho + 1);
    filas[o] = 2; // Filter „Up“: komprimiert Textseiten deutlich besser
    for (let x = 0; x < ancho; x++) {
      const v = gris[y * ancho + x];
      filas[o + 1 + x] = (v - (y ? gris[(y - 1) * ancho + x] : 0)) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(ancho, 0);
  ihdr.writeUInt32BE(alto, 4);
  ihdr[8] = 8; // Bits pro Kanal
  ihdr[9] = 0; // Graustufen
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloquePng("IHDR", ihdr),
    bloquePng("IDAT", deflateSync(filas, { level: 6 })),
    bloquePng("IEND", Buffer.alloc(0)),
  ]);
}

/** RGBA → verkleinerte Graustufen (blockweiser Mittelwert), sodass die längere Seite höchstens `lado` misst. */
export function grisReducido(rgba, ancho, alto, lado = LADO_MAXIMO) {
  const f = Math.max(1, Math.max(ancho, alto) / lado);
  const w = Math.max(1, Math.round(ancho / f));
  const h = Math.max(1, Math.round(alto / f));
  const salida = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * f);
    const y1 = Math.max(y0 + 1, Math.min(alto, Math.floor((y + 1) * f)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * f);
      const x1 = Math.max(x0 + 1, Math.min(ancho, Math.floor((x + 1) * f)));
      let suma = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * ancho + xx) * 4;
          // Transparentes zählt als weißes Papier.
          const a = rgba[i + 3] / 255;
          suma += (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) * a + 255 * (1 - a);
          n++;
        }
      salida[y * w + x] = Math.round(suma / n);
    }
  }
  return { gris: salida, ancho: w, alto: h };
}

/** Hauptbild einer gescannten Seite → fertiges Graustufen-PNG für den Assistenten oder null. */
async function imagenDePagina(pdf, numero) {
  const { extractImages } = await unpdf();
  const imgs = (await extractImages(pdf, numero)).filter((i) => i.width * i.height >= 10_000);
  if (!imgs.length) return null;
  const img = imgs.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));
  for (const lado of [LADO_MAXIMO, 1200, 900]) {
    const r = grisReducido(img.data, img.width, img.height, lado);
    const png = pngGris(r.gris, r.ancho, r.alto);
    if (png.length <= MAX_PNG_BYTES) return png;
  }
  return null;
}

// ------------------------------------------------------------------ PDF

/** Seiten ohne sichtbaren Text, die von Bildern bedeckt sind: gescannt. */
const esEscaneada = (p) => p.textLength - p.invisibleTextLength < 20 && p.imageCount > 0 && p.imageCoverage > 0.3;

/** Text einer einzelnen Seite. */
async function textoDePagina(pdf, n) {
  const { items } = await (await pdf.getPage(n)).getTextContent();
  return items.filter((i) => i.str != null).map((i) => i.str + (i.hasEOL ? "\n" : "")).join("").trim();
}

/** Ist eine Seite ohne Text gescannt? Prüft nur diese Seite (inspectPages würde das ganze PDF durchgehen). */
async function paginaEscaneada(pdf, n) {
  const { inspectPages } = await unpdf();
  const soloUna = Object.create(pdf, { numPages: { value: 1 }, getPage: { value: () => pdf.getPage(n) } });
  try {
    return esEscaneada((await inspectPages(soloUna)).pages[0]);
  } catch {
    return false; // Ohne Prüfung wird sie als Textseite behandelt.
  }
}

/** Ganzer Text eines PDFs (für die Suche im Inhalt). */
export async function textoPdf(datos) {
  const { extractText } = await unpdf();
  return (await extractText(new Uint8Array(datos), { mergePages: true })).text;
}

/** Text der ersten `max` Seiten, einzeln (für die Fristensuche). */
export async function paginasPdf(datos, max) {
  const { getDocumentProxy } = await unpdf();
  const pdf = await getDocumentProxy(new Uint8Array(datos));
  try {
    const salida = [];
    for (let n = 1; n <= Math.min(pdf.numPages, max); n++) salida.push(await textoDePagina(pdf, n));
    return salida;
  } finally {
    await pdf.loadingTask.destroy();
  }
}

/**
 * Liest ein PDF. Mit `paginas` nur diesen Bereich (bis MAX_TEXTO). Ohne Bereich: nur den Anfang (textoPorLectura),
 * das spart Token. Von gescannten Seiten kommen höchstens `porLectura` als Bilder. Verarbeitet werden nur die Seiten, die auch
 * ausgegeben werden: Aus einem Skript mit 400 Seiten eine einzige zu lesen, geht so fast sofort.
 */
export async function leerPdf(datos, { paginas, porLectura = PAGINAS_POR_DEFECTO } = {}) {
  const { getDocumentProxy } = await unpdf();
  const pdf = await getDocumentProxy(new Uint8Array(datos));
  try {
    return await leerPaginas(pdf, paginas, porLectura);
  } finally {
    await pdf.loadingTask.destroy(); // gibt den Arbeitsspeicher sofort frei
  }
}

async function leerPaginas(pdf, paginas, porLectura) {
  const total = pdf.numPages;
  const r = paginas ? rangoPaginas(paginas, total) : { desde: 1, hasta: total };

  const tope = paginas ? MAX_TEXTO : textoPorLectura();
  const partes = [];
  const imagenes = [];
  let ultima = r.desde - 1;
  let largo = 0;
  let porEscaneo = false;
  let porTexto = false;
  let escaneadas = 0;
  for (let n = r.desde; n <= r.hasta; n++) {
    const t = await textoDePagina(pdf, n);
    if (!t && (await paginaEscaneada(pdf, n))) {
      if (imagenes.length >= porLectura) {
        porEscaneo = true;
        break;
      }
      escaneadas++;
      const png = await imagenDePagina(pdf, n);
      if (png) {
        imagenes.push({ pagina: n, data: png.toString("base64"), mimeType: "image/png" });
        partes.push(`--- Seite ${n} (gescannt: kommt als Bild) ---`);
      } else partes.push(`--- Seite ${n} ---\n(gescannt, aber das Bild ließ sich nicht entnehmen)`);
    } else {
      if (largo + t.length > tope && n > r.desde) {
        porTexto = true;
        break;
      }
      partes.push(`--- Seite ${n} ---\n${t || "(ohne Text)"}`);
      largo += t.length;
    }
    ultima = n;
  }

  const cab = [`PDF mit ${total} Seite${total === 1 ? "" : "n"}${ultima >= r.desde ? ` · gezeigt ${r.desde}–${ultima}` : ""}.`];
  if (escaneadas) cab.push(`${escaneadas === ultima - r.desde + 1 ? "Es ist ein gescanntes PDF" : `${escaneadas} gescannte Seite(n)`}: Diese Seiten kommen als Bilder (max. ${porLectura} pro Aufruf); lies sie direkt selbst.`);
  if (ultima < r.hasta) {
    const siguiente = `${ultima + 1}-${Math.min(r.hasta, ultima + (porEscaneo ? porLectura : 10))}`;
    cab.push(`Es fehlen ${porEscaneo ? "gescannte " : ""}Seiten${porTexto ? " (Textgrenze pro Aufruf)" : ""}. Wenn du sie für die Antwort brauchst, rufe erneut mit paginas: „${siguiente}“ auf${paginas || porEscaneo ? "" : ` (alles Weitere: „${ultima + 1}-“)`}; sonst fordere sie nicht an.`);
  }
  const cuerpo = recortar(partes.join("\n\n"));
  return { texto: `${cab.join("\n")}\n\n${cuerpo}`, imagenes };
}

// ------------------------------------------------------------------ Word

let turndown;
async function htmlAMarkdown(html) {
  if (!turndown) {
    const [{ default: TurndownService }, { gfm }] = await Promise.all([import("turndown"), import("@joplin/turndown-plugin-gfm")]);
    turndown = new TurndownService({ headingStyle: "atx", bulletListMarker: "-", codeBlockStyle: "fenced" });
    turndown.use(gfm);
    turndown.addRule("imagenes", { filter: "img", replacement: (_, n) => `[Bild${n.getAttribute("alt") ? `: ${n.getAttribute("alt")}` : ""}]` });
  }
  return turndown.turndown(html).replace(/\n{3,}/g, "\n\n").trim();
}

/** .docx → Markdown (Überschriften, Listen, Fettdruck und Tabellen). Bilder werden weggelassen (nicht eingebettet). */
export async function docxAMarkdown(datos) {
  const { default: mammoth } = await import("mammoth");
  const { value } = await mammoth.convertToHtml(
    { buffer: Buffer.from(datos) },
    { convertImage: mammoth.images.imgElement(async () => ({ src: "" })) },
  );
  // Word kennzeichnet die Kopfzeile einer Tabelle fast nie: Die erste Zeile dient als Kopfzeile.
  const html = value.replace(/<table>([\s\S]*?)<\/table>/g, (t, cuerpo) =>
    /<th[\s>]/.test(cuerpo) ? t : `<table>${cuerpo.replace(/<tr>([\s\S]*?)<\/tr>/, (_, fila) => `<tr>${fila.replace(/<td>/g, "<th>").replace(/<\/td>/g, "</th>")}</tr>`)}</table>`,
  );
  return htmlAMarkdown(html);
}

// ------------------------------------------------------------------ beliebige Datei

/**
 * Lesbarer Inhalt einer Datei für den Assistenten: { texto, imagenes } oder { soportado: false }.
 * `imagenes` kommt als MCP-Bildblöcke (base64).
 */
export async function contenidoArchivo({ datos, nombre = "", tipo = "", paginas, desde, porLectura = PAGINAS_POR_DEFECTO }) {
  const t = tipoArchivo(nombre, tipo);
  if (t.includes("pdf") || /\.pdf$/i.test(nombre)) {
    if (desde) throw new MoodleError("`desde` funktioniert nicht bei PDFs. Nutze `paginas`.");
    return leerPdf(datos, { paginas, porLectura });
  }
  if (paginas) throw new MoodleError("Der Seitenbereich funktioniert nur bei PDFs.");

  if (/\.docx$/i.test(nombre) || t.includes("wordprocessingml")) {
    try {
      const md = await docxAMarkdown(datos);
      return { texto: md ? `Word-Dokument (Markdown).\n\n${trozo(md, desde)}` : "Word-Dokument ohne auslesbaren Text.", imagenes: [] };
    } catch {
      // Wenn mammoth scheitert, wird unten das einfache Auslesen versucht.
    }
  }
  const office = textoOffice(datos, nombre);
  if (office) return { texto: office.texto ? `Dokument ${office.tipo}.\n\n${trozo(office.texto, desde)}` : `Dokument ${office.tipo} ohne auslesbaren Text.`, imagenes: [] };

  if (t.startsWith("image/")) {
    if (datos.length >= MAX_IMAGEN_BYTES) return { texto: `Bild mit ${(datos.length / 1048576).toFixed(1)} MB: zu groß, um es hier zu zeigen.`, imagenes: [] };
    return { texto: "Bild:", imagenes: [{ data: Buffer.from(datos).toString("base64"), mimeType: t }] };
  }
  if (t.startsWith("text/") || t.includes("json") || t.includes("xml")) {
    const s = Buffer.from(datos).toString("utf8");
    return { texto: trozo(t.includes("html") ? htmlATexto(s) : s, desde), imagenes: [] };
  }
  return { soportado: false };
}
