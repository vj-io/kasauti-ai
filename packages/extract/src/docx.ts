// Word documents. Port of docx_text() in reference/extract.py.
import { textLimit, type Reading } from "./text.js";
import { openZip } from "./zip.js";
import { decodeEntities, parseXml, readXml, relationships } from "./xml.js";

/** Character data that is not document text: tracked deletions, field codes, and drawing positions and sizes. */
const NOT_TEXT = /<(\w+:(?:delText|instrText|delInstrText|posOffset|align|pct\w+|fldData|binData))(?:\s[^>]*)?>[^<]*<\/\1\s*>/g;

/** The part with its tags removed. Independent of the walk below, so that it can show what the walk missed. */
const stripTags = (xml: string) => decodeEntities(xml.replace(NOT_TEXT, "").replace(/<[^>]*>/g, ""));

interface Para { text: string }
interface Cell { paras: Para[] }
interface Row { cells: Cell[] }

/**
 * Body paragraphs give one line each and table rows one line each, cells joined by " | ".
 * As in the reference, a row or cell also holds the text of the tables nested in it, and nested rows follow on their own.
 * Paragraphs and tables inside block-level wrappers (content controls, tables of contents) are read too.
 */
function walk(xml: string): { lines: string[]; hasBody: boolean; deleted: boolean; embedded: boolean } {
  const lines: string[] = [];
  let hasBody = false, inBody = false, deleted = false, embedded = false;
  let block = ""; // the body-level element being read, "w:p" or "w:tbl"
  let blockDepth = 0; // how many elements of that name are open
  let all: Row[] = [];
  const rows: Row[] = [], cells: Cell[] = [], paras: Para[] = [];
  let current = "";

  const charge = textLimit();
  const emit = (line: string) => { if (line.trim()) lines.push(line.trim()); };

  parseXml(xml, {
    open(name) {
      current = name;
      if (name === "w:body") hasBody = inBody = true;
      if (!inBody) return;
      if (name === "w:altChunk") embedded = true;
      if (!block && (name === "w:p" || name === "w:tbl")) { block = name; blockDepth = 0; all = []; }
      if (name === block) blockDepth++;
      if (name === "w:tr" && block === "w:tbl") {
        const row = { cells: [] };
        rows.push(row); all.push(row);
      } else if (name === "w:tc" && block === "w:tbl") {
        const cell = { paras: [] };
        charge(8 * rows.length); // a place in a list takes the memory of eight characters
        for (const r of rows) r.cells.push(cell);
        cells.push(cell);
      } else if (name === "w:p") {
        const para = { text: "" };
        charge(8 * cells.length);
        for (const c of cells) c.paras.push(para);
        paras.push(para);
      }
    },
    text(s) {
      if (current === "w:t") for (const p of paras) p.text += s;
      else if (current === "w:delText" && s.trim()) deleted = true;
    },
    close(name) {
      current = "";
      if (name === "w:body") inBody = false;
      if (!block) return;
      if (name === "w:p") {
        const para = paras.pop()!;
        if (block === "w:p" && blockDepth === 1) emit(para.text);
      } else if (name === "w:tc") cells.pop();
      else if (name === "w:tr") rows.pop();
      if (name === block && --blockDepth === 0) {
        for (const row of all) {
          for (const c of row.cells) for (const p of c.paras) charge(p.text.length + 1); // nested tables repeat the text of the inner ones
          emit(row.cells.map((c) => c.paras.map((p) => p.text.trim()).join(" ").trim()).filter(Boolean).join(" | "));
        }
        all = [];
        block = "";
      }
    },
  });
  return { lines, hasBody, deleted, embedded };
}

export async function readDocx(data: Uint8Array): Promise<Reading> {
  const zip = openZip(data);
  const main = [...(await relationships(zip, "")).values()].find((r) => r.type === "officeDocument")?.target ?? "word/document.xml";
  const xml = await readXml(zip, main) ?? "<none/>";
  const { lines, hasBody, deleted, embedded } = walk(xml);
  if (!hasBody) throw new Error("The file holds no Word document. Open it in Word and save it as .docx.");

  const unread: string[] = [];
  for (const [kind, parts] of [["headers", /^word\/header\d*\.xml$/], ["footers", /^word\/footer\d*\.xml$/], ["footnotes", /^word\/footnotes\.xml$/],
    ["endnotes", /^word\/endnotes\.xml$/], ["comments", /^word\/comments\.xml$/]] as const) {
    for (const name of zip.names.filter((n) => parts.test(n))) {
      if (!unread.includes(kind) && stripTags((await readXml(zip, name))!).trim()) unread.push(kind);
    }
  }
  if (deleted) unread.push("tracked deletions");
  if (embedded) unread.push("embedded files");
  const warnings = unread.length ? [`Not read: ${unread.join(", ")}. A fact found only there will look unsupported.`] : [];
  return { lines, raw: stripTags(xml), warnings };
}
