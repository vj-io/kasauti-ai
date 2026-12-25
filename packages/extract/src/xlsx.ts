// Spreadsheets. Port of xlsx_text() in reference/extract.py, which prints openpyxl's computed values with str().
import { numberFormat } from "./format.js";
import { textLimit, type Reading } from "./text.js";
import { openZip } from "./zip.js";
import { decodeEntities, parseXml, readXml, relationships } from "./xml.js";

const damaged = (what: string) => new Error(`${what} Open the file in Excel and save it again.`);

/** Python's round(): exact halves go to the even number. */
const round = (x: number) => { const r = Math.round(x); return r - x === 0.5 && r % 2 ? r - 1 : r; };
const pad = (n: number, width = 2) => String(n).padStart(width, "0");
/** ".250000" for 250 ms, nothing for 0, as str() prints microseconds. */
const fraction = (ms: number) => (ms ? `.${pad(ms, 3)}000` : "");

/** str(float) */
function pythonFloat(x: number): string {
  if (x !== 0 && (Math.abs(x) < 1e-4 || Math.abs(x) >= 1e16)) return x.toExponential().replace(/e([+-])(\d)$/, "e$10$2");
  return Number.isInteger(x) ? `${x}.0` : String(x);
}

const DAY = 86_400_000;

/** str(from_excel(serial)): a datetime, a time below one day, or a timedelta for formats such as [h]:mm. */
function pythonDate(serial: number, date1904: boolean, duration: boolean): string {
  if (duration) {
    const ms = round(serial * DAY), days = Math.floor(ms / DAY), rest = ms - days * DAY;
    const clock = `${Math.floor(rest / 3_600_000)}:${pad(Math.floor(rest / 60_000) % 60)}:${pad(Math.floor(rest / 1000) % 60)}${fraction(rest % 1000)}`;
    return days ? `${days} day${Math.abs(days) === 1 ? "" : "s"}, ${clock}` : clock;
  }
  let day = Math.floor(serial);
  const ms = round((serial - day) * DAY);
  const at = (t: number) => { const d = new Date(t); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}${fraction(d.getUTCMilliseconds())}`; };
  if (serial >= 0 && serial < 1 && ms < DAY) return at(ms);
  if (serial > 0 && serial < 60 && !date1904) day++; // Excel counts 29 February 1900, which never was
  const t = (date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)) + day * DAY + ms;
  const year = new Date(t).getUTCFullYear();
  if (!(year >= 1 && year <= 9999)) return "#VALUE!";
  return `${new Date(t).toISOString().slice(0, 10)} ${at(t)}`;
}

/** str(from_ISO8601(text)), for cells that store a date as text. */
function isoDate(s: string): string {
  const m = /^(\d{4}-\d\d-\d\d)?T?(?:(\d\d:\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?)?Z?/.exec(s)!;
  const time = m[2] && `${m[2]}:${m[3] ?? "00"}${fraction(Number((m[4] ?? "").padEnd(3, "0")))}`;
  return [m[1], time].filter(Boolean).join(" ") || s;
}

/** Built-in number formats that show a date, a time or (46 only) a duration. The table is the one openpyxl uses. */
const BUILTIN_DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
const isDate = (format: string) => /(?<![_\\])[dmhys]/i.test(format.split(";")[0]!.replace(/"[^"]*"|\[(?!hh?\]|mm?\]|ss?\])[^\]]*\]/g, ""));
const isDuration = (format: string) => /\[(?:hh?|mm?|ss?)\]/i.test(format.split(";")[0]!);

/** How to print a number: as a date, or with what the cell shows beside it. */
type Style = "date" | "duration" | ((n: number) => string | undefined);

function readStyles(xml: string): Style[] {
  const custom = new Map<string, string>(), known = new Map<string, Style>(), out: Style[] = [];
  let inXfs = false;
  parseXml(xml, {
    open(name, attr) {
      if (name === "x:numFmt") custom.set(attr("numFmtId") ?? "", attr("formatCode") ?? "");
      else if (name === "x:cellXfs") inXfs = true;
      else if (name === "x:xf" && inXfs) {
        const id = attr("numFmtId") ?? "0", format = custom.get(id);
        const date = () => (format === undefined ? BUILTIN_DATES.has(Number(id)) : isDate(format));
        if (!known.has(id)) known.set(id, !date() ? numberFormat(id, format) : (format === undefined ? id === "46" : isDuration(format)) ? "duration" : "date");
        out.push(known.get(id)!);
      }
    },
    close(name) { if (name === "x:cellXfs") inXfs = false; },
  });
  return out;
}

function readStrings(xml: string): string[] {
  const out: string[] = [];
  let text = "", phonetic = false, inT = false;
  parseXml(xml, {
    open(name) {
      if (name === "x:si") text = "";
      else if (name === "x:rPh") phonetic = true;
      inT = name === "x:t" && !phonetic;
    },
    text(s) { if (inT) text += s; },
    close(name) {
      inT = false;
      if (name === "x:rPh") phonetic = false;
      else if (name === "x:si") out.push(text.replaceAll("x005F_", "")); // as openpyxl does
    },
  });
  return out;
}

/** "BC12" -> [12, 55] */
function position(ref: string): [row: number, column: number] {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(ref);
  if (!m) throw damaged(`"${ref.slice(0, 20)}" is not a cell reference.`);
  let column = 0;
  for (const c of m[1]!.toUpperCase()) column = column * 26 + c.charCodeAt(0) - 64;
  return [Number(m[2]), column];
}

type Render = (type: string, style: number, value: string) => string;
type Charge = (chars: number) => void;

interface Sheet { rows: Map<number, Map<number, string>>; noValue: number }

function readSheet(xml: string, render: Render, charge: Charge): Sheet {
  const rows: Sheet["rows"] = new Map();
  const merges: string[] = [];
  let row = 0, column = 0, noValue = 0, type = "n", style = 0, value = "", inline = "";
  let hasFormula = false, phonetic = false, reading = "";
  parseXml(xml, {
    open(name, attr) {
      reading = name;
      if (name === "x:row") { row = Number(attr("r") ?? row + 1); column = 0; }
      else if (name === "x:c") {
        const ref = attr("r");
        if (ref) [row, column] = position(ref); else column++;
        type = attr("t") ?? "n"; style = Number(attr("s") ?? 0);
        value = inline = ""; hasFormula = false;
      }
      else if (name === "x:f") hasFormula = true;
      else if (name === "x:rPh") phonetic = true;
      else if (name === "x:mergeCell") merges.push(attr("ref") ?? "");
    },
    text(s) {
      if (reading === "x:v") value += s;
      else if (reading === "x:t" && !phonetic) inline += s;
    },
    close(name) {
      reading = "";
      if (name === "x:rPh") phonetic = false;
      if (name !== "x:c") return;
      if (hasFormula && !value && type !== "str") noValue++; // "str" with no text is a formula whose result is ""
      const shown = type === "inlineStr" ? inline.trim() : value && render(type, style, value).trim();
      charge(shown.length);
      let cells = rows.get(row);
      if (!shown) { cells?.delete(column); return; } // empty cells are not kept: a sheet can hold millions
      if (!cells) rows.set(row, cells = new Map());
      cells.set(column, shown);
    },
  });

  // Excel shows only the top left cell of a merged range; openpyxl drops the others.
  let work = 0;
  for (const ref of merges) {
    const [from, to = from] = ref.split(":") as [string, string?];
    const [r1, c1] = position(from), [r2, c2] = position(to);
    const tall = r2 - r1 >= rows.size;
    for (const r of tall ? [...rows.keys()] : Array.from({ length: r2 - r1 + 1 }, (_, i) => r1 + i)) {
      work++;
      const cells = rows.get(r);
      if (!cells || r < r1 || r > r2) continue;
      for (const c of [...cells.keys()]) {
        work++;
        if (c >= c1 && c <= c2 && (r !== r1 || c !== c1)) cells.delete(c);
      }
    }
    if (work > 50_000_000) throw damaged("The sheet has too many merged ranges to read.");
  }
  return { rows, noValue };
}

/** Every cell value in file order, found by splitting the XML on its tags. Independent of readSheet, for the coverage guard. */
function rawCells(xml: string, title: string, render: Render, charge: Charge): string {
  let out = "", newRow = true;
  const parts = xml.split(/<(?:\w+:)?(row|c)(?=[\s/>])/);
  for (let i = 1; i < parts.length; i += 2) {
    if (parts[i] === "row") { newRow = true; continue; }
    const cell = parts[i + 1]!, end = cell.indexOf(">");
    if (cell[end - 1] === "/") continue;
    const head = cell.slice(0, end), body = cell.slice(end + 1);
    const type = /\bt="(\w+)"/.exec(head)?.[1] ?? "n";
    let shown: string;
    if (type === "inlineStr") {
      const [first, ...rest] = body.split(/<\/(?:\w+:)?is>/)[0]!.split(/<(?:\w+:)?rPh[\s>]/);
      shown = decodeEntities([first!, ...rest.map((s) => s.split(/<\/(?:\w+:)?rPh>/)[1] ?? "")].join("").replace(/<[^>]*>/g, ""));
    } else {
      const value = /<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)</.exec(body)?.[1];
      shown = value ? render(type, Number(/\bs="(\d+)"/.exec(head)?.[1] ?? 0), decodeEntities(value)) : "";
    }
    if (!shown.trim()) continue;
    charge(shown.length + (newRow ? title.length : 0));
    out += newRow ? `[${title}] ${shown} ` : `${shown} `;
    newRow = false;
  }
  return out;
}

export async function readXlsx(data: Uint8Array): Promise<Reading> {
  const zip = openZip(data);
  const main = [...(await relationships(zip, "")).values()].find((r) => r.type === "officeDocument")?.target ?? "xl/workbook.xml";
  const sheets: { title: string; id: string }[] = [];
  let date1904 = false, isWorkbook = false;
  parseXml(await readXml(zip, main) ?? "<none/>", {
    open(name, attr) {
      if (name === "x:workbook") isWorkbook = true;
      else if (name === "x:workbookPr") date1904 = /^(1|true)$/.test(attr("date1904") ?? "");
      else if (name === "x:sheet") sheets.push({ title: attr("name") ?? "", id: attr(":id") ?? "" });
    },
  });
  if (!isWorkbook) throw new Error("The file holds no workbook. Open it in Excel and save it as .xlsx.");

  const related = await relationships(zip, main);
  const part = async (type: string) => {
    const target = [...related.values()].find((r) => r.type === type)?.target;
    return target === undefined ? null : readXml(zip, target);
  };
  const stringsXml = await part("sharedStrings"), stylesXml = await part("styles");
  const strings = stringsXml === null ? [] : readStrings(stringsXml);
  const styles = stylesXml === null ? [] : readStyles(stylesXml);

  const render: Render = (type, style, value) => {
    if (type === "s") {
      const s = strings[Number(value)];
      if (s === undefined) throw damaged(`A cell refers to shared text ${value.slice(0, 20)}, which does not exist.`);
      return s;
    }
    if (type === "b") return Number(value) ? "True" : "False";
    if (type === "d") return isoDate(value);
    if (type !== "n") return value; // "str" is text from a formula, "e" is an error such as #DIV/0!
    const n = Number(value);
    if (!Number.isFinite(n)) throw damaged(`A number cell holds "${value.slice(0, 20)}".`);
    const format = styles[style];
    if (typeof format === "string") return pythonDate(n, date1904, format === "duration");
    // Whole numbers keep their digits: they may be longer than a double can hold.
    const stored = /[.eE]/.test(value) ? pythonFloat(n) : value.trim().replace(/^\+/, "").replace(/^(-?)0+(?=\d)/, "$1");
    // The reference has only the stored value. People read, and answers quote, what the cell shows: "0.185 (18.5%)".
    const shown = format?.(n);
    return shown === undefined ? stored : /^\(.*\)$/s.test(shown) ? `${stored} ${shown}` : `${stored} (${shown})`;
  };

  const lines: string[] = [], unread: string[] = [];
  const charge = textLimit(), chargeRaw = textLimit(); // one for each way of reading, because a file can hide its cells from the other
  let raw = "", noValue = 0;
  for (const { title, id } of sheets) {
    const rel = related.get(id);
    if (rel?.type === "chartsheet") { unread.push(`chart sheet "${title}"`); continue; }
    const xml = rel ? await readXml(zip, rel.target) : null;
    if (xml === null) throw damaged(`The sheet "${title}" is missing from the file.`);
    const sheet = readSheet(xml, render, charge);
    for (const [, cells] of [...sheet.rows].sort((a, b) => a[0] - b[0])) {
      const shown = [...cells].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
      if (!shown.length) continue;
      charge(title.length);
      lines.push(`[${title}] ${shown.join(" | ")}`);
    }
    raw += rawCells(xml, title, render, chargeRaw);
    noValue += sheet.noValue;
  }

  const holdText = async (parts: RegExp) => {
    for (const n of zip.names.filter((name) => parts.test(name))) {
      if (/<(?:\w+:)?t(?:\s[^>]*)?>\s*[^<\s]/.test((await readXml(zip, n))!)) return true;
    }
    return false;
  };
  if (await holdText(/^xl\/comments.*\.xml$/)) unread.push("comments");
  if (await holdText(/^xl\/drawings\/[^/]*\.xml$/)) unread.push("text boxes");
  const warnings = unread.length ? [`Not read: ${unread.join(", ")}. A fact found only there will look unsupported.`] : [];
  if (noValue) warnings.push(`Formula cells without a saved result: ${noValue}. They were not read. Open the file in Excel and save it again.`);
  return { lines, raw, warnings };
}
