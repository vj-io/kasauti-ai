// What the page and its worker say to each other.
import { MAX_FILE_BYTES, SUPPORTED, TOO_LARGE } from "@kasauti/extract";
import type { Verdict } from "@kasauti/core";
import type { El } from "../../packages/report/src/h.js";

/** A document to read, or one of the sample's documents with its text already extracted. */
export type Doc = { name: string; size: number } & ({ file: File; segments?: undefined } | { file?: undefined; segments: string[]; sha256: string });
export type Job = { task: "memory"; board: File; documents: Doc[] } | { task: "answer"; text: string; documents: Doc[] };

export interface Streak { index: number; verdict: Verdict; id: string; claim: string }
export interface Saved { label: string; name: string; blob: Blob }
export type Reply =
  | { kind: "step"; text: string; at?: number; of?: number }
  | { kind: "problem"; text: string; field: Field }
  | { kind: "result"; view: El; streaks: Streak[]; saved: Saved[]; summary: string };
export type Field = "board" | "answer" | "documents" | null;

/** Why a document cannot be read, as far as its name and size tell. Checked before its bytes are loaded. */
export const refusal = (d: Doc): string | null =>
  d.segments ? null
    : !SUPPORTED.some((e) => d.name.toLowerCase().endsWith(e)) ? `This file type is not supported. Convert it to one of: ${SUPPORTED.join(", ")}.`
      : d.size > MAX_FILE_BYTES ? TOO_LARGE : null;
