// PDFs with a text layer, read by pdf.js. It is loaded only when a PDF is read.
import { inflate } from "#inflate";
import type { TextContent } from "pdfjs-dist/types/src/display/api.js";
import { textLimit, type Reading } from "./text.js";
import { MAX_INFLATED_BYTES } from "./zip.js";

/** Pages may share one stream, and pdf.js reads it again for each of them. The largest real PDF measured draws 13 MB, on 125 pages. */
const MAX_DRAWN_BYTES = 100 * 1024 * 1024;
/** pdf.js walks the page tree from its start for every page. The largest real PDF measured has 231 pages. */
const MAX_PAGES = 5000;
/** What a page or form costs beside its bytes, in bytes that take as long to read. */
const EACH = 1000;
/** Pieces of text with a position. The largest real PDF measured has 52,000. */
const MAX_ITEMS = 500_000;

const latin1 = (data: Uint8Array) => new TextDecoder("latin1").decode(data); // one character per byte
/** Remembers results, because thousands of pages may share one long object. */
const once = <T>(read: (s: string) => T) => { const known = new Map<string, T>(); return (s: string): T => { if (!known.has(s)) known.set(s, read(s)); return known.get(s)!; }; };
const references = (s = "") => [...s.matchAll(/(\d{1,10})\s{1,9}\d{1,5}\s{1,9}R\b/g)].map((m) => Number(m[1]));

/**
 * pdf.js unpacks streams without a limit, so refuse a file whose streams pass the limit before it sees them.
 * An image counts for a twenty-fifth, because pdf.js does not unpack images to read text, but a stream may lie about being one.
 * Returns the bytes that a page draws, by the number of its page object, because pdf.js does not tell. A form (a drawing with a
 * name) counts for each page or form that draws it: ten forms that each draw ten others, five levels deep, are 100,000 drawings.
 * ponytail: covers Flate, also when applied twice; not LZW, ASCII85 around Flate, damaged or encrypted streams, or
 * object numbers that the scan cannot find. A page that is not found counts as empty, so it is read, never refused by mistake.
 */
async function checkStreams(data: Uint8Array): Promise<(page: number) => number> {
  const text = latin1(data);
  const objects = [...text.matchAll(/(?<!\d)(\d{1,10})\s{1,9}\d{1,5}\s{1,9}obj\b/g)].map((m) => ({ id: Number(m[1]), start: m.index + m[0].length }));
  const bodies = new Map(objects.map(({ id, start }, i) => [id, text.slice(start, objects[i + 1]?.start)])), sizes = new Map<number, number>(), draws = new Map<number, Set<string>>();
  let total = 0, end = 0, packed = 0, next = 0, last = -1;
  for (let at = text.indexOf("stream"); at >= 0; at = text.indexOf("stream", at + 6)) {
    const from = at + 6 + (/^\r?\n/.exec(text.slice(at + 6, at + 8))?.[0].length ?? 0);
    if (end >= 0 && end < from) end = text.indexOf("endstream", from);
    // Without the line end before "endstream": browsers refuse compressed data that something follows.
    const to = end < 0 ? data.length : end - (/\r?\n$|\r$/.exec(text.slice(Math.max(from, end - 2), end))?.[0].length ?? 0);
    let part: Uint8Array | null = data.subarray(from, to);
    // A zlib header marks a Flate stream. Eight layers at most: data can be made that unpacks to itself.
    for (let layer = 0; layer < 8 && part.length > 2 && (part[0]! & 15) === 8 && ((part[0]! << 8) | part[1]!) % 31 === 0; layer++) {
      if (!layer && (packed += part.length) > data.length) throw new Error("The PDF is damaged: its streams overlap. Get a new copy, or export it to text.");
      part = await inflate(part, MAX_INFLATED_BYTES, "deflate").catch(() => new Uint8Array());
      const image = /\/Subtype\s*\/Image\b/.test(text.slice(Math.max(0, at - 1000), at).split("obj").pop()!);
      if (!part || (total += image ? part.length / 25 : part.length) > MAX_INFLATED_BYTES) throw new Error("The PDF unpacks to more than 200 MB. Split it, or export it to text.");
    }

    if (text.startsWith("end", at - 3)) continue;
    while (next < objects.length && objects[next]!.start <= at) next++;
    const object = objects[next - 1];
    if (!object) continue;
    // An object has one stream, but its dictionary may hold the word in a text, so the largest counts. A later version of the object starts anew.
    if (object.start !== last) { sizes.set(object.id, 0); draws.set(object.id, new Set()); }
    last = object.start;
    bodies.set(object.id, text.slice(object.start, at));
    sizes.set(object.id, Math.max(sizes.get(object.id)!, part.length));
    for (const m of latin1(part).matchAll(/\/([^\s/<>()[\]%]{1,127})\s{1,9}Do\b/g)) draws.get(object.id)!.add(m[1]!);
    const head = text.slice(Math.max(object.start, at - 1000), at); // not all of it: thousands of streams may follow one object
    if (/\/ObjStm\b/.test(head)) { // a stream of further objects: their numbers and places, then the objects
      const inner = latin1(part), first = Number(/\/First\s+(\d+)/.exec(head)?.[1]);
      const places = inner.slice(0, first).trim().split(/\s+/).map(Number);
      for (let i = 1; i < places.length; i += 2) bodies.set(places[i - 1]!, inner.slice(first + places[i]!, i + 2 < places.length ? first + places[i + 2]! : undefined));
    }
  }

  /** What follows a key in a dictionary, or the object that it refers to. */
  const value = (body: string, key: string) => {
    const at = body.indexOf(`/${key}`), rest = at < 0 ? "" : body.slice(at + key.length + 1), id = /^\s*(\d{1,10})\s+\d{1,5}\s+R\b/.exec(rest)?.[1];
    return id ? bodies.get(Number(id)) ?? "" : rest;
  };
  const list = once(references), isForm = once((body) => /\/Form\b/.test(body));
  const drawings = once((resources) => new Map([...value(resources, "XObject").split(">>", 1)[0]!.matchAll(/\/([^\s/<>()[\]%]+)\s+(\d{1,10})\s+\d{1,5}\s+R\b/g)].map((m) => [m[1]!, Number(m[2])])));
  const known = new Map<number, number>();
  const drawnBy = (id: number, inherited = "", level = 0): number => {
    if (known.has(id)) return known.get(id)!;
    known.set(id, Infinity); // for a form that draws itself
    const body = bodies.get(id) ?? "", resources = value(body, "Resources") || inherited;
    const names = drawings(resources);
    const own = references(/\/Contents\s*(\[[^\]]*|\d+\s+\d+\s+R)/.exec(body)?.[1]);
    const contents = own.length === 1 && !sizes.has(own[0]!) ? list(bodies.get(own[0]!) ?? "") : own; // one reference may lead to the list; pdf.js reads no lists inside a list
    let bytes = EACH;
    for (const stream of sizes.has(id) ? [id] : contents) {
      bytes += 1 + (sizes.get(stream) ?? 0);
      for (const name of draws.get(stream) ?? []) {
        const form = names.get(name);
        if (form !== undefined && isForm(bodies.get(form) ?? "")) bytes += level < 100 ? drawnBy(form, resources, level + 1) : Infinity;
      }
    }
    known.set(id, bytes);
    return bytes;
  };
  return (page) => drawnBy(page);
}

export async function readPdf(data: Uint8Array): Promise<Reading> {
  const drawnBy = await checkStreams(data), charge = textLimit();
  // The worker module registers itself on globalThis. pdf.js then runs on this thread and never asks for a worker file.
  await import("pdfjs-dist/legacy/build/pdf.worker.mjs" as string);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const fontMaps = new Set<string>();
  // Nothing may be awaited between the import and this call: it silences the warnings that pdf.js writes to stdout.
  const task = pdfjs.getDocument({
    data: new Uint8Array(data), // a copy: pdf.js takes the buffer away from its owner
    verbosity: 0, isEvalSupported: false, enableXfa: false, useWorkerFetch: false, useSystemFonts: false, disableFontFace: true,
    disableRange: true, disableStream: true, disableAutoFetch: true, isOffscreenCanvasSupported: false,
    CMapReaderFactory: class { async fetch({ name }: { name: string }) { fontMaps.add(name); throw new Error("not available"); } },
  });
  try {
    const pdf = await task.promise.catch((e: Error) => {
      throw new Error(e.name === "PasswordException"
        ? "The PDF is password-protected. Remove the password, or export it to text."
        : "The PDF is damaged or is not a PDF. Get a new copy, or export it to text.");
    });
    const lines: string[] = [], empty: number[] = [];
    let raw = "", drawn = 0, items = 0;
    if (pdf.numPages > MAX_PAGES) throw new Error("The PDF has more than 5,000 pages. Split it, or export it to text.");
    for (let n = 1; n <= pdf.numPages; n++) {
      drawn += drawnBy((await pdf.getPage(n)).ref?.num ?? 0);
      if (drawn > MAX_DRAWN_BYTES) throw new Error("The PDF draws more than 100 MB of page content, counting shared content each time it is used. Split it, or export it to text.");
    }
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      let line = "", hasText = false;
      // In pieces, so that a page with too much text is not read to its end.
      const reader = (page.streamTextContent() as ReadableStream<TextContent>).getReader();
      for (let r = await reader.read(); !r.done; r = await reader.read()) for (const item of r.value.items) {
        if (++items > MAX_ITEMS) throw new Error("The PDF holds more than 500,000 separate pieces of text. Split it, or export it to text.");
        if (!("str" in item)) continue;
        charge(item.str.length);
        raw += item.str;
        line += item.str;
        hasText ||= !!item.str.trim();
        if (item.hasEOL) { lines.push(line.trim()); line = ""; }
      }
      lines.push(line.trim());
      if (!hasText) empty.push(n);
      page.cleanup();
    }
    if (fontMaps.size) throw new Error(`The PDF uses font encodings that cannot be read here (${[...fontMaps].slice(0, 3).join(", ")}). Export it to text or .docx.`);
    if (!raw.trim()) throw new Error("The PDF holds no text, only images. Run text recognition (OCR) on it, or give the original document.");
    const warnings = empty.length ? [`Pages without text: ${empty.slice(0, 20).join(", ")}${empty.length > 20 ? " and more" : ""}. If they are scans, run text recognition (OCR) on them.`] : [];
    return { lines: lines.filter(Boolean), raw, warnings };
  } finally {
    await task.destroy();
  }
}
