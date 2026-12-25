// Builds small docx and xlsx files in memory, and broken ones for the hostile tests.
import { deflateRawSync } from "node:zlib";

const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = (b) => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };

/** entries: [name, content, overrides?]; overrides may set method, flags, size (declared) and crc. */
export function zip(entries) {
  const files = [], directory = [];
  let offset = 0;
  for (const [name, content, o = {}] of entries) {
    const data = Buffer.from(content), n = Buffer.from(name), method = o.method ?? 8;
    const packed = method === 8 ? deflateRawSync(data) : data;
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); common.writeUInt16LE(o.flags ?? 0, 2); common.writeUInt16LE(method, 4);
    common.writeUInt32LE(o.crc ?? crc32(data), 10); common.writeUInt32LE(packed.length, 14); common.writeUInt32LE(o.size ?? data.length, 18);
    common.writeUInt16LE(n.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04"), common, n, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.concat([Buffer.from("PK\x01\x02"), Buffer.from([20, 0]), common, tail, n]));
    files.push(local);
    offset += local.length;
  }
  const dir = Buffer.concat(directory), end = Buffer.alloc(18);
  end.writeUInt16LE(entries.length, 4); end.writeUInt16LE(entries.length, 6);
  end.writeUInt32LE(dir.length, 8); end.writeUInt32LE(offset, 12);
  return new Uint8Array(Buffer.concat([...files, dir, Buffer.from("PK\x05\x06"), end]));
}

const rels = (list) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) =>
  `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`).join("")}</Relationships>`;
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

export const p = (text) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
export const table = (...rows) => `<w:tbl>${rows.map((r) => `<w:tr>${r.map((c) => `<w:tc>${c.startsWith("<") ? c : p(c)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
export const documentXml = (body) => `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${body}</w:body></w:document>`;
export const part = (root, body) => `<w:${root} ${W}>${body}</w:${root}>`;
export const docx = (body, extra = [], overrides) => zip([
  ["_rels/.rels", rels([["rId1", "officeDocument", "word/document.xml"]])],
  ["word/document.xml", body.startsWith("<?xml") || body.startsWith("<!") ? body : documentXml(body), overrides], ...extra]);

const X = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
/** One sheet, named `title`. formats: number format codes, or the numbers of built-in ones; a cell with s="1" uses the first one, and so on. */
export const xlsx = (sheetData, { formats = [], strings = [], after = "", date1904 = false, extra = [], title = "S" } = {}) => zip([
  ["_rels/.rels", rels([["rId1", "officeDocument", "xl/workbook.xml"]])],
  ["xl/workbook.xml", `<workbook ${X} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr${date1904 ? ' date1904="1"' : ""}/><sheets><sheet name="${title}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
  ["xl/_rels/workbook.xml.rels", rels([["rId1", "worksheet", "/xl/worksheets/sheet1.xml"], ["rId2", "styles", "styles.xml"], ["rId3", "sharedStrings", "sharedStrings.xml"]])],
  ["xl/worksheets/sheet1.xml", `<worksheet ${X}><sheetData>${sheetData}</sheetData>${after}</worksheet>`],
  ["xl/styles.xml", `<styleSheet ${X}><numFmts>${formats.map((f, i) => (typeof f === "number" ? "" : `<numFmt numFmtId="${200 + i}" formatCode="${f.replaceAll("<", "&lt;").replaceAll('"', "&quot;")}"/>`)).join("")}</numFmts><cellXfs><xf numFmtId="0"/>${formats.map((f, i) => `<xf numFmtId="${typeof f === "number" ? f : 200 + i}"/>`).join("")}</cellXfs></styleSheet>`],
  ["xl/sharedStrings.xml", `<sst ${X}>${strings.map((s) => `<si>${s}</si>`).join("")}</sst>`], ...extra]);

/** A PDF with one page per content stream. */
export function pdf(contents, { filter = "", pack = (b) => b, trailer = "" } = {}) {
  const objects = ["<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Count ${contents.length}/Kids[${contents.map((_, i) => `${4 + 2 * i} 0 R`).join(" ")}]>>`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>"];
  for (const c of contents) {
    const stream = pack(Buffer.from(c, "latin1"));
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F 3 0 R>>>>/Contents ${objects.length + 2} 0 R>>`, Buffer.concat([Buffer.from(`<</Length ${stream.length}${filter}>>stream\n`), stream, Buffer.from("\nendstream")]));
  }
  return pdfObjects(objects, trailer);
}

/** A PDF from its numbered objects. The first is the catalog. */
export function pdfObjects(objects, trailer = "") {
  const out = [Buffer.from("%PDF-1.4\n")], at = [];
  let size = out[0].length;
  objects.forEach((o, i) => { const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(o), Buffer.from("\nendobj\n")]); at.push(size); size += b.length; out.push(b); });
  out.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size ${objects.length + 1}/Root 1 0 R${trailer}>>\nstartxref\n${size}\n%%EOF\n`));
  return new Uint8Array(Buffer.concat(out));
}
