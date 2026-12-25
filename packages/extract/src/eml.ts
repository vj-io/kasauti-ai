// Email. Port of eml_text() in reference/extract.py, which prints headers as Python's email package normalises them.
// The golden files were made with Python 3.14; see address() for the one place where versions differ.
import { decodeText, splitLines, type Reading } from "./text.js";

const MAX_PARTS_DEEP = 20;

/** One character per byte, so that the structure can be parsed before any character set is known. */
function binary(data: Uint8Array): string {
  let s = "";
  for (let i = 0; i < data.length; i += 8192) s += String.fromCharCode(...data.subarray(i, i + 8192));
  return s;
}
function bytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function decodeCharset(data: Uint8Array, charset: string): string {
  // ASCII is what a missing charset means. UTF-8 reads it too, and reads the undeclared UTF-8 that is common in practice.
  if (/^(us-)?ascii$|^utf-?8$/i.test(charset)) return decodeText(data).text;
  let decoder;
  try { decoder = new TextDecoder(charset); } catch { throw new Error(`The email uses the character set "${charset.slice(0, 40)}", which cannot be read. Save the message again as UTF-8.`); }
  return decoder.decode(data);
}

function fromBase64(s: string): string {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, "");
  return atob(clean.length % 4 === 1 ? clean.slice(0, -1) : clean);
}
const fromQuoted = (s: string) => s.replace(/=\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

interface Part { headers: [name: string, value: string][]; body: string }

function parsePart(source: string): Part {
  const headers: Part["headers"] = [];
  let at = 0;
  while (at < source.length) {
    let end = source.indexOf("\n", at);
    if (end < 0) end = source.length;
    const line = source.slice(at, end);
    if (!line) { at = end + 1; break; }
    const colon = line.indexOf(":");
    if (/^[ \t]/.test(line) && headers.length) headers[headers.length - 1]![1] += line;
    else if (colon > 0 && /^[!-9;-~]+$/.test(line.slice(0, colon))) headers.push([line.slice(0, colon), line.slice(colon + 1)]);
    else if (!(at === 0 && line.startsWith("From "))) break; // not a header: the body starts here
    at = end + 1;
  }
  return { headers: headers.map(([k, v]) => [k, v.replace(/^[ \t]+/, "")]), body: source.slice(at) };
}

const header = (p: Part, name: string) => p.headers.find(([k]) => k.toLowerCase() === name)?.[1] ?? "";
const parameter = (value: string, name: string) => {
  const m = new RegExp(`;\\s*${name}\\s*=\\s*(?:"([^"]*)"|([^\\s;]+))`, "i").exec(value);
  return m?.[1] ?? m?.[2] ?? "";
};
const contentType = (p: Part) => /^[^\s;]+\/[^\s;]+/.exec(header(p, "content-type"))?.[0].toLowerCase() ?? "text/plain";

function subparts(p: Part): Part[] {
  const mark = `--${parameter(header(p, "content-type"), "boundary")}`;
  if (mark === "--") return [];
  const parts: string[][] = [];
  let open: string[] | undefined;
  for (const line of p.body.split("\n")) {
    if (line.startsWith(mark)) {
      const rest = line.slice(mark.length).trimEnd();
      if (rest === "--") { open = undefined; break; }
      if (rest === "") { parts.push(open = []); continue; }
    }
    open?.push(line);
  }
  return parts.map((l) => parsePart(l.join("\n")));
}

/** The parts that hold content, in order. `alternative`: other forms of the same message exist beside this one. */
function leaves(p: Part, alternative: boolean, depth: number, out: { part: Part; type: string; alternative: boolean }[]): typeof out {
  const type = contentType(p);
  if (!type.startsWith("multipart/")) out.push({ part: p, type, alternative });
  else if (depth === MAX_PARTS_DEEP) throw new Error(`The email nests parts more than ${MAX_PARTS_DEEP} levels deep. Save its text as a .txt file.`);
  else for (const sub of subparts(p)) leaves(sub, alternative || type === "multipart/alternative", depth + 1, out);
  return out;
}

function bodyText(p: Part): string {
  const encoding = header(p, "content-transfer-encoding").trim().toLowerCase();
  const raw = encoding === "base64" ? fromBase64(p.body) : encoding === "quoted-printable" ? fromQuoted(p.body) : p.body;
  return decodeCharset(bytes(raw), parameter(header(p, "content-type"), "charset") || "ascii").replace(/\r\n?/g, "\n");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", hellip: "…", euro: "€", pound: "£", sect: "§", copy: "©", reg: "®", trade: "™", bull: "•" };

/** The visible text of an HTML body. One pass, so that unclosed tags cannot make it slow. */
function htmlText(html: string): string {
  let out = "";
  for (let i = 0; i < html.length;) {
    const lt = html.indexOf("<", i);
    if (lt < 0) { out += html.slice(i); break; }
    out += html.slice(i, lt).replace(/\s+/g, " ");
    const comment = html.startsWith("<!--", lt);
    const name = /^\/?[a-z][a-z0-9]*/i.exec(html.slice(lt + 1, lt + 20))?.[0].toLowerCase() ?? "";
    if (!name && !comment && !/[!?]/.test(html[lt + 1] ?? "")) { out += "<"; i = lt + 1; continue; }
    // What stands inside style, script and title is not part of the message.
    const close = comment ? "-->" : /^(style|script|title)$/.test(name) ? `</${name}` : "";
    const from = close ? html.slice(lt).search(new RegExp(close, "i")) : 0;
    const end = from < 0 ? -1 : html.indexOf(">", lt + from);
    if (end < 0) break;
    if (/^\/?(p|div|br|tr|li|h[1-6]|table|ul|ol|blockquote|hr|body|section|article|header|footer|pre)$/.test(name)) out += "\n";
    else if (/^\/?t[dh]$/.test(name)) out += " ";
    i = end + 1;
  }
  return out.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w{1,10}));/gi, (all, hex?: string, dec?: string, name?: string) => {
    const code = hex ? parseInt(hex, 16) : Number(dec ?? 0);
    return name ? ENTITIES[name.toLowerCase()] ?? all : code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

/** Encoded words such as =?utf-8?q?J=C3=BCrgen?=. White space between two of them is not part of the text. */
function decodeWords(s: string): string {
  return s.replace(/(=\?[^?\s]+\?[bq]\?[^?\s]*\?=)\s+(?==\?[^?\s]+\?[bq]\?[^?\s]*\?=)/gi, "$1")
    .replace(/=\?([^?\s]+)\?([bq])\?([^?\s]*)\?=/gi, (_, charset: string, kind: string, text: string) =>
      decodeCharset(bytes(kind.toLowerCase() === "b" ? fromBase64(text) : fromQuoted(text.replace(/_/g, " "))), charset.split("*")[0]!));
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ZONES: Record<string, string> = { UT: "+0000", UTC: "+0000", GMT: "+0000", Z: "+0000", AST: "-0400", ADT: "-0300", EST: "-0500", EDT: "-0400", CST: "-0600", CDT: "-0500", MST: "-0700", MDT: "-0600", PST: "-0800", PDT: "-0700" };

/** "4 Apr 2025 9:17 EST" -> "Fri, 04 Apr 2025 09:17:00 -0500". A date in another form stays as it is written. */
function date(value: string): string {
  const m = /^\s*(?:[a-z]+,?\s+)?(\d{1,2})\s+([a-z]{3})[a-z]*\s+(\d{4}|\d\d)\s+(\d{1,2}):(\d\d)(?::(\d\d))?(?:\s+([+-]\d{4}|[a-z]+))?/i.exec(value);
  const month = m ? MONTHS.indexOf(m[2]!.toLowerCase()) : -1;
  if (!m || month < 0) return value;
  const n = Number(m[3]), year = m[3]!.length === 4 ? n : n + (n > 68 ? 1900 : 2000);
  const day = new Date(Date.UTC(year, month, Number(m[1])));
  if (day.getUTCMonth() !== month || Number(m[4]) > 23 || Number(m[5]) > 59 || Number(m[6] ?? 0) > 59) return value;
  const zone = m[7] ?? "", offset = /^[+-]/.test(zone) ? zone : ZONES[zone.toUpperCase()] ?? "-0000";
  const name = m[2]![0]!.toUpperCase() + m[2]!.slice(1).toLowerCase();
  return `${DAYS[day.getUTCDay()]}, ${m[1]!.padStart(2, "0")} ${name} ${year} ${m[4]!.padStart(2, "0")}:${m[5]}:${m[6] ?? "00"} ${offset}`;
}

/** Split at the commas that are not inside quotes, comments or angle brackets; null when the header holds a group. */
function splitAddresses(value: string): string[] | null {
  const out: string[] = [];
  let quoted = false, comment = 0, angle = false, item = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    if (c === "\\" && (quoted || comment)) { item += comment ? "" : c + (value[i + 1] ?? ""); i++; continue; }
    if (c === '"' && !comment) quoted = !quoted;
    else if (!quoted && c === "(") { comment++; continue; }
    else if (!quoted && comment && c === ")") { comment--; continue; }
    if (comment) continue;
    if (!quoted && c === "<") angle = true;
    else if (!quoted && c === ">") angle = false;
    if (!quoted && !angle && c === ":") return null;
    if (!quoted && !angle && c === ",") { out.push(item); item = ""; } else item += c;
  }
  return [...out, item].map((s) => s.trim()).filter(Boolean);
}

/**
 * One address list as Python 3.14 prints it: names lose needless quotes and gain needed ones. Text after an address
 * and before the next comma, such as addresses separated by ";", is dropped and leaves "<>". Python 3.12 leaves nothing.
 * Groups and values that are not addresses stay as they are written.
 */
function addresses(value: string): { text: string; dropped: boolean } {
  const items = splitAddresses(value);
  let dropped = false;
  const shown = items?.map((item) => {
    const m = /^((?:"(?:[^"\\]|\\.)*"|[^"<>;])*)<([^<>]*)>\s*(.*)$/s.exec(item) ?? /^()([^\s<>;"]+@[^\s<>;"]+)\s*(.*)$/s.exec(item);
    if (!m) return decodeWords(item);
    const name = decodeWords(m[1]!.replace(/"((?:[^"\\]|\\.)*)"/g, (_, q: string) => ` ${q.replace(/\\(.)/g, "$1")} `)).trim().replace(/\s+/g, " ");
    const quoted = /[()<>@,:;.\\"[\]]/.test(name) ? `"${name.replace(/[\\"]/g, "\\$&")}"` : name;
    if (m[3]) dropped = true;
    return `${quoted ? `${quoted} <${m[2]!.trim()}>` : m[2]!.trim()}${m[3] ? ", <>" : ""}`;
  });
  return { text: shown ? shown.join(", ") : decodeWords(value), dropped };
}

export async function readEml(data: Uint8Array): Promise<Reading> {
  const message = parsePart(binary(data).replace(/^\xef\xbb\xbf/, "").replace(/\r\n?/g, "\n"));
  const head: string[] = [], warnings: string[] = [];
  for (const [name, value] of message.headers) {
    const kind = name.toLowerCase();
    if (!["from", "to", "cc", "subject", "date"].includes(kind)) continue;
    const text = decodeText(bytes(value)).text;
    if (kind === "subject") head.push(`${name}: ${decodeWords(text)}`);
    else if (kind === "date") head.push(`${name}: ${date(text)}`);
    else {
      const list = addresses(text);
      head.push(`${name}: ${list.text}`);
      if (list.dropped) warnings.push(`Some addresses in the ${name} line were not read, because they are not separated by commas. A fact found only there will look unsupported.`);
    }
  }

  const parts = leaves(message, false, 0, []);
  const inline = parts.filter(({ part }) => !/^\s*attachment/i.test(header(part, "content-disposition")));
  const body = inline.find((p) => p.type === "text/plain") ?? inline.find((p) => p.type === "text/html");
  if (!head.length && !body?.part.body.trim()) throw new Error("This is not an email message. Export the message as .eml again, or save its text as .txt.");
  const text = body ? (body.type === "text/html" ? htmlText(bodyText(body.part)) : bodyText(body.part)) : "";

  const unread = parts.filter((p) => p !== body && !(inline.includes(p) && (p.type.startsWith("image/") || (p.alternative && p.type.startsWith("text/")))))
    .map(({ part, type }) => decodeWords(parameter(header(part, "content-disposition"), "filename") || parameter(header(part, "content-type"), "name")) || type);
  if (unread.length) warnings.push(`Attachments not read: ${unread.join(", ")}. Save them next to the email as files of their own.`);
  return { lines: head.concat(splitLines(text)), raw: text, warnings };
}
