// Text decoding and the coverage guard.
import { lines } from "@kasauti/core";

/** What a format reader returns: lines in reading order, and the raw text to check them against. */
export interface Reading { lines: string[]; raw: string; warnings: string[] }

/** What the largest plain text file may hold, so those need no check. The largest real document measured holds 2.4 million characters. */
const MAX_TEXT_CHARS = 50 * 1024 * 1024;
export const TOO_MUCH_TEXT = "The file expands to more than 50 million characters of text. Split it, or save the part you need as text.";

/** Counts characters before the text is built: a small file can use one long text in every row. */
export function textLimit(): (chars: number) => void {
  let total = 0;
  return (chars) => {
    if ((total += chars) > MAX_TEXT_CHARS) throw new Error(TOO_MUCH_TEXT);
  };
}

/** UTF-8, or UTF-16 with a byte order mark. `strict` refuses invalid bytes instead of replacing them. */
export function decodeText(data: Uint8Array, strict = false): { text: string; replaced: boolean } {
  const label = data[0] === 0xff && data[1] === 0xfe ? "utf-16le" : data[0] === 0xfe && data[1] === 0xff ? "utf-16be" : "utf-8";
  try {
    return { text: new TextDecoder(label, { fatal: true }).decode(data).replace(/\r\n?/g, "\n"), replaced: false };
  } catch {
    if (strict) throw new Error("The file's XML is not valid UTF-8 or UTF-16. Open it in Office and save it again.");
    return { text: new TextDecoder(label).decode(data).replace(/\r\n?/g, "\n"), replaced: true };
  }
}

/** Non-empty trimmed lines. Breaks also at form feeds and the other characters where Python's splitlines() does. */
export const splitLines = (text: string): string[] => lines(text.replace(/[\v\f\x1c-\x1e\x85\u2028\u2029]/g, "\n"));

const WINDOW = 8;
const MAX_WINDOWS = 1_000_000;

/**
 * Share of the raw text's non-whitespace characters that the segments hold, checked in windows of eight
 * characters. Counting single characters would let text that is repeated in the segments hide text that is missing.
 * The "|" is left out on both sides because table rows are joined with it.
 */
export function coverage(raw: string, segments: string[]): number {
  const squeeze = (s: string) => { // in pieces and with join(): one replace() over fifty million characters keeps a gigabyte
    let out = "";
    for (let i = 0; i < s.length; i += 1_000_000) out += (s.slice(i, i + 1_000_000).match(/[^\s|]+/g) ?? []).join("");
    return out;
  };
  const want = squeeze(raw), have = squeeze(segments.join(""));
  if (!want) return 1;
  const size = Math.min(WINDOW, want.length);
  // ponytail: above eight million characters this samples evenly spaced windows instead of checking all of them
  const step = Math.max(size, Math.ceil(want.length / MAX_WINDOWS));
  const missing = new Map<string, number>();
  let total = 0;
  for (let i = 0; i < want.length; i += step, total++) {
    const w = want.slice(Math.min(i, want.length - size)).slice(0, size);
    missing.set(w, (missing.get(w) ?? 0) + 1);
  }
  for (let i = 0; i + size <= have.length && missing.size; i++) missing.delete(have.slice(i, i + size));
  let lost = 0;
  for (const n of missing.values()) lost += n;
  return 1 - lost / total;
}
