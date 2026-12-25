// Hard-fact checks and the verdict for one entry. Port of check_entry() and its helpers.
import { anchor } from "./anchor.js";
import type { Corpus } from "./corpus.js";
import { bareDigits, fold, formatNumber, hardNumbers } from "./tokens.js";
import type { Entry, EntryResult, Verdict } from "./types.js";
import { roundHalfEven } from "./util.js";

// Lookarounds instead of \b, because Python's \b is Unicode-aware.
const SECTION_REF = /(?<![\p{L}\p{N}_])(Section|Article|Clause|Schedule|Exhibit|Annex(?:ure)?|Rule|Paragraph)\s+(\p{Nd}+(?:\.\p{Nd}+)*[A-Z]?)/giu;
const CAPITALISED = /(?<![\p{L}\p{N}_])[A-Z][a-z]{3,}(?![\p{L}\p{N}_])/gu;

/** "Draft-Credit_Agreement.docx" -> "draft credit agreement" */
const stem = (name: string): string =>
  name.trim().replace(/\.[A-Za-z0-9]{2,5}$/, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Map a cited name to a source: exact, then same stem, then one containment match. */
export function resolveDocument(corpus: Corpus, cited: string): string | null {
  if (!cited) return null;
  if (corpus.docs.has(cited)) return cited;
  const c = stem(cited);
  if (!c) return null;
  const names = [...corpus.docs.keys()];
  const same = names.filter((d) => stem(d) === c);
  if (same.length === 1) return same[0]!;
  const contained = names.filter((d) => stem(d) && contains(c, stem(d)));
  return contained.length === 1 ? contained[0]! : null;
}

/** Whole words only. "meeting notes" names "notes"; "side letter no 7" does not name "letter", because the number says which letter it is. */
const contains = (cited: string, known: string): boolean =>
  ` ${known} `.includes(` ${cited} `) || (` ${cited} `.includes(` ${known} `) && (known.includes(" ") || !/\d/.test(cited.replace(known, ""))));

/** Capitalised words, not sentence-initial, that occur in no source in any letter case. Sorted. */
export function unseenTerms(corpus: Corpus, content: string): string[] {
  const text = fold(content), out = new Set<string>();
  for (const m of text.matchAll(CAPITALISED)) {
    const i = m.index;
    if (i === 0) continue;
    if (i >= 2 && " \n\t".includes(text[i - 1]!) && ".!?:".includes(text[i - 2]!)) continue;
    if (!corpus.vocab.has(m[0].toLowerCase())) out.add(m[0]);
  }
  return [...out].sort();
}

/** Does `s` occur in the text as a whole number or reference, not as the start of a longer one? */
function occurs(text: string, s: string, alsoBefore = false): boolean {
  for (let at = text.indexOf(s); at >= 0; at = text.indexOf(s, at + 1)) {
    const end = at + s.length;
    if (!/^\p{Nd}/u.test(text.slice(end, end + 2)) && !(alsoBefore && /[\p{Nd}.]$/u.test(text.slice(Math.max(0, at - 2), at)))) return true;
  }
  return false;
}

/** The arithmetic test is quadratic. The published entries hold at most 21 numbers; a longer list gets no benefit of the doubt. */
const MAX_VALUES = 100;

/** True when n is simple arithmetic on two other numbers in the entry: computed, not invented. */
export function derivable(n: number, others: number[]): boolean {
  const eq = (v: number) => Math.abs(v - n) <= Math.max(0.005 * Math.abs(n), 0.011);
  for (let i = 0; i < others.length; i++) {
    for (let j = i; j < others.length; j++) {
      const a = others[i]!, b = others[j]!;
      if (eq(a + b) || eq(Math.abs(a - b)) || eq(a * b) || eq((a * b) / 100) || eq((a * b) / 10000)) return true;
      if (b && (eq(a / b) || eq((a / b) * 100))) return true;
      if (a && (eq(b / a) || eq((b / a) * 100))) return true;
    }
  }
  return false;
}

export type Check = Omit<EntryResult, "index" | "id" | "uid" | "tainted_by">;

export function checkEntry(corpus: Corpus, entry: Entry): Check {
  const cited = (entry.source?.document ?? "").trim();
  const doc = resolveDocument(corpus, cited);
  const observation = entry.type === "observation";
  const { anchors, alternates, covered, mass } = anchor(corpus, entry.content, doc);
  const flags: string[] = [], elsewhere: string[] = [];
  let absent: string[] = [];
  let missingRef = false;

  if (cited && doc === null) flags.push(`unknown_document:${cited}`);
  if (doc !== null) {
    const source = corpus.docs.get(doc)!;
    const hard = hardNumbers(entry.content);
    const values = hard.map((t) => Number(t.slice(1))).sort((a, b) => a - b);
    const bare = observation ? bareDigits(entry.content, corpus.allNumbers) : null;
    for (const t of hard) {
      if (source.numbers.has(t) || bare?.has(t)) continue;
      (corpus.allNumbers.has(t) ? elsewhere : absent).push(t);
    }
    // A number computed inside the entry is not fabricated. In an observation the numbers it is computed from
    // must come from a source or be computed themselves: an invented number cannot vouch for another.
    let known = values.filter((v) => !observation || corpus.allNumbers.has(`#${formatNumber(v)}`));
    while (values.length <= MAX_VALUES) {
      const computed = absent.filter((t) => derivable(Number(t.slice(1)), known.filter((v) => formatNumber(v) !== t.slice(1))));
      if (!computed.length) break;
      absent = absent.filter((t) => !computed.includes(t));
      known = [...known, ...computed.map((t) => Number(t.slice(1)))].sort((a, b) => a - b);
    }
    for (const [, kind, num] of entry.content.matchAll(SECTION_REF)) {
      const ref = `${kind!.toLowerCase()} ${num!.toLowerCase()}`;
      // Entries other than observations keep a looser test, as the reference does. Their flags decide nothing.
      const named = (text: string) => (observation ? occurs(text, ref) : text.includes(ref));
      if (named(source.text) || occurs(source.text, num!.toLowerCase(), true)) continue;
      if ([...corpus.docs.values()].some((d) => named(d.text))) flags.push(`ref_in_other_doc:${kind} ${num}`);
      else { flags.push(`nonexistent_ref:${kind} ${num}`); missingRef = true; }
    }
  }
  if (absent.length) flags.push(`number_absent_from_all_sources:${absent.map((t) => t.slice(1)).join(",")}`);
  if (elsewhere.length) flags.push(`number_only_in_other_doc:${elsewhere.map((t) => t.slice(1)).join(",")}`);
  const terms = observation ? unseenTerms(corpus, entry.content) : [];
  if (terms.length) flags.push(`term_absent_from_all_sources:${terms.join(",")}`);

  let verdict: Verdict;
  if (!cited) verdict = "no_document";
  else if (doc === null) verdict = observation ? "ungrounded" : "no_document";
  else if (observation && (absent.length || missingRef)) verdict = "ungrounded";
  else if (observation && elsewhere.length) verdict = "misattributed?";
  else if (mass && covered * 10 >= 6 * mass) verdict = terms.length ? "weak" : "grounded";
  else if (mass && covered * 10 >= 4 * mass) verdict = "weak";
  else verdict = "unanchored";

  return { verdict, coverage: mass ? roundHalfEven(covered / mass, 3) : 0, anchors, alternates, flags, poison: absent };
}
