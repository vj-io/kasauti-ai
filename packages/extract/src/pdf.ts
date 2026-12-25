// PDFs with a text layer, read by pdf.js. It is loaded only when a PDF is read.
import { inflate } from "#inflate";
import type { Reading } from "./text.js";
import { MAX_INFLATED_BYTES } from "./zip.js";

/**
 * pdf.js unpacks streams without a limit, so refuse a file whose streams pass the limit before it sees them.
 * An image counts for a twenty-fifth, because pdf.js does not unpack images to read text, but a stream may lie about being one.
 * ponytail: covers Flate, also when applied twice; not LZW, ASCII85 around Flate, or damaged or encrypted streams
 */
async function checkStreams(data: Uint8Array): Promise<void> {
  const text = new TextDecoder("latin1").decode(data); // one character per byte
  let total = 0, end = 0, packed = 0;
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
  }
}

export async function readPdf(data: Uint8Array): Promise<Reading> {
  await checkStreams(data);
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
    let raw = "";
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      let line = "", hasText = false;
      for (const item of (await page.getTextContent()).items) {
        if (!("str" in item)) continue;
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
