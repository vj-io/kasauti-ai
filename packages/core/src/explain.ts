// Plain-word meaning of every verdict and flag, and the limits text that travels with every report.
import type { EntryResult, Verdict } from "./types.js";

export const VERDICTS: Record<Verdict, { label: string; mark: string; meaning: string }> = {
  grounded: { label: "Supported", mark: "✓", meaning: "The cited document contains most of what this entry says, and every checkable fact in it." },
  weak: { label: "Weak", mark: "~", meaning: "Partly covered by the cited document, or it uses a name found in no source. Read it before relying on it." },
  unanchored: { label: "Unanchored", mark: "?", meaning: "Too little of this entry occurs in the cited document to call it supported." },
  "misattributed?": { label: "Possibly misattributed", mark: "⇄", meaning: "A number in this entry is missing from the cited document but occurs in another source." },
  ungrounded: { label: "Unsupported", mark: "✕", meaning: "It cites a document, number or section reference that occurs in no source file." },
  tainted: { label: "Tainted", mark: "☍", meaning: "This conclusion repeats, or rests on, an unsupported observation." },
  no_document: { label: "No document", mark: "–", meaning: "It names no document that can be checked." },
};

/** What the verdict means for this entry. A supported conclusion with an unconfirmed fact must not read as fully checked. */
export const meaningOf = (r: Pick<EntryResult, "verdict" | "unconfirmed">): string =>
  r.unconfirmed && r.verdict !== "tainted"
    ? "It states a number or section that is in no source and cannot be computed from its own other numbers. It may be worked out over several entries, so check it. The safe context leaves it out."
    : VERDICTS[r.verdict].meaning;

const FLAGS: Record<string, (value: string) => string> = {
  unknown_document: (v) => `It cites "${v}", which is not among the source files.`,
  number_absent_from_all_sources: (v) => `${list(v)} not appear in any source document.`,
  number_only_in_other_doc: (v) => `${list(v)} not appear in the cited document, but ${v.includes(",") ? "do" : "does"} appear in another one.`,
  term_absent_from_all_sources: (v) => `${v.split(",").map((w) => `"${w}"`).join(", ")} ${v.includes(",") ? "occur" : "occurs"} in no source document.`,
  nonexistent_ref: (v) => `${v} does not exist in any source document.`,
  ref_in_other_doc: (v) => `${v} is not in the cited document. It occurs in another one.`,
};

const list = (v: string) => {
  const values = v.split(",").map((n) => (/^\d{4,}$/.test(n) && !/^(19|20)\d\d$/.test(n) ? n.replace(/\B(?=(\d{3})+$)/g, ",") : n));
  return values.length > 1 ? `The values ${values.join("; ")} do` : `The value ${values[0]} does`;
};

/** One plain sentence for a flag such as "number_absent_from_all_sources:50000". */
export function explainFlag(flag: string): string {
  const at = flag.indexOf(":");
  const kind = flag.slice(0, at), known = Object.hasOwn(FLAGS, kind) ? FLAGS[kind] : undefined;
  return known ? known(flag.slice(at + 1)) : flag;
}

/** All flags of one entry in plain words. A section number is not repeated as a missing value. */
export function explainFlags(flags: string[]): string[] {
  const refs = new Set(flags.filter((f) => /^(nonexistent_ref|ref_in_other_doc):/.test(f)).map((f) => f.slice(f.lastIndexOf(" ") + 1)));
  return flags.flatMap((f) => {
    const at = f.indexOf(":") + 1;
    if (!f.startsWith("number_")) return [explainFlag(f)];
    const values = f.slice(at).split(",").filter((v) => !refs.has(v));
    return values.length ? [explainFlag(f.slice(0, at) + values.join(","))] : [];
  });
}

export const LIMITS = [
  "Strong flags cover hard facts only: a cited document that does not exist, or a number or section reference found in no source. An invented statement without such a fact can pass as weak or unanchored.",
  "The trace follows repeated values and unambiguous links. A conclusion that depends on an unsupported fact without repeating it is not traced.",
  "Supported means that a passage of the cited document contains the facts and most of the words. It does not mean the statement is a correct reading of that passage: a real number from another clause can pass, and so can a guess that sounds like a standard clause.",
  "Text in images, footnotes, headers and text boxes is not read, so a fact found only there is reported as absent.",
  "Word matching is English only.",
];
