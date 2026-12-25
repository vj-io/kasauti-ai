// Observations filed under a line of the contents page. The agent may have seen that heading and no text.
// Not part of the Python reference: it adds a field and never changes a verdict. Evidence: bench/results/root_cause.json
// and bench/results/grounded_precision.json.
import { resolveDocument } from "./checks.js";
import type { Corpus } from "./corpus.js";
import type { Board, Sources } from "./types.js";

export const HEADING_ONLY_NOTE = "It is filed under a line of the contents page. The agent may have seen that heading and no text, so this may be a guess, even where a similar passage exists.";

const HEADING = /^(?:(?:article|section|schedule|exhibit|annex|annexure|appendix|chapter|part|clause)\s+(?:[a-z]|[ivxlc]+|\d[\d.]*)\b|\d+(?:\.\d+)+\s)/i;
/** A label copied from a laid-out contents line still has its gap: a run of spaces, a tab or dot leaders. */
const GAP = / {3}|\t|\.{4}/;
const MAX_LABEL = 300;
const flat = (s: string) => s.replace(/[\s|]+|\.{4,}/g, " ").replace(/ +/g, " ").trim().toLowerCase();

/** Headings directly followed by another heading. The last contents line is left out: the text may follow it. */
function contentsLines(segments: string[]): Set<string> {
  const lines = new Set<string>();
  for (let i = 0; i + 1 < segments.length; i++) {
    const s = segments[i]!;
    if (s.length <= MAX_LABEL && HEADING.test(s) && HEADING.test(segments[i + 1]!)) lines.add(flat(s));
  }
  return lines;
}

/** Indexes of observations whose section label is a contents line of the document they cite. */
export function headingOnly(board: Board, sources: Sources, corpus: Corpus): Set<number> {
  const found = new Set<number>(), perDocument = new Map<string, Set<string>>();
  board.entries.forEach((e, index) => {
    const label = e.source?.section?.trim();
    if (e.type !== "observation" || !label || label.length > MAX_LABEL || !GAP.test(label)) return;
    const document = resolveDocument(corpus, e.source!.document ?? "");
    if (document === null) return;
    let lines = perDocument.get(document);
    if (!lines) perDocument.set(document, (lines = contentsLines(sources[document]!)));
    if (lines.has(flat(label))) found.add(index);
  });
  return found;
}
