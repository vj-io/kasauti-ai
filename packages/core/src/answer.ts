// Check any text, such as a chatbot's answer, against documents. No board needed.
import { assay } from "./assay.js";
import { derivable } from "./checks.js";
import { explainFlags } from "./explain.js";
import { passagesOf, type Passage } from "./gate.js";
import { formatNumber, hardNumbers, numbers, words } from "./tokens.js";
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

const DIGITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const ONE = `([0-9](?:\\.0+)?|${DIGITS.slice(1).join("|")})`;
const SMALL = [
  [new RegExp(`(?<![\\w.,])${ONE}\\s?(%|per\\s?cent\\b|percent\\b)`, "gi"), "%"],
  [new RegExp(`(?:₹|\\$|€|£|\\b(?:Rs\\.?|INR|USD|EUR|GBP))\\s?${ONE}(?![\\d,.]*\\d|\\s?(?:%|k|m|mm|bn|b|lakhs?|crores?|thousand|million|billion)\\b)`, "gi"), "money"],
  [new RegExp(`(?<![\\w.,])${ONE}\\s?(?:rupees?|dollars?|euros?|pounds?)\\b`, "gi"), "money"],
  [new RegExp(`(?<![\\w.,])${ONE}[\\s-]?(year|month|week|day|hour|minute)s?\\b`, "gi"), ""],
] as const;

/** One-digit amounts with their unit, as written: "2%", "Rs 6", "seven years". */
function smallAmounts(text: string): { written: string; value: number; key: string }[] {
  return SMALL.flatMap(([re, kind]) => [...text.matchAll(re)].map((m) => {
    const word = DIGITS.indexOf(m[1]!.toLowerCase()), value = word < 0 ? Number(m[1]) : word;
    return { written: m[0].trim(), value, key: `${value}|${kind || m[2]!.toLowerCase()}` };
  }));
}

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
  const all = merged.join("\n"), known = numbers(all), units = new Set(smallAmounts(all).map((a) => a.key)), wordy = words(all);
  const counts: Record<string, number> = {};
  const checked = result.entries.map((r, i): CheckedSentence => {
    const content = parts[i]!;
    // The assay skips one-digit numbers, because most are list markers. With a unit they are facts.
    const amounts = smallAmounts(content).filter((a) => !/^one\b/i.test(a.written));
    const small = amounts.filter((a) => !units.has(a.key) && !(a.key.endsWith("%") && known.has(`%${a.value}`)));
    const nothing = !amounts.length && !r.flags.length && !hardNumbers(content).length && words(content).size < 3;
    const others = [...numbers(content)].filter((t) => t[0] === "#" && known.has(t)).map((t) => Number(t.slice(1)));
    const reasons = explainFlags(r.flags);
    let verdict: CheckedSentence["verdict"] = nothing ? "context" : r.verdict;
    for (const { written, value } of small) {
      const digit = known.has(`#${formatNumber(value)}`) || known.has(`#${formatNumber(value / 100)}`) || wordy.has(DIGITS[value]!);
      if (digit || derivable(value, others.filter((v) => v !== value))) {
        reasons.push(`No source document says "${written}". Check it yourself.`);
        if (verdict !== "ungrounded" && verdict !== "unanchored") verdict = "weak";
      } else {
        reasons.push(`"${written}" does not appear in any source document.`);
        verdict = "ungrounded";
      }
    }
    counts[verdict] = (counts[verdict] ?? 0) + 1;
    return { text: content, verdict, reasons, passages: passagesOf(sources, r.anchors.map(([, at]) => refs[at]!)) };
  });
  return { sentences: checked, counts };
}
