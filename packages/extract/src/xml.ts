// Small XML reader: events instead of a tree, no DTDs, no external entities, no recursion.
import type { Zip } from "./zip.js";
import { decodeText } from "./text.js";

/** libxml2, which the Python reference reads with, has the same limit. */
const MAX_DEPTH = 256;

/** Namespace -> the prefix used in this package, so that a file may choose its own prefixes. */
const NAMESPACES: Record<string, string> = {
  "http://schemas.openxmlformats.org/wordprocessingml/2006/main": "w:",
  "http://purl.oclc.org/ooxml/wordprocessingml/main": "w:",
  "http://schemas.openxmlformats.org/spreadsheetml/2006/main": "x:",
  "http://purl.oclc.org/ooxml/spreadsheetml/main": "x:",
  "http://schemas.openxmlformats.org/drawingml/2006/main": "a:",
  "http://purl.oclc.org/ooxml/drawingml/main": "a:",
  "http://schemas.openxmlformats.org/package/2006/relationships": "rel:",
};

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(?:#x([0-9a-fA-F]{1,6});|#(\d{1,7});|(\w{1,32});)?/g, (all, hex?: string, dec?: string, name?: string) => {
    const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : 0;
    const out = code > 0 && code <= 0x10ffff && (code & ~0x7ff) !== 0xd800 ? String.fromCodePoint(code) : name && Object.hasOwn(NAMED, name) ? NAMED[name] : undefined;
    if (out === undefined) throw new Error(`The file's XML uses "${all}", which is not one of the five standard entities. Open it in Office and save it again.`);
    return out;
  });
}

const malformed = () => new Error("The file's XML is damaged or incomplete. Open it in Office and save it again.");

/** A prefixed name such as r:id is stored as ":id", because files choose their own prefixes. */
function attributes(s: string): Map<string, string> {
  const out = new Map<string, string>();
  const one = /\s*([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
  for (let m = one.exec(s); m; m = one.exec(s)) out.set(m[1]!.startsWith("xmlns") ? m[1]! : m[1]!.replace(/^[^:]*:/, ":"), decodeEntities(m[2] ?? m[3]!));
  return out;
}

export type Attr = (name: string) => string | undefined;
export interface Handler { open?(name: string, attr: Attr): void; close?(name: string): void; text?(s: string): void }

/** Names reach the handler as "w:p", "x:c" and so on; elements of other namespaces as "?:name". */
export function parseXml(xml: string, h: Handler): void {
  interface Scope { uris: Record<string, string>; names: Map<string, string> }
  let scope: Scope = { uris: Object.create(null) as Record<string, string>, names: new Map() };
  const stack: { raw: string; name: string; outer: Scope }[] = [];
  let roots = 0;

  const text = (s: string) => {
    if (stack.length) h.text?.(s);
    else if (s.trim()) throw malformed();
  };
  const after = (mark: string, from: number) => {
    const i = xml.indexOf(mark, from);
    if (i < 0) throw malformed();
    return i;
  };

  for (let i = 0; i < xml.length;) {
    let lt = xml.indexOf("<", i);
    if (lt < 0) lt = xml.length;
    if (lt > i) text(decodeEntities(xml.slice(i, lt)));
    if (lt === xml.length) break;

    if (xml.startsWith("<!--", lt)) { i = after("-->", lt + 4) + 3; continue; }
    if (xml.startsWith("<![CDATA[", lt)) { const e = after("]]>", lt + 9); text(xml.slice(lt + 9, e)); i = e + 3; continue; }
    if (xml.startsWith("<?", lt)) { i = after("?>", lt + 2) + 2; continue; }
    if (xml.startsWith("<!", lt)) throw new Error("The file's XML holds a document type definition, which is not allowed. Open it in Office and save it again.");
    if (xml.startsWith("</", lt)) {
      const e = after(">", lt), top = stack.pop();
      if (!top || xml.slice(lt + 2, e).trimEnd() !== top.raw) throw malformed();
      h.close?.(top.name);
      scope = top.outer;
      i = e + 1;
      continue;
    }

    // An opening tag. ">" may stand inside a quoted attribute value.
    let e = lt + 1;
    for (let quote = 0; ; e++) {
      const c = xml.charCodeAt(e);
      if (Number.isNaN(c) || c === 60) throw malformed();
      if (quote) { if (c === quote) quote = 0; }
      else if (c === 34 || c === 39) quote = c;
      else if (c === 62) break;
    }
    const empty = xml.charCodeAt(e - 1) === 47;
    const tag = xml.slice(lt + 1, empty ? e - 1 : e);
    const space = tag.search(/\s/);
    const raw = space < 0 ? tag : tag.slice(0, space), rest = space < 0 ? "" : tag.slice(space);
    if (!raw || (!stack.length && roots++)) throw malformed();
    if (stack.length >= MAX_DEPTH) throw new Error(`The file's XML is nested more than ${MAX_DEPTH} levels deep. Open it in Office and save it again.`);

    let attrs: Map<string, string> | undefined;
    const outer = scope;
    if (rest.includes("xmlns")) {
      attrs = attributes(rest);
      scope = { uris: Object.create(outer.uris) as Record<string, string>, names: new Map() };
      for (const [k, v] of attrs) if (k === "xmlns" || k.startsWith("xmlns:")) scope.uris[k.slice(6)] = NAMESPACES[v] ?? "?:";
    }
    let name = scope.names.get(raw);
    if (name === undefined) {
      const colon = raw.indexOf(":");
      name = (scope.uris[colon < 0 ? "" : raw.slice(0, colon)] ?? "?:") + raw.slice(colon + 1);
      scope.names.set(raw, name);
    }
    h.open?.(name, (n) => (attrs ??= attributes(rest)).get(n));
    if (empty) { h.close?.(name); scope = outer; }
    else stack.push({ raw, name, outer });
    i = e + 1;
  }
  if (stack.length || !roots) throw malformed();
}

/** A part of the package as text, or null when it is absent. */
export async function readXml(zip: Zip, part: string): Promise<string | null> {
  const bytes = await zip.read(part);
  return bytes && decodeText(bytes, true).text;
}

/** The targets a part refers to, by relationship id. `part` "" means the package itself. */
export async function relationships(zip: Zip, part: string): Promise<Map<string, { type: string; target: string }>> {
  const out = new Map<string, { type: string; target: string }>();
  const slash = part.lastIndexOf("/") + 1;
  const xml = await readXml(zip, `${part.slice(0, slash)}_rels/${part.slice(slash)}.rels`);
  if (xml !== null) parseXml(xml, {
    open(name, attr) {
      if (name !== "rel:Relationship" || attr("TargetMode") === "External") return;
      const target = decodeURIComponent(new URL(attr("Target") ?? "", `http://package/${part}`).pathname.slice(1));
      out.set(attr("Id") ?? "", { type: (attr("Type") ?? "").replace(/.*\//, ""), target });
    },
  });
  return out;
}
