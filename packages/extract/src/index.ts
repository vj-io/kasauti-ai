// Source files to ordered text segments. See docs/BUILD_CONTRACTS.md.
import { segments, sha256 } from "@kasauti/core";
import { coverage, decodeText, splitLines, TOO_MUCH_TEXT, type Reading } from "./text.js";
import { readDocx } from "./docx.js";
import { readXlsx } from "./xlsx.js";
import { readEml } from "./eml.js";
import { readPdf } from "./pdf.js";

export interface ExtractedFile { name: string; bytes: number; sha256: string; segments: string[]; coverage: number; warnings: string[] }

export class ExtractError extends Error {
  constructor(public file: string, message: string) { super(`${file}: ${message}`); this.name = "ExtractError"; }
}

export const SUPPORTED = [".docx", ".xlsx", ".eml", ".txt", ".md", ".pdf"];
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const TOO_LARGE = "The file is larger than 50 MB. Split it, or convert it to text.";
const MAX_SEGMENTS = 200_000;
const MIN_COVERAGE = 0.98;

async function readText(data: Uint8Array): Promise<Reading> {
  const { text, replaced } = decodeText(data);
  if (text.includes("\0")) throw new Error("This is not a plain text file, or it is UTF-16 without a byte order mark. Save it as UTF-8 text.");
  return { lines: splitLines(text), raw: text, warnings: replaced ? ["Some bytes are not valid UTF-8 and were replaced. Save the file as UTF-8."] : [] };
}

const READERS: Record<string, (data: Uint8Array) => Promise<Reading>> = {
  ".docx": readDocx, ".xlsx": readXlsx, ".eml": readEml, ".pdf": readPdf, ".txt": readText, ".md": readText,
};

export async function extractBytes(name: string, data: Uint8Array): Promise<ExtractedFile> {
  name = name.normalize("NFC"); // a browser on macOS may hand over the name with separate accents; boards write one character
  try {
    if (data.length > MAX_FILE_BYTES) throw new Error(TOO_LARGE);
    const read = READERS[/\.[a-z0-9]+$/.exec(name.toLowerCase())?.[0] ?? ""];
    if (!read) throw new Error(`This file type is not supported. Convert it to one of: ${SUPPORTED.join(", ")}.`);
    const { lines, raw, warnings } = await read(data);
    const segs = segments(lines);
    if (segs.length > MAX_SEGMENTS) throw new Error("The file gives more than 200,000 segments. Split it into smaller files.");
    const share = coverage(raw, segs);
    const percent = (Math.floor(share * 1000) / 10).toFixed(1);
    if (share < MIN_COVERAGE) throw new Error(`Only ${percent}% of the file's text could be read, so facts in the rest would look unsupported. Copy the missing part into a plain paragraph or table, or save the file as text.`);
    if (share < 1) warnings.push(`${percent}% of the file's text was read. A fact found only in the rest will look unsupported.`);
    if (!segs.length) warnings.push("The file holds no text.");
    return { name, bytes: data.length, sha256: sha256(data), segments: segs, coverage: share, warnings: warnings.map((w) => `${name}: ${w}`) };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // pdf.js builds the text of a line before it hands it over, and one character of a font can stand for thousands.
    throw new ExtractError(name, message === "Invalid string length" ? TOO_MUCH_TEXT : message);
  }
}
