// Broken and hostile input ends in a clear ExtractError or in correct text, never in a hang or a crash.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, openSync, ftruncateSync, closeSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { extractBytes, ExtractError, MAX_FILE_BYTES } from "../dist/index.js";
import { loadSources } from "../dist/node.js";
import { docx, documentXml, p, pdf, table, xlsx, zip } from "./make.mjs";

const MB = 1024 * 1024;
const good = docx(p("Good text."));

/** Processor time since `start`, so that a busy machine does not fail the time limits. */
function seconds(start) {
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1e6;
}

/** The file is refused with this message, as an ExtractError that names it, within ten seconds. */
async function refused(name, data, message) {
  const start = process.cpuUsage();
  await assert.rejects(extractBytes(name, data), (e) => {
    assert.ok(e instanceof ExtractError, `${e.name}: ${e.message}`);
    assert.ok(e.message.startsWith(`${name}: `));
    assert.match(e.message, message);
    return true;
  });
  assert.ok(seconds(start) < 10, "took more than ten seconds");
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
  await refused("lines.txt", Buffer.from("a\n".repeat(200_001)), /more than 200,000 segments/);
  let email = "Content-Type: text/plain\n\nx";
  for (let i = 0; i < 30; i++) email = `Content-Type: multipart/mixed; boundary="b${i}"\n\n--b${i}\n${email}\n--b${i}--\n`;
  await refused("deep.eml", Buffer.from(email), /more than 20 levels deep/);
});

test("pdf: text, scans, damage, passwords, bombs and unread fonts", async () => {
  const show = (s) => `BT /F 12 Tf 72 700 Td (${s}) Tj ET`;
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
