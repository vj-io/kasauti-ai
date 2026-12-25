// Every format, in CI, without the source documents behind golden/. Expected values follow reference/extract.py:
// the email cases were printed by Python itself (fixtures/make-email-cases.py). The docx and xlsx ones are derived by
// hand from the reference and the source of openpyxl 3.1.5, because no golden workbook holds a number, date or merge.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extractBytes, ExtractError } from "../dist/index.js";
import { docx, documentXml, p, part, table, xlsx } from "./make.mjs";

const fixture = (name) => readFileSync(new URL(`fixtures/${name}`, import.meta.url));
const segments = async (name, data) => (await extractBytes(name, data)).segments;
const cell = (ref, value, attrs = "") => `<c r="${ref}"${attrs}><v>${value}</v></c>`;

test("docx: paragraphs, tables and nested tables in reading order", async () => {
  assert.deepEqual(await segments("a.docx", docx(
    p(" One ") + p("  ") + table(["A", " ", "B"], ["", ""], [p("x") + p("") + p("y"), "z"]) + p("a &amp; b &#8212; c &#x20AC;"))),
  ["One", "A | B", "x  y | z", "a & b — c €"]);
  // As in the reference, the outer row holds the nested text, then the nested cells, and the nested rows follow.
  assert.deepEqual(await segments("a.docx", docx(table(["A", p("B") + table(["1", "2"], ["3", "4"])]))),
    ["A | B 1 2 3 4 | 1 | 2 | 3 | 4", "1 | 2", "3 | 4"]);
});

test("docx: a file written by LibreOffice", async () => {
  assert.deepEqual(await segments("a.docx", fixture("libreoffice.docx")), ["Term sheet", "The Commitment is $94,000,000\u00a0in total.",
    "Outer A | Outer B Inner 1 Inner 2 | Inner 1 | Inner 2", "Inner 1 | Inner 2", "Wide cell", "Last line."]);
});

test("docx: content controls, text boxes, split runs and other prefixes are read; deletions and field codes are not", async () => {
  const run = (s) => `<w:r><w:t>${s}</w:t></w:r>`;
  const r = await extractBytes("a.docx", docx(
    `<w:sdt><w:sdtPr/><w:sdtContent>${p("Contents")}${table(["in", "control"])}</w:sdtContent></w:sdt>` +
    `<w:p>${run("$94,")}<w:ins>${run("000,000")}</w:ins><w:del><w:r><w:delText>95</w:delText></w:r></w:del><w:r><w:instrText>PAGE</w:instrText></w:r></w:p>` +
    `<w:p>${run("before")}<w:r><w:pict><w:txbxContent>${p("boxed")}</w:txbxContent></w:pict></w:r>${run("after")}</w:p>`));
  assert.deepEqual(r.segments, ["Contents", "in | control", "$94,000,000", "beforeboxedafter"]);
  assert.equal(r.coverage, 1);
  assert.deepEqual(r.warnings, ["a.docx: Not read: tracked deletions. A fact found only there will look unsupported."]);
  const renamed = documentXml(p("same")).replaceAll("w:", "ns0:").replace("xmlns:w=", "xmlns:ns0=");
  assert.match(renamed, /<ns0:body>/);
  assert.deepEqual(await segments("a.docx", docx(renamed)), ["same"]);
});

test("docx: unread headers, footnotes and comments are named; empty ones are not", async () => {
  const extra = [["word/header1.xml", part("hdr", p("Draft"))], ["word/header2.xml", part("hdr", p(" "))], ["word/footer1.xml", part("ftr", p(""))],
    ["word/footnotes.xml", part("footnotes", p("See Schedule 2"))], ["word/comments.xml", part("comments", p("Check"))]];
  assert.deepEqual((await extractBytes("a.docx", docx(p("x"), extra))).warnings,
    ["a.docx: Not read: headers, footnotes, comments. A fact found only there will look unsupported."]);
});

test("coverage guard: a table the reader skips fails the file", async () => {
  const text = p("The Borrower shall repay the Loan in full on the Maturity Date.");
  const rows = table(["Term Loan B", "$75,000,000"], ["Revolver", "$19,000,000"]);
  // The same table, under a namespace the reader does not know: well-formed, visible in the raw text, never read.
  const foreign = rows.replaceAll("w:", "x:").replace("<x:tbl>", '<x:tbl xmlns:x="urn:other">');
  await assert.rejects(extractBytes("loan.docx", docx(text + foreign)), (e) => {
    assert.ok(e instanceof ExtractError);
    assert.equal(e.file, "loan.docx");
    assert.match(e.message, /^loan\.docx: Only \d\d\.\d% of the file's text could be read/);
    return true;
  });
  const control = await extractBytes("loan.docx", docx(text + rows));
  assert.equal(control.coverage, 1);
  assert.equal(control.segments.length, 3);
  // Repeated text must not hide the loss: nested tables make the segments hold more characters than the file does.
  const nested = table([p("Term Loan B Revolver $75,000,000 $19,000,000") + table([p("q") + table(["Term Loan B Revolver $75,000,000 $19,000,000"])])]);
  await assert.rejects(extractBytes("a.docx", docx(nested + foreign.replace("Term Loan B", "Swingline facility"))), /Only \d/);
  // A small loss passes, with a warning.
  const small = await extractBytes("a.docx", docx(p("word ".repeat(400)) + '<x:t xmlns:x="urn:other">12345678</x:t>'));
  assert.ok(small.coverage < 1 && small.coverage >= 0.98);
  assert.match(small.warnings[0], /99\.\d% of the file's text was read/);
});

test("xlsx: values print as the reference prints them", async () => {
  const values = [["5", "5"], ["005", "5"], ["-3", "-3"], ["12345678901234567890", "12345678901234567890"], ["4.25", "4.25"], ["5.0", "5.0"], ["0.1", "0.1"],
    ["94000000", "94000000"], ["9.4E7", "94000000.0"], ["1E-005", "1e-05"], ["0.0001", "0.0001"], ["1e16", "1e+16"], ["1234567890123456.7", "1234567890123456.8"],
    ["1.5e300", "1.5e+300"], ["0.30000000000000004", "0.30000000000000004"]];
  assert.deepEqual(await segments("a.xlsx", xlsx(values.map(([v], i) => `<row r="${i + 1}">${cell(`A${i + 1}`, v)}</row>`).join(""))), values.map(([, s]) => `[S] ${s}`));
  assert.deepEqual(await segments("a.xlsx", xlsx(
    `<row r="1">${cell("A1", 1, ' t="b"')}${cell("B1", 0, ' t="b"')}${cell("C1", "#DIV/0!", ' t="e"')}${cell("D1", " text ", ' t="str"')}${cell("E1", 1, ' t="s"')}` +
    '<c r="F1" t="inlineStr"><is><r><t>in</t></r><r><t>line</t></r><rPh><t>no</t></rPh></is></c></row>',
    { strings: ["<t>zero</t>", "<r><t>rich </t></r><r><t>text</t></r><rPh><t>no</t></rPh>"] })), ["[S] True | False | #DIV/0! | text | rich text | inline"]);
});

test("xlsx: dates, times and durations", async () => {
  const formats = ["yyyy-mm-dd", "h:mm", "[h]:mm:ss", "0.00%", '#,##0 "days"', "[Red]0.0", "\\d0"];
  const cases = [["45757", 1, "2025-04-10 00:00:00"], ["45757.5", 1, "2025-04-10 12:00:00"], ["45757.39583333333", 1, "2025-04-10 09:30:00"], ["0.25", 2, "06:00:00"],
    ["0.250005", 2, "06:00:00.432000"], ["1.26041666666667", 3, "1 day, 6:15:00"], ["2.5", 3, "2 days, 12:00:00"], ["0.5", 3, "12:00:00"], ["-0.5", 3, "-1 day, 12:00:00"],
    ["1", 1, "1900-01-01 00:00:00"], ["60", 1, "1900-02-28 00:00:00"], ["61", 1, "1900-03-01 00:00:00"], ["9999999", 1, "#VALUE!"],
    ["0.0425", 4, "0.0425 (4.25%)"], ["30", 5, "30 (30 days)"], ["1.5", 6, "1.5"], ["7", 7, "7 (d7)"]];
  const rows = cases.map(([v, s], i) => `<row r="${i + 1}">${cell(`A${i + 1}`, v, ` s="${s}"`)}</row>`).join("");
  assert.deepEqual(await segments("a.xlsx", xlsx(rows, { formats })), cases.map(([, , s]) => `[S] ${s}`));
  assert.deepEqual(await segments("a.xlsx", xlsx(`<row>${cell("A1", 0, ' s="1"')}${cell("B1", 1, ' s="1"')}</row>`, { formats, date1904: true })), ["[S] 00:00:00 | 1904-01-02 00:00:00"]);
  assert.deepEqual(await segments("a.xlsx", xlsx(`<row>${cell("A1", "2025-04-10", ' t="d"')}${cell("B1", "2025-04-10T09:30:00.250Z", ' t="d"')}${cell("C1", "09:30:00", ' t="d"')}</row>`)),
    ["[S] 2025-04-10 | 2025-04-10 09:30:00.250000 | 09:30:00"]);
});

test("xlsx: a number is given as it is stored and, when that differs, as the cell shows it", async () => {
  const cases = [
    // Built-in formats, by number.
    ["0.185", 9, "0.185 (19%)"], ["0.185", 10, "0.185 (18.50%)"], ["1234.5678", 1, "1234.5678 (1235)"], ["1234.5678", 2, "1234.5678 (1234.57)"],
    ["1234.5678", 3, "1234.5678 (1,235)"], ["1234.5678", 4, "1234.5678 (1,234.57)"], ["-1234.5678", 37, "-1234.5678 (1,235)"], ["-1234.5678", 38, "-1234.5678 (1,235)"],
    ["-1234.5678", 39, "-1234.5678 (1,234.57)"], ["1234.5678", 40, "1234.5678 (1,234.57)"], ["-1234.5678", 44, "-1234.5678 (1,234.57)"],
    // Percent, decimals and thousands separators.
    ["0.185", "0.0%", "0.185 (18.5%)"], ["0.0865", "0.00%", "0.0865 (8.65%)"], ["-0.185", "0.0%", "-0.185 (-18.5%)"], ["1.5E-05", "0.000%", "1.5e-05 (0.002%)"], ["12.5", "0.0\\%", "12.5 (12.5%)"],
    ["1234567.891", "#,##0.00", "1234567.891 (1,234,567.89)"], ["999.999", "#,##0.00", "999.999 (1,000.00)"], ["0.5", "#.##", "0.5"], ["0.256", "#.##", "0.256 (0.26)"], ["1.2", "0.0#%", "1.2 (120.0%)"],
    ["42", "0000", "42"], ["42", '"INV-"0000', "42 (INV-0042)"], ["0.4", "#", "0.4"], ["1250000", '0.0,,"M"', "1250000 (1.3M)"], ["1250000", "#,##0,", "1250000 (1,250)"], ["1", "0.00%%", "1 (10000.00%%)"],
    // The same number says nothing new, but a unit does.
    ["94000000", "#,##0", "94000000"], ["1234.5", "#,##0.00", "1234.5"], ["1234.5", '"₹"#,##0.00', "1234.5 (₹1,234.50)"], ["1234.5", "[$₹-4009] #,##0.00", "1234.5 (₹ 1,234.50)"], ["5", "$0", "5 ($5)"],
    ["1234.5", '_("$"* #,##0.00_);_("$"* \\(#,##0.00\\);_("$"* "-"??_);_(@_)', "1234.5 ($1,234.50)"], ["0", '_("$"* #,##0.00_);_("$"* \\(#,##0.00\\);_("$"* "-"??_);_(@_)', "0"],
    // The section for the sign.
    ["1234.5678", "#,##0.00;[Red](#,##0.00)", "1234.5678 (1,234.57)"], ["-1234.5678", "#,##0.00;[Red](#,##0.00)", "-1234.5678 (1,234.57)"], ["-5", '0" cr";0" dr"', "-5 (5 dr)"], ["0", '0.0;-0.0;"nil "0', "0 (nil 0)"], ["-5", '"$"0;;', "-5"],
    // Halves are rounded as Excel shows them: up, from the 15 digits that it keeps. Most of these are stored as a little less than a half.
    ["1.005", "0.00", "1.005 (1.01)"], ["2.675", "0.00", "2.675 (2.68)"], ["1.115", "0.00", "1.115 (1.12)"], ["0.285", "0%", "0.285 (29%)"], ["2.5", "0", "2.5 (3)"], ["-2.5", "0", "-2.5 (-3)"], ["0.125", "0.00", "0.125 (0.13)"],
    ["1.0049", "0.00", "1.0049 (1.00)"], ["0.30000000000000004", "0.00", "0.30000000000000004 (0.30)"],
    // What is not understood stays as it is stored.
    ...["# ?/?", "0.00E+00", "[<1]0.0%;0", "0.0%;[<1]0;0", "[Red][>=1]0.00;0", "General", '"x"', "@", "000-00-0000", "0.0 x", "[Pink]0.0%", "0.0%x", "0".repeat(51), `0${" ".repeat(255)}`].map((f) => ["0.185", f, "0.185"])];
  const file = xlsx(cases.map(([v], i) => `<row r="${i + 1}">${cell(`A${i + 1}`, v, ` s="${i + 1}"`)}</row>`).join(""), { formats: cases.map(([, f]) => f) });
  const r = await extractBytes("a.xlsx", file);
  assert.deepEqual(r.segments.map((s, i) => [cases[i][1], s]), cases.map(([, f, s]) => [f, `[S] ${s}`]));
  assert.equal(r.coverage, 1);
});

test("xlsx: order, missing references and merged cells", async () => {
  assert.deepEqual(await segments("a.xlsx", xlsx("<row><c><v>7</v></c><c><v>8</v></c></row><row/><row><c><v>9</v></c></row>")), ["[S] 7 | 8", "[S] 9"]);
  // Cells stored out of order come out by row and column. (Long, because the coverage guard compares in file order.)
  const [a, b, c] = ["a", "b", "c"].map((x) => `${x} `.repeat(900).trim());
  assert.deepEqual(await segments("a.xlsx", xlsx(`<row r="3">${cell("B3", b, ' t="str"')}${cell("A3", a, ' t="str"')}</row><row r="1">${cell("A1", c, ' t="str"')}</row>`)),
    [`[S] ${c}`, `[S] ${a} | ${b}`]);
  // Only the top left cell of a merged range is read, as in the reference. What the others hold counts as lost text.
  const long = "all amounts below are in thousands of dollars ".repeat(40).trim();
  const merged = await extractBytes("a.xlsx", xlsx(
    `<row r="1">${cell("A1", long, ' t="str"')}${cell("C1", 5)}</row><row r="2">${cell("A2", "Fee", ' t="str"')}${cell("B2", 3)}</row>`,
    { after: '<mergeCells><mergeCell ref="A1:C1"/><mergeCell ref="A2:A9"/></mergeCells>' }));
  assert.deepEqual(merged.segments, [`[S] ${long}`, "[S] Fee | 3"]);
  assert.match(merged.warnings[0], /% of the file's text was read/);
  await assert.rejects(extractBytes("a.xlsx", xlsx(`<row r="1">${cell("A1", 1)}${cell("B1", "hidden under the merge", ' t="str"')}</row>`,
    { after: '<mergeCells><mergeCell ref="A1:B1"/></mergeCells>' })), /Only \d/);
});

test("xlsx: a file written by LibreOffice, and what is not read", async () => {
  const r = await extractBytes("a.xlsx", fixture("libreoffice.xlsx"));
  assert.deepEqual(r.segments, ["[Terms & dates] Commitment | 94000000 | 4.25 | 0.0425 (4.25%)", "[Terms & dates] Closing | 2025-04-10 00:00:00 | 1 day, 6:15:00 | 1",
    "[Terms & dates] Merged heading | 188000000", "[Terms & dates] Closing | 1e-05 | #DIV/0! | noted"]);
  assert.deepEqual(r.warnings, ["a.xlsx: Not read: comments. A fact found only there will look unsupported."]);
  assert.match((await extractBytes("a.xlsx", xlsx('<row><c><v>1</v></c><c><f>A1*2</f><v/></c><c t="str"><f>""</f><v></v></c></row>'))).warnings[0],
    /Formula cells without a saved result: 1\./);
});

test("eml: the same lines as Python's email package", async () => {
  const { python, cases } = JSON.parse(fixture("email-cases.json").toString("utf8"));
  // Malformed input that Python shortens or reorders. This reader keeps the text.
  const kept = {
    "To: not an address": "To: not an address", "To: Foo [Ext] <a@b.c>": 'To: "Foo [Ext]" <a@b.c>', "To: A.B. Corp, Inc. <x@y.z>": 'To: A.B. Corp, "Inc." <x@y.z>',
    "To: mailto:a@b.c": "To: mailto:a@b.c", "To: Foo@Bar <a@b.c>": 'To: "Foo@Bar" <a@b.c>', "no headers": "just some text",
  };
  let same = 0;
  for (const { name, message, lines } of cases) {
    const got = await segments("m.eml", Buffer.from(message, "latin1"));
    if (kept[name]) { assert.equal(got[0], kept[name]); assert.notDeepEqual(got, lines); continue; }
    assert.deepEqual(got, lines, name);
    same++;
  }
  assert.equal(python, "3.14.7");
  assert.equal(same, 52);
});

test("eml: HTML bodies become text, and unread attachments and addresses are named", async () => {
  const mail = (head, body) => Buffer.from(`From: a@b.c\n${head}\n\n${body}`);
  assert.deepEqual(await segments("m.eml", mail("Content-Type: text/html; charset=utf-8",
    "<html><head><title>T</title><style>p{width:600px}</style></head><body><p>Fee: <b>$5&nbsp;m</b></p><!-- 700 --><table><tr><td>A</td><td>B</td></tr></table>1 < 2<br>end &#8212; &amp;c</body></html>")),
  ["From: a@b.c", "Fee: $5\u00a0m", "A  B", "1 < 2", "end — &c"]);
  const boundary = 'Content-Type: multipart/mixed; boundary="q"';
  assert.deepEqual((await extractBytes("m.eml", mail(boundary, '--q\n\nhello\n--q\nContent-Type: application/pdf; name="x.pdf"\n\nzz\n--q--\n'))).warnings,
    ["m.eml: Attachments not read: x.pdf. Save them next to the email as files of their own."]);
  assert.match((await extractBytes("m.eml", Buffer.from("Cc: A <a@b.c>; B <b@b.c>\n\nx"))).warnings[0], /Some addresses in the Cc line were not read/);
  await assert.rejects(extractBytes("m.eml", mail("Content-Type: text/plain; charset=klingon", "x")), /character set "klingon"/);
});

test("txt and md: line ends, byte order marks and invalid bytes", async () => {
  const want = ["One", "Größe 5 €", "three"];
  const text = "One\n\n  Größe 5 €  \nthree\n";
  const utf16 = Buffer.from(`\ufeff${text}`, "utf16le");
  for (const [name, data] of Object.entries({
    lf: Buffer.from(text), crlf: Buffer.from(text.replaceAll("\n", "\r\n")), cr: Buffer.from(text.replaceAll("\n", "\r")),
    "utf-8 with mark": Buffer.from(`\ufeff${text}`), "utf-16 little endian": utf16, "utf-16 big endian": Buffer.from(utf16).swap16(),
  })) {
    const r = await extractBytes("notes.md", data);
    assert.deepEqual(r.segments, want, name);
    assert.deepEqual(r.warnings, [], name);
  }
  const bad = await extractBytes("a.txt", Buffer.from([0x61, 0xff, 0x62, 0x0a, 0x63]));
  assert.deepEqual(bad.segments, ["a\ufffdb", "c"]);
  assert.match(bad.warnings[0], /not valid UTF-8/);
  await assert.rejects(extractBytes("a.txt", Buffer.from("text", "utf16le")), /not a plain text file/);
});

test("pdf: one line per text line, pages in order, the caller's bytes untouched", async () => {
  const data = fixture("chromium.pdf"), before = Buffer.from(data);
  const r = await extractBytes("a.pdf", data);
  assert.deepEqual(r.segments, ["Term Sheet", "The Commitment is $94,000,000 at SOFR + 4.25% per annum.", "Facility Amount", "Term Loan B $75,000,000",
    "Revolver $19,000,000", "Schedule 6.01 — final officer’s certificate, dated March 12, 2025."]);
  assert.ok(before.equals(data) && data.length === r.bytes);
  await assert.rejects(extractBytes("scan.pdf", fixture("image-only.pdf")), /scan\.pdf: The PDF holds no text, only images\. Run text recognition/);
});
