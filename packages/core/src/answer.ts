// Check any text, such as a chatbot's answer, against documents. No board needed.
import { assay } from "./assay.js";
import { explainFlags } from "./explain.js";
import { passagesOf, type Passage } from "./gate.js";
import { hardNumbers, words } from "./tokens.js";
import type { Entry, Sources, Verdict } from "./types.js";

export interface CheckedSentence {
  text: string;
  /** "context" marks a sentence with nothing to check: no number, reference or enough words. */
  verdict: Verdict | "context";
  reasons: string[];
  passages: Passage[];
}
export interface AnswerCheck { sentences: CheckedSentence[]; counts: Record<string, number> }

const ALL = "sources";

/** Sentences and list items. A period inside a number, "Section 2.06" or "U.S." does not end one. */
export const sentences = (text: string): string[] =>
  text.split(/\r\n|\r|\n/).flatMap((l) => l.replace(/^\s*(?:[-*•>]+|#+|\d{1,2}[.)])\s+/, "").replace(/\*\*|__|`/g, "")
    .split(/(?<=[.!?]["”')\]]?)(?<!\b(?:No|Mr|Mrs|Ms|Dr|Rs|vs|Inc|Ltd|Co|Art|Sec|[A-Z])\.)\s+(?=["“'(\[]?[A-Z₹$\d])/))
    .map((s) => s.trim()).filter(Boolean);

export function checkAnswer(text: string, sources: Sources): AnswerCheck {
  // The answer cites no single file, so every document counts as one source.
  const refs: [string, number][] = [], merged: string[] = [];
  for (const [doc, segs] of Object.entries(sources)) segs.forEach((s, i) => { refs.push([doc, i]); merged.push(s); });
  const parts = sentences(text);
  const entries: Entry[] = parts.map((content, i) => ({
    id: `s${i + 1}`, type: "observation", content, source: { document: ALL, section: null, evidence: "" },
    worker: "", iteration: 0, confidence: null, status: "active", supports: [],
  }));
  const result = assay({ task: "", entries }, { [ALL]: merged });
  const counts: Record<string, number> = {};
  const checked = result.entries.map((r, i): CheckedSentence => {
    const content = parts[i]!;
    const nothing = !r.flags.length && !hardNumbers(content).length && words(content).size < 3;
    const verdict = nothing ? "context" : r.verdict;
    counts[verdict] = (counts[verdict] ?? 0) + 1;
    return { text: content, verdict, reasons: explainFlags(r.flags), passages: passagesOf(sources, r.anchors.map(([, at]) => refs[at]!)) };
  });
  return { sentences: checked, counts };
}
