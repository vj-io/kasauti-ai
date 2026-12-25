// Broken and hostile input ends in a clear ExtractError or in correct text, never in a hang or a crash.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, openSync, ftruncateSync, closeSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { deflateSync } from "node:zlib";
import { extractBytes, ExtractError, MAX_FILE_BYTES } from "../dist/index.js";
import { loadSources } from "../dist/node.js";
import { docx, documentXml, p, pdf, pdfObjects, table, xlsx, zip } from "./make.mjs";

const MB = 1024 * 1024;
const good = docx(p("Good text."));

/** Processor time since `start`, so that a busy machine does not fail the time limits. */
function seconds(start) {
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1e6;
}

/** The file is refused with this message, as an ExtractError that names it, within ten seconds. */
async function refused(name, data, message, limit = 10) {
  const start = process.cpuUsage();
  await assert.rejects(extractBytes(name, data), (e) => {
    assert.ok(e instanceof ExtractError, `${e.name}: ${e.message}`);
    assert.ok(e.message.startsWith(`${name}: `));
    assert.match(e.message, message);
    return true;
  });
  assert.ok(seconds(start) < limit, `took more than ${limit} seconds`);
}

test("zip: truncated, damaged, encrypted, ZIP64, duplicate and unknown entries", async () => {
  assert.deepEqual((await extractBytes("a.docx", good)).segments, ["Good text."]); // the control for every case below
  for (const keep of [4, 100, good.length / 2 | 0, good.length - 1]) await refused("a.docx", good.slice(0, keep), /damaged or incomplete/);
  await refused("a.docx", docx(p("x"), [], { crc: 1 }), /damaged/);
  await refused("a.docx", docx(p("x"), [], { flags: 1 }), /encrypted/);
  await refused("a.docx", docx(p("x"), [], { method: 14 }), /compression method/);
  await refused("a.docx", docx(p("x"), [], { size: 0xffffffff }), /ZIP64/);
  const zip64 = good.slice();
  zip64.set([0xff, 0xff], zip64.length - 12);
  await refused("a.docx", zip64, /ZIP64/);
  await refused("a.docx", docx(p("x"), [["word/document.xml", documentXml(p("other"))]]), /two parts named "word\/document\.xml"/);
});

test("zip bombs stop at the limit while they unpack", async () => {
  const big = Buffer.alloc(210 * MB, 0x20);
  await refused("honest.docx", docx(p("x"), [["word/header1.xml", big, { crc: 0 }]]), /more than 200 MB/);
  // This one declares 1,000 bytes. Reading it to the end would take 210 MB more memory.
  const liar = docx(p("x"), [["word/header1.xml", big, { size: 1000, crc: 0 }]]);
  const before = process.memoryUsage().arrayBuffers;
  await refused("liar.docx", liar, /damaged/);
  assert.ok(process.memoryUsage().arrayBuffers - before < 50 * MB);
});

test("a small file that repeats its text is refused before the text is built", async () => {
  const long = "ab ".repeat(700_000), strings = [`<t>${long}</t>`], use = '<c t="s"><v>0</v></c>';
  const rows = (row, n) => xlsx(row.repeat(n), { strings });
  assert.equal((await extractBytes("few.xlsx", rows(`<row>${use}</row>`, 2))).coverage, 1); // the control: the same text, used twice
  await refused("rows.xlsx", rows(`<row>${use}</row>`, 30), /more than 50 million characters/);
  // Seen only by the coverage guard, and only by the reader.
  await refused("same.xlsx", rows('<row r="1"><c r="A1" t="s"><v>0</v></c></row>', 30), /more than 50 million characters/);
  await refused("cdata.xlsx", rows('<row><c t="s"><v><![CDATA[0]]></v></c></row>', 30), /more than 50 million characters/);
  await refused("title.xlsx", xlsx("<row><c><v>1</v></c></row>".repeat(30), { title: long }), /more than 50 million characters/);
  await refused("titles.xlsx", xlsx("<row><c><v><![CDATA[1]]></v></c></row>".repeat(30), { title: long }), /more than 50 million characters/);
  const other = (cell) => `<y:row xmlns:y="other"><y:c${cell}</y:v></y:c></y:row>`; // cells that the reader leaves out
  await refused("other.xlsx", rows(other(' t="s"><y:v>0'), 30), /more than 50 million characters/);
  await refused("others.xlsx", xlsx(other("><y:v>1").repeat(30), { title: long }), /more than 50 million characters/);
  const nest = (xml, depth) => `${"<w:tbl><w:tr><w:tc>".repeat(depth)}${xml}${"</w:tc></w:tr></w:tbl>".repeat(depth)}`;
  await refused("nested.docx", docx(nest(p(long), 30)), /more than 50 million characters/);
  await refused("cells.docx", docx(nest("<w:tc/>".repeat(700_000), 80)), /more than 50 million characters/); // no text, but every row lists every cell in it
});

test("files at the limits fit in 1.5 GB of memory", () => {
  const script = `
    import { extractBytes } from "../dist/index.js";
    import { docx, xlsx } from "./make.mjs";
    const say = (r) => console.log(r.segments?.length ?? r.message);
    const nest = (xml, depth) => "<w:tbl><w:tr><w:tc>".repeat(depth) + xml + "</w:tc></w:tr></w:tbl>".repeat(depth);
    say(await extractBytes("a.xlsx", xlsx('<row><c t="s"><v>0</v></c></row>'.repeat(25), { strings: ["<t>" + "ab ".repeat(690_000) + "</t>"] })));
    say(await extractBytes("a.docx", docx(nest("<w:p/>".repeat(2_000_000), 80))).catch((e) => e));`;
  const { stdout, stderr } = spawnSync(process.execPath, ["--max-old-space-size=1500", "--input-type=module", "-e", script], { cwd: new URL(".", import.meta.url), encoding: "utf8" });
  assert.match(stdout, /^25\na\.docx: The file expands to more than 50 million characters/, stderr.slice(-2000));
});

test("a small file with very many tags is refused before they are read", async () => {
  for (const [name, file, tag] of [["cells.xlsx", xlsx, "<c/>"], ["paragraphs.docx", docx, "<w:p/>"]]) {
    await refused(name, file(tag.repeat(10_000_001)), /more than 10 million XML tags/);
  }
  assert.deepEqual((await extractBytes("a.xlsx", xlsx(`<row>${"<c/>".repeat(1_000_000)}<c><v>7</v></c></row>`))).segments, ["[S] 7"]);
});

test("entry names are never used as paths", async () => {
  const names = ["../../evil.txt", "/etc/passwd", "word/../../up.xml", "C:\\evil.txt", "__proto__", "word/header1.xml/../../x"];
  const r = await extractBytes("a.docx", docx(p("Good text."), names.map((n) => [n, "x"])));
  assert.deepEqual(r.segments, ["Good text."]);
  assert.ok(!readdirSync(".").includes("evil.txt"));
});

test("not the format that the name says", async () => {
  await refused("a.docx", Buffer.from("plain text"), /not a \.docx or \.xlsx file/);
  await refused("a.docx", Buffer.from("d0cf11e0a1b11ae1000000000000", "hex"), /password-protected or in the old/);
  await refused("a.docx", xlsx("<row><c><v>1</v></c></row>"), /no Word document/);
  await refused("a.xlsx", good, /no workbook/);
  await refused("a.docx", zip([["x.txt", "x"]]), /no Word document/);
  await refused("a.pdf", Buffer.from("plain text"), /damaged or is not a PDF/);
  await refused("a.eml", Buffer.from("\n\n"), /not an email/);
  await refused("a.doc", good, /not supported. Convert it to one of: \.docx/);
});

test("empty files", async () => {
  const r = await extractBytes("a.txt", new Uint8Array());
  assert.deepEqual([r.segments, r.coverage, r.warnings], [[], 1, ["a.txt: The file holds no text."]]);
  for (const name of ["a.docx", "a.xlsx", "a.pdf", "a.eml"]) await refused(name, new Uint8Array(), /./);
});

test("xml: depth, document types, entities and broken markup", async () => {
  await refused("deep.docx", docx("<w:r>".repeat(10_000) + "</w:r>".repeat(10_000)), /more than 256 levels deep/);
  let nested = p("core");
  for (let i = 0; i < 60; i++) nested = table([nested]);
  assert.equal((await extractBytes("nested.docx", docx(nested))).segments.length, 60);
  const lol = `<!DOCTYPE lolz [<!ENTITY a "ha">${"bcdefghij".split("").map((c, i) => `<!ENTITY ${c} "${`&${"abcdefghi"[i]};`.repeat(10)}">`).join("")}]>`;
  await refused("laughs.docx", docx(lol + documentXml(p("&j;")).replace(/^<\?xml.*?\?>/, "")), /document type definition/);
  await refused("file.docx", docx(`<!DOCTYPE x [<!ENTITY f SYSTEM "file:///etc/passwd">]>${documentXml(p("&f;")).replace(/^<\?xml.*?\?>/, "")}`), /document type definition/);
  await refused("a.docx", docx(p("&nbsp;")), /"&nbsp;", which is not one of the five/);
  await refused("a.docx", docx(p("&#0;")), /not one of the five/);
  for (const bad of ["<w:p><w:r></w:p></w:r>", "<w:p>", "</w:p>", "<w:p", '<w:p a="', "<!-- open", "<![CDATA[ open", "< w:p/>"]) await refused("a.docx", docx(documentXml(bad)), /damaged or incomplete/);
  await refused("a.docx", docx(`<?xml version="1.0"?>${documentXml(p("x")).slice(38)}<extra/>`), /damaged/);
  await refused("a.docx", zip([["word/document.xml", Buffer.concat([Buffer.from("<a>"), Buffer.from([0xff, 0xfe, 0xff]), Buffer.from("</a>")])]]), /not valid UTF-8/);
  const utf16 = Buffer.from(`\ufeff${documentXml(p("sixteen")).replace("UTF-8", "UTF-16")}`, "utf16le");
  assert.deepEqual((await extractBytes("a.docx", zip([["word/document.xml", utf16]]))).segments, ["sixteen"]);
});

test("xlsx: references that lead nowhere", async () => {
  await refused("a.xlsx", xlsx('<row><c t="s"><v>9</v></c></row>'), /shared text 9, which does not exist/);
  await refused("a.xlsx", xlsx("<row><c><v>abc</v></c></row>"), /number cell holds "abc"/);
  await refused("a.xlsx", xlsx('<row><c r="?1"><v>1</v></c></row>'), /not a cell reference/);
  // Ranges that cover the whole sheet, over and over. Only existing cells are visited.
  const after = `<mergeCells>${'<mergeCell ref="A1:XFD1048576"/>'.repeat(20_000)}</mergeCells>`;
  const start = process.cpuUsage();
  assert.deepEqual((await extractBytes("a.xlsx", xlsx('<row r="1"><c r="A1"><v>1</v></c></row>', { after }))).segments, ["[S] 1"]);
  assert.ok(seconds(start) < 5);
});

test("input made to be slow is read or refused in seconds", async () => {
  const n = 2 * MB;
  const any = async (name, data) => {
    const start = process.cpuUsage();
    await extractBytes(name, data).catch((e) => assert.ok(e instanceof ExtractError, e.stack));
    assert.ok(seconds(start) < 15, `${name} took ${seconds(start)} s`);
  };
  await any("spaces.txt", Buffer.from(`a${" ".repeat(n)}b.${" ".repeat(n)}c`));
  await any("lines.txt", Buffer.from("a\n".repeat(n)));
  await any("attribute.docx", docx(`<w:p ${"a".repeat(n)}>`));
  await any("amp.docx", docx(p("&".repeat(n))));
  await any("cells.xlsx", xlsx("<!-- " + "<c>".repeat(n / 3) + " -->"));
  await any("style.eml", Buffer.from(`Content-Type: text/html\n\n${"<style".repeat(n / 6)}`));
  await any("words.eml", Buffer.from(`Subject: ${"=?a?q?".repeat(n / 6)}\n\nx`));
  await any("quotes.eml", Buffer.from(`To: ${'"\\'.repeat(n / 2)}\n\nx`));
  await any("parts.eml", Buffer.from(`Content-Type: multipart/mixed; boundary="b"\n\n${"--b\n\n".repeat(n / 5)}`));
  await any("overlap.pdf", Buffer.from(`%PDF-1.4\n${"stream\nx\x01".repeat(n / 9)}`, "latin1"));
  await any("streams.pdf", Buffer.from(`%PDF-1.4\n${"stream\n".repeat(n / 7)}`));
  // One object with very many streams, and one list of page content that names another list again and again.
  const page = (contents, fifth) => pdfObjects(["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Count 1/Kids[4 0 R]>>", "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>",
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F 3 0 R>>>>/Contents ${contents}>>`, fifth, `<</Length ${show("Good").length}>>stream\n${show("Good")}\nendstream`]);
  const tiny = `stream\n${deflateSync("x").toString("latin1")}\nendstream\n`;
  await any("objects.pdf", page("6 0 R", Buffer.from(`<<>>${tiny.repeat(n / tiny.length)}`, "latin1")));
  await any("contents.pdf", page(`[${"5 0 R ".repeat(10_000)}]`, `[${"6 0 R ".repeat(10_000)}]`));
  // 500 pages that share one long object, as their resources and the drawings named there, and as their list of content.
  const each = (count, f) => Array.from({ length: count }, (_, i) => f(i)).join(" "), draw = each(200, (i) => `/A${i} Do`);
  for (const [name, keys, shared] of [["resources", "/Resources 3 0 R/Contents 504 0 R", `<</XObject<<${each(40_000, (i) => `/A${i} 3 0 R`)}>>>>`], ["list", "/Contents 3 0 R", `[${"1 1 1 ".repeat(80_000)}]`]]) {
    await any(`${name}.pdf`, pdfObjects(["<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Count 500/Kids[${each(500, (i) => `${4 + i} 0 R`)}]>>`, shared,
      ...Array(500).fill(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]${keys}>>`), `<</Length ${draw.length}>>stream\n${draw}\nendstream`]));
  }
  await refused("lines.txt", Buffer.from("a\n".repeat(200_001)), /more than 200,000 segments/);
  let email = "Content-Type: text/plain\n\nx";
  for (let i = 0; i < 30; i++) email = `Content-Type: multipart/mixed; boundary="b${i}"\n\n--b${i}\n${email}\n--b${i}--\n`;
  await refused("deep.eml", Buffer.from(email), /more than 20 levels deep/);
});

const show = (s) => `BT /F 12 Tf 72 700 Td (${s}) Tj ET`;

test("pdf: text, scans, damage, passwords, bombs and unread fonts", async () => {
  const flate = { filter: "/Filter/FlateDecode", pack: deflateSync };
  const r = await extractBytes("a.pdf", pdf([show("First page"), "", show("Third page")], flate));
  assert.deepEqual(r.segments, ["First page", "Third page"]);
  assert.deepEqual(r.warnings, ["a.pdf: Pages without text: 2. If they are scans, run text recognition (OCR) on them."]);
  await refused("a.pdf", pdf([show("x")]).slice(0, 60), /damaged|no text/);
  await refused("locked.pdf", pdf([show("x")], { trailer: `/ID[<00><00>]/Encrypt<</Filter/Standard/V 1/R 2/Length 40/P -4/O<${"11".repeat(32)}>/U<${"22".repeat(32)}>>>` }), /password-protected/);
  const bomb = Buffer.alloc(210 * MB, 0x20).toString("latin1");
  await refused("bomb.pdf", pdf([bomb], flate), /unpacks to more than 200 MB/);
  await refused("twice.pdf", pdf([bomb], { filter: "/Filter[/FlateDecode/FlateDecode]", pack: (b) => deflateSync(deflateSync(b)) }), /unpacks to more than 200 MB/);
  const japanese = Buffer.from(pdf([show("x")])).toString("latin1").replace("<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>",
    "<</Type/Font/Subtype/Type0/BaseFont/Ryumin/Encoding/90ms-RKSJ-H/DescendantFonts[<</Type/Font/Subtype/CIDFontType0/BaseFont/Ryumin/CIDSystemInfo<</Registry(Adobe)/Ordering(Japan1)/Supplement 2>>/DW 1000/FontDescriptor<</Type/FontDescriptor/FontName/Ryumin/Flags 4/FontBBox[0 0 1000 1000]/ItalicAngle 0/Ascent 800/Descent -200/CapHeight 700/StemV 80>>>>]>>");
  await refused("japanese.pdf", Buffer.from(japanese, "latin1"), /font encodings that cannot be read here \(90ms-RKSJ-H/);
});

test("pdf: a small file that draws the same content again and again, or very much text, is refused", async () => {
  // One small stream that every page draws again. Most of it is a comment, which costs little to read.
  const packed = (dict, content) => { const s = deflateSync(Buffer.from(content, "latin1")); return Buffer.concat([Buffer.from(`<<${dict}/Length ${s.length}/Filter/FlateDecode>>stream\n`), s, Buffer.from("\nendstream")]); };
  /** Object 4 is the page, named `pages` times, and 5 its content. */
  const paged = (pages, content, { contents = "5 0 R", resources = "", font = "", more = [] } = {}) => pdfObjects(["<</Type/Catalog/Pages 2 0 R>>",
    `<</Type/Pages/Count ${pages}/Kids[${"4 0 R ".repeat(pages)}]>>`, `<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding${font}>>`,
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F 3 0 R>>${resources}>>/Contents ${contents}>>`, packed("", content), ...more]);
  const shared = (pages, contents, more) => paged(pages, `${show("Shared")}\n%${"x".repeat(10 * MB)}`, { contents, more });
  assert.deepEqual((await extractBytes("shared.pdf", shared(2))).segments, ["Shared", "Shared"]);
  await refused("shared.pdf", shared(11), /draws more than 100 MB of page content/);
  await refused("array.pdf", shared(6, "[5 0 R 5 0 R]"), /draws more than 100 MB of page content/);
  await refused("indirect.pdf", shared(6, "6 0 R", ["[5 0 R 5 0 R]"]), /draws more than 100 MB of page content/);
  // Two versions of object 6, one right after the other. The later one counts.
  const versions = [packed("", "q Q"), Buffer.from("\nendobj\n6 0 obj\n"), packed("", "%".repeat(10 * MB))];
  await refused("versions.pdf", paged(11, "", { contents: "6 0 R", more: [Buffer.concat(versions)] }), /draws more than 100 MB of page content/);
  const replaced = [packed("", "q Q"), Buffer.from("\nendobj\n7 0 obj\n"), packed("", "%".repeat(10 * MB))]; // an old version of object 7
  assert.equal((await extractBytes("replaced.pdf", paged(11, "", { contents: "7 0 R", more: [Buffer.concat(replaced), packed("", show("Later"))] }))).segments.join(), "Later,".repeat(11).slice(0, -1));
  // The word "stream" in the dictionary, and a second small stream after the real one, do not hide what is drawn.
  const big = `${show("Shared")}\n%${"x".repeat(10 * MB)}`;
  await refused("word.pdf", paged(11, "", { contents: "6 0 R", more: [packed("/K(stream)", big)] }), /draws more than 100 MB of page content/);
  await refused("second.pdf", paged(11, "", { contents: "6 0 R", more: [Buffer.concat([packed("", big), Buffer.from("\nstream\nq Q\nendstream")])] }), /draws more than 100 MB of page content/);
  // The page object inside an object stream, as most programs write it. The plain one with its number is older.
  const inner = "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents[5 0 R 5 0 R]>>";
  await refused("packed.pdf", shared(6, "5 0 R", [packed(`/Type/ObjStm/N 2/First 8`, `4 0 9 ${inner.length} ${inner}<<>>`)]), /draws more than 100 MB of page content/);

  // Forms that draw forms: ten on each level, or one that draws itself.
  const forms = (levels) => {
    const id = (level, i) => 6 + level * 10 + i, ten = Array.from({ length: 10 }, (_, i) => i), draw = ten.map((i) => `/X${i} Do `).join("");
    const resources = (level) => (level < levels ? `/XObject<<${ten.map((i) => `/X${i} ${id(level, i)} 0 R`).join("")}>>` : "");
    return paged(1, `${show("Page")} ${draw}`, { resources: resources(0), more: Array.from({ length: levels }, (_, level) =>
      ten.map(() => packed(`/Type/XObject/Subtype/Form/BBox[0 0 9 9]/Resources<<${resources(level + 1)}>>`, level + 1 < levels ? draw : "q Q"))).flat() });
  };
  assert.deepEqual((await extractBytes("forms.pdf", forms(2))).segments, ["Page"]);
  await refused("forms.pdf", forms(9), /draws more than 100 MB of page content/);
  await refused("self.pdf", paged(1, `${show("Page")} /A Do`, { resources: "/XObject<</A 6 0 R>>", more: [packed("/Type/XObject/Subtype/Form/BBox[0 0 9 9]/Resources<</XObject<</A 6 0 R>>>>", "/A Do")] }), /draws more than 100 MB of page content/);

  await refused("items.pdf", paged(1, `BT /F 12 Tf 72 700 Td ${"(a) Tj 0 1 Td (b) Tj 0 -1 Td ".repeat(260_000)}ET`), /more than 500,000 separate pieces of text/, 40);
  await refused("pages.pdf", paged(5001, show("x")), /more than 5,000 pages/);
  // One byte that stands for many letters. The longest text is refused by the JavaScript engine first.
  const letters = (n, each) => paged(1, `BT /F 0.01 Tf 72 700 Td (${"a".repeat(n)}) Tj ET`, { font: "/ToUnicode 6 0 R",
    more: [packed("", `begincmap 1 begincodespacerange <00> <ff> endcodespacerange 1 beginbfchar <61> <${"0041".repeat(each)}> endbfchar endcmap`)] });
  assert.equal((await extractBytes("letters.pdf", letters(3, 1000))).segments.join("").length, 3000);
  await refused("letters.pdf", letters(60_000, 1000), /more than 50 million characters/, 40);
  await refused("letters.pdf", letters(60_000, 10_000), /more than 50 million characters/);
});

test("pdf: files whose objects are encrypted, packed or not found are read, and what they draw is not guessed", async () => {
  // Written by LibreOffice with printing forbidden: it opens without a password, but its streams are encrypted.
  const encrypted = readFileSync(new URL("fixtures/encrypted.pdf", import.meta.url));
  assert.ok(encrypted.includes("/Encrypt"));
  assert.deepEqual((await extractBytes("encrypted.pdf", encrypted)).segments, ["The borrower shall pay 8.65% interest.", "The rent is 24,000 a month from 1 April 2026."]);

  // The page tree, page and font stand only in an object stream, and the cross-reference table is a stream too.
  const packed = (pages, content) => {
    const inner = ["<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Count ${pages}/Kids[${"4 0 R ".repeat(pages)}]>>`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>",
      "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F 3 0 R>>>>/Contents 5 0 R>>"];
    const places = inner.map((_, i) => `${i + 1} ${inner.slice(0, i).join(" ").length}`).join(" ") + " ";
    let file = Buffer.from("%PDF-1.5\n");
    const at = [], add = (id, dict, data) => { const z = deflateSync(data); at.push(file.length); file = Buffer.concat([file, Buffer.from(`${id} 0 obj\n<<${dict}/Filter/FlateDecode/Length ${z.length}>>stream\n`), z, Buffer.from("\nendstream\nendobj\n")]); };
    add(5, "", Buffer.from(content));
    add(6, `/Type/ObjStm/N 4/First ${places.length}`, Buffer.from(places + inner.join(" ")));
    const entry = (type, n, last) => [type, n >> 16, (n >> 8) & 255, n & 255, last];
    add(7, "/Type/XRef/Size 8/W[1 3 1]/Root 1 0 R", Buffer.from([entry(0, 0, 255), ...inner.map((_, i) => entry(2, 6, i)), ...[...at, file.length].map((n) => entry(1, n, 0))].flat()));
    return Buffer.concat([file, Buffer.from(`startxref\n${at[2]}\n%%EOF\n`)]);
  };
  assert.deepEqual((await extractBytes("packed.pdf", packed(2, show("Packed")))).segments, ["Packed", "Packed"]);
  await refused("packed.pdf", packed(11, `${show("Packed")}\n%${"x".repeat(10 * MB)}`), /draws more than 100 MB of page content/);

  // PDF counts a zero byte as white space and the scan does not, so the scan finds no object here at all.
  const hidden = Buffer.from(Buffer.from(pdf([show("Hidden"), show("again")])).toString("latin1").replace(/(\d) 0 obj/g, "$1\x000\x00obj"), "latin1");
  assert.ok(!/\d\s+\d+\s+obj/.test(hidden.toString("latin1")));
  assert.deepEqual((await extractBytes("hidden.pdf", hidden)).segments, ["Hidden", "again"]);
});

test("a file over 50 MB is refused before it is read", async () => {
  await refused("big.txt", new Uint8Array(MAX_FILE_BYTES + 1), /larger than 50 MB/);
});

test("folders: names, order, and what was skipped or unreadable", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "kasauti-extract-")), dir = join(root, "docs");
  t.after(() => rmSync(root, { recursive: true }));
  mkdirSync(join(dir, "sub"), { recursive: true });
  mkdirSync(join(dir, ".git"));
  const file = (name, data) => writeFileSync(join(dir, name), data);
  await assert.rejects(loadSources(dir), /No source file could be read\. Supported types: \.docx/);
  file("bad.docx", "not a zip");
  await assert.rejects(loadSources(dir), /No source file could be read\. bad\.docx: This is not a \.docx/);

  file("b.txt", "Bee"); file("sub/a.md", "Ay"); file("..x.txt", "hidden"); file("~$b.docx", "lock"); file("logo.png", "png"); file(".git/config.txt", "x"); file("scan.pdf", readFileSync(new URL("fixtures/image-only.pdf", import.meta.url)));
  const huge = openSync(join(dir, "huge.txt"), "w");
  ftruncateSync(huge, 51 * MB);
  closeSync(huge);
  symlinkSync("nowhere", join(dir, "broken.txt"));
  symlinkSync("..", join(dir, "sub", "loop"));
  symlinkSync("b.txt", join(dir, "same.txt"));

  const r = await loadSources(dir);
  assert.deepEqual(r.sources, { "b.txt": ["Bee"], "same.txt": ["Bee"], "sub/a.md": ["Ay"] });
  assert.deepEqual(Object.keys(r.sources), ["b.txt", "same.txt", "sub/a.md"]);
  assert.deepEqual(r.files["b.txt"], { sha256: createHash("sha256").update("Bee").digest("hex"), bytes: 3 });
  const skipped = Object.fromEntries(r.skipped.map((s) => [s.name, s]));
  assert.deepEqual(r.skipped.filter((s) => s.unreadable).map((s) => s.name), ["bad.docx", "broken.txt", "huge.txt", "scan.pdf"]);
  assert.deepEqual(r.skipped.filter((s) => !s.unreadable).map((s) => s.name), ["..x.txt", ".git", "logo.png", "sub/loop", "~$b.docx"]);
  assert.match(skipped["bad.docx"].reason, /^bad\.docx: This is not a \.docx/);
  assert.match(skipped["huge.txt"].reason, /larger than 50 MB/);
  assert.match(skipped["scan.pdf"].reason, /only images/);
  assert.match(skipped["logo.png"].reason, /not supported/);

  writeFileSync(join(root, "secret.txt"), "outside");
  symlinkSync(join(root, "secret.txt"), join(dir, "link.txt"));
  await assert.rejects(loadSources(dir), (e) => e instanceof ExtractError && /^link\.txt: This is a link to a place outside the folder/.test(e.message));
  await assert.rejects(loadSources(join(root, "missing")), (e) => e instanceof ExtractError && /cannot be read \(ENOENT\)/.test(e.message));
});

test("folders: names that macOS stores with separate accents are given in the short form (NFC)", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kasauti-extract-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const long = "Mu\u0308ller", short = "M\u00fcller";
  mkdirSync(join(dir, long));
  for (const [name, text] of [[`${long}/${long}-Vertrag.txt`, "Eins"], [`${long}.docx`, "not a zip"], [`${long}.png`, "png"], ["Mz.txt", "Zwei"]]) writeFileSync(join(dir, name), text);
  assert.ok(readdirSync(dir).includes(`${long}.docx`)); // the disk kept the long form
  const r = await loadSources(dir);
  assert.deepEqual(r.sources, { "Mz.txt": ["Zwei"], [`${short}/${short}-Vertrag.txt`]: ["Eins"] });
  for (const names of [Object.keys(r.sources), Object.keys(r.files)]) assert.deepEqual(names, ["Mz.txt", `${short}/${short}-Vertrag.txt`]); // in the order of the short form
  assert.deepEqual(Object.keys(r.paths), Object.keys(r.sources));
  assert.ok(r.paths[`${short}/${short}-Vertrag.txt`].endsWith(`${long}/${long}-Vertrag.txt`)); // as the disk spells it
  assert.deepEqual(r.skipped.map((s) => s.name), [`${short}.docx`, `${short}.png`]);
  assert.ok(r.skipped[0].reason.startsWith(`${short}.docx: `));
  const empty = await extractBytes(`${long}.txt`, new Uint8Array());
  assert.deepEqual([empty.name, empty.warnings], [`${short}.txt`, [`${short}.txt: The file holds no text.`]]);
  await refused(`${short}.docx`, Buffer.from("x"), /not a \.docx/);

  // Linux can hold both forms side by side. macOS cannot, so the folder listing says so here.
  const { readdir } = fs;
  t.after(() => { fs.readdir = readdir; syncBuiltinESMExports(); });
  fs.readdir = async () => [`${short}.txt`, `${long}.txt`].map((name) => ({ name, isDirectory: () => false }));
  syncBuiltinESMExports();
  for (const name of [long, short]) writeFileSync(join(dir, `${name}.txt`), "Drei");
  const both = await loadSources(dir);
  assert.deepEqual(both.sources, { [`${short}.txt`]: ["Drei"] });
  assert.deepEqual(both.skipped.map((s) => [s.name, s.unreadable]), [[`${short}.txt`, true]]);
  assert.match(both.skipped[0].reason, /same name.*Rename one/);
});
