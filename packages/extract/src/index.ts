// Source files to ordered text segments. See docs/BUILD_CONTRACTS.md.
import { lines, segments, sha256 } from "@kasauti/core";

export interface ExtractedFile { name: string; bytes: number; sha256: string; segments: string[]; coverage: number; warnings: string[] }

export class ExtractError extends Error {
  constructor(public file: string, message: string) { super(`${file}: ${message}`); this.name = "ExtractError"; }
}

export const SUPPORTED = [".docx", ".xlsx", ".eml", ".txt", ".md", ".pdf"];
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

export async function extractBytes(name: string, data: Uint8Array): Promise<ExtractedFile> {
  if (data.length > MAX_FILE_BYTES) throw new ExtractError(name, "The file is larger than 50 MB. Split it, or convert it to text.");
  const ext = /\.[a-z0-9]+$/.exec(name.toLowerCase())?.[0] ?? "";
  if (ext !== ".txt" && ext !== ".md") throw new ExtractError(name, `Files of type "${ext}" cannot be read yet.`);
  const segs = segments(lines(new TextDecoder().decode(data)));
  return { name, bytes: data.length, sha256: sha256(data), segments: segs, coverage: 1, warnings: [] };
}
