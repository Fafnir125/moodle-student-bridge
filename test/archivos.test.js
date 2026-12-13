// Lectura de archivos: PDF con texto por páginas, PDF escaneado como imágenes, Word en Markdown y
// Excel como tablas. Los archivos de prueba se construyen aquí mismo (sin binarios en el repo).
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync, inflateSync } from "node:zlib";
import { strToU8, zipSync } from "fflate";
import { contenidoArchivo, grisReducido, paginasPorLectura, pngGris, rangoPaginas, tipoArchivo } from "../src/archivos.js";
import { textoOffice } from "../src/moodle.js";

/** PDF mínimo. Cada página es { texto } o { imagen: { ancho, alto } } (gris, ocupa toda la página). */
function pdf(paginas) {
  const objs = [];
  const add = (cuerpo) => objs.push(cuerpo) && objs.length;
  const catalogo = add(null);
  const raiz = add(null);
  const fuente = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const hijos = [];
  for (const p of paginas) {
    let recursos;
    let contenido;
    if (p.imagen) {
      const { ancho, alto } = p.imagen;
      const px = Buffer.alloc(ancho * alto, 255);
      for (let y = 20; y < 40; y++) for (let x = 20; x < ancho - 20; x++) px[y * ancho + x] = 0; // una "línea de texto"
      const datos = deflateSync(px);
      const img = add({ dic: `<< /Type /XObject /Subtype /Image /Width ${ancho} /Height ${alto} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${datos.length} >>`, datos });
      recursos = `<< /XObject << /Im1 ${img} 0 R >> >>`;
      contenido = "q 612 0 0 792 0 0 cm /Im1 Do Q";
    } else {
      recursos = `<< /Font << /F1 ${fuente} 0 R >> >>`;
      contenido = `BT /F1 18 Tf 72 700 Td (${p.texto}) Tj ET`;
    }
    const flujo = add({ dic: `<< /Length ${contenido.length} >>`, datos: Buffer.from(contenido, "latin1") });
    hijos.push(add(`<< /Type /Page /Parent ${raiz} 0 R /MediaBox [0 0 612 792] /Resources ${recursos} /Contents ${flujo} 0 R >>`));
  }
  objs[catalogo - 1] = `<< /Type /Catalog /Pages ${raiz} 0 R >>`;
  objs[raiz - 1] = `<< /Type /Pages /Kids [${hijos.map((h) => `${h} 0 R`).join(" ")}] /Count ${hijos.length} >>`;
  const partes = [Buffer.from("%PDF-1.4\n", "latin1")];
  const offsets = [];
  let largo = partes[0].length;
  objs.forEach((o, i) => {
    offsets.push(largo);
    const b =
      typeof o === "string"
        ? Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, "latin1")
        : Buffer.concat([Buffer.from(`${i + 1} 0 obj\n${o.dic}\nstream\n`, "latin1"), o.datos, Buffer.from("\nendstream\nendobj\n", "latin1")]);
    partes.push(b);
    largo += b.length;
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  partes.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} /Root ${catalogo} 0 R >>\nstartxref\n${largo}\n%%EOF\n`, "latin1"));
  return Buffer.concat(partes);
}

test("Dateityp: der vom Server, wenn er taugt; sonst nach der Endung", () => {
  assert.equal(tipoArchivo("foto.JPG"), "image/jpeg");
  assert.equal(tipoArchivo("guia.html", "application/octet-stream"), "text/html");
  assert.equal(tipoArchivo("x.bin"), "application/octet-stream");
  assert.equal(tipoArchivo("a.txt", "text/plain; charset=utf-8"), "text/plain");
});

test("Seiten pro Aufruf: standardmäßig 5, einstellbar und begrenzt", () => {
  assert.equal(paginasPorLectura({}), 5);
  assert.equal(paginasPorLectura({ MOODLE_PAGINAS_POR_LECTURA: "3" }), 3);
  assert.equal(paginasPorLectura({ MOODLE_PAGINAS_POR_LECTURA: "500" }), 20);
  assert.equal(paginasPorLectura({ MOODLE_PAGINAS_POR_LECTURA: "x" }), 5);
});

test("Seitenbereich", () => {
  assert.deepEqual(rangoPaginas("6-10", 40), { desde: 6, hasta: 10 });
  assert.deepEqual(rangoPaginas("7", 40), { desde: 7, hasta: 7 });
  assert.deepEqual(rangoPaginas("38-", 40), { desde: 38, hasta: 40 });
  assert.deepEqual(rangoPaginas("30-99", 40), { desde: 30, hasta: 40 });
  assert.throws(() => rangoPaginas("41", 40), /hat 40 Seiten/);
  assert.throws(() => rangoPaginas("abc", 40), /Ungültiger/);
});

test("PNG in Graustufen: wird verkleinert und ist ein gültiges PNG", () => {
  const ancho = 3200;
  const alto = 100;
  const rgba = new Uint8Array(ancho * alto * 4).fill(255);
  const r = grisReducido(rgba, ancho, alto, 1600);
  assert.equal(r.ancho, 1600);
  assert.equal(r.alto, 50);
  const png = pngGris(r.gris, r.ancho, r.alto);
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  assert.equal(png.readUInt32BE(16), 1600);
  // IDAT → filas filtradas: (1 byte de filtro + ancho) por fila
  const idat = png.indexOf("IDAT");
  const largo = png.readUInt32BE(idat - 4);
  assert.equal(inflateSync(png.subarray(idat + 4, idat + 4 + largo)).length, (1600 + 1) * 50);
});

test("PDF mit Text: nummerierte Seiten und Bereich", async () => {
  const datos = pdf([{ texto: "Primera pagina" }, { texto: "Segunda pagina" }, { texto: "Tercera pagina" }]);
  const todo = await contenidoArchivo({ datos, nombre: "guia.pdf" });
  assert.match(todo.texto, /PDF mit 3 Seiten · gezeigt 1–3/);
  assert.match(todo.texto, /--- Seite 2 ---\nSegunda pagina/);
  assert.equal(todo.imagenes.length, 0);
  const una = await contenidoArchivo({ datos, nombre: "guia.pdf", paginas: "3" });
  assert.match(una.texto, /gezeigt 3–3/);
  assert.doesNotMatch(una.texto, /Primera/);
});

test("gescanntes PDF: Seiten als Bilder, wenige auf einmal, mit Hinweis zum Weiterlesen", async () => {
  const datos = pdf(Array.from({ length: 4 }, () => ({ imagen: { ancho: 200, alto: 260 } })));
  const r = await contenidoArchivo({ datos, nombre: "escaneado.pdf", porLectura: 3 });
  assert.equal(r.imagenes.length, 3);
  assert.equal(r.imagenes[0].mimeType, "image/png");
  assert.match(r.texto, /Es ist ein gescanntes PDF/);
  assert.match(r.texto, /gezeigt 1–3/);
  assert.match(r.texto, /paginas: „4-4“/);
  const resto = await contenidoArchivo({ datos, nombre: "escaneado.pdf", paginas: "4", porLectura: 3 });
  assert.equal(resto.imagenes.length, 1);
  assert.doesNotMatch(resto.texto, /Es fehlen Seiten/);
});

test("gemischtes PDF: Text als Text und die gescannte Seite als Bild", async () => {
  const datos = pdf([{ texto: "Indice" }, { imagen: { ancho: 200, alto: 260 } }]);
  const r = await contenidoArchivo({ datos, nombre: "mixto.pdf" });
  assert.match(r.texto, /--- Seite 1 ---\nIndice/);
  assert.match(r.texto, /Seite 2 \(gescannt/);
  assert.equal(r.imagenes.length, 1);
});

test("der Seitenbereich gilt nur für PDFs", async () => {
  await assert.rejects(contenidoArchivo({ datos: Buffer.from("hola"), nombre: "a.txt", paginas: "1" }), /nur bei PDFs/);
});

test("Word → Markdown mit Überschrift und Tabelle", async () => {
  const w = (cuerpo) =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${cuerpo}</w:body></w:document>`;
  const p = (t, estilo) => `<w:p>${estilo ? `<w:pPr><w:pStyle w:val="${estilo}"/></w:pPr>` : ""}<w:r><w:t>${t}</w:t></w:r></w:p>`;
  const celda = (t) => `<w:tc>${p(t)}</w:tc>`;
  const tabla = `<w:tbl><w:tr>${celda("Criterio")}${celda("Puntos")}</w:tr><w:tr>${celda("Ortografía")}${celda("2")}</w:tr></w:tbl>`;
  const docx = zipSync({
    "[Content_Types].xml": strToU8(
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ),
    "_rels/.rels": strToU8(
      '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
    "word/document.xml": strToU8(w(`${p("Rúbrica", "Heading1")}${p("Entrega el viernes.")}${tabla}`)),
  });
  const r = await contenidoArchivo({ datos: Buffer.from(docx), nombre: "rubrica.docx" });
  assert.match(r.texto, /Word-Dokument \(Markdown\)/);
  assert.match(r.texto, /# Rúbrica/);
  assert.match(r.texto, /\| Criterio \| Puntos \|\n\| --- \| --- \|\n\| Ortografía \| 2 +\|/);
  assert.match(r.texto, /Entrega el viernes\./);
});

test("Excel → eine Markdown-Tabelle pro Blatt", () => {
  const xlsx = zipSync({
    "xl/workbook.xml": strToU8('<workbook><sheets><sheet name="Notas" sheetId="1"/></sheets></workbook>'),
    "xl/sharedStrings.xml": strToU8("<sst><si><t>Nombre</t></si><si><t>Nota</t></si><si><t>Ana | P</t></si></sst>"),
    "xl/worksheets/sheet1.xml": strToU8(
      '<worksheet><sheetData><row r="1"><c r="B1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="B2" t="s"><v>2</v></c><c r="C2"><v>9.5</v></c></row></sheetData></worksheet>',
    ),
  });
  const r = textoOffice(Buffer.from(xlsx), "notas.xlsx");
  assert.equal(r.tipo, "xlsx");
  assert.equal(r.texto, "## Blatt: Notas\n\n| Nombre | Nota |\n| --- | --- |\n| Ana \\| P | 9.5 |");
});

test("Bilder: kommen unverändert zurück", async () => {
  const r = await contenidoArchivo({ datos: Buffer.from([1, 2, 3]), nombre: "foto.png" });
  assert.equal(r.imagenes[0].mimeType, "image/png");
  assert.equal(r.imagenes[0].data, "AQID");
});

test("PDF: verarbeitet nur die angeforderten Seiten und zählt gescannte Seiten richtig", async () => {
  const datos = pdf([...Array.from({ length: 30 }, (_, i) => ({ texto: `Seite Nummer ${i + 1}` })), { imagen: { ancho: 200, alto: 260 } }]);
  const una = await contenidoArchivo({ datos, nombre: "a.pdf", paginas: "17" });
  assert.match(una.texto, /PDF mit 31 Seiten · gezeigt 17–17/);
  assert.match(una.texto, /Seite Nummer 17/);
  assert.doesNotMatch(una.texto, /Seite Nummer 1[68]/);
  const fin = await contenidoArchivo({ datos, nombre: "a.pdf", paginas: "30-" });
  assert.match(fin.texto, /1 gescannte Seite\(n\)/);
  assert.equal(fin.imagenes.length, 1);
});
