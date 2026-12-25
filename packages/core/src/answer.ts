// Check any text, such as a chatbot's answer, against documents. No board needed.
import { assay } from "./assay.js";
import { amounts, expand, grouped, plain, scaled, uses } from "./amounts.js";
import { derivable } from "./checks.js";
import { explainFlags } from "./explain.js";
import { passagesOf, type Passage } from "./gate.js";
import { bareDigits, formatNumber, hardNumbers, numbers, words } from "./tokens.js";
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
  const plainSources = merged.map(plain), known = new Set(plainSources.flatMap((s) => [...numbers(s)])), counts: Record<string, number> = {};
  // The 3 of "3. Licence fee" counts nothing, so it cannot support "3 lakh".
  const unnumbered = plainSources.map((s) => s.replace(/^\s*\(?\d{1,2}[.)]\s+/, "")), stated = new Set(unnumbered.flatMap((s) => [...numbers(s)])), use = uses(unnumbered);
  const read = (text: string) => expand(plain(text), (n) => known.has(`#${formatNumber(n)}`));
  const result = assay({ task: "", entries: entries.map((e) => ({ ...e, content: read(e.content) })) }, { [ALL]: plainSources });
  const values = [...stated].filter((t) => t[0] === "#").map((t) => Number(t.slice(1)));
  const checked = result.entries.map((r, i): CheckedSentence => {
    const text = parts[i]!, content = read(text), found = amounts(content);
    const notes: string[] = [], missing: string[] = [], absent = new Set(r.poison);
    const others = [...numbers(content)].filter((t) => t[0] === "#" && known.has(t)).map((t) => Number(t.slice(1)));
    for (const a of found) {
      const units = use.get(a.value);
      // "2 years" in a document confirms "24 months". One digit occurs everywhere, so it needs its own unit in a document.
      if (units?.has(a.unit)) { absent.delete(`#${formatNumber(a.shown)}`); continue; }
      const loose = a.shown >= 10 || !Number.isInteger(a.shown) || (a.value !== a.shown && "₹$€£".includes(a.unit)); // "Rs 9 lakh" is a long number too
      const about = a.unit === "month" ? `${a.value * 30} day` : a.unit === "day" && a.value % 30 === 0 ? `${a.value / 30} month` : ""; // 90 days, said as three months
      if (about && use.get(Number(about.split(" ")[0]))?.has(about.split(" ")[1]!)) {
        notes.push(`The documents say ${about}s, not "${a.written}". That is about the same, not exactly.`);
        absent.delete(`#${formatNumber(a.shown)}`);
        continue;
      }
      // Without a unit in the documents it may be the same amount. Absent altogether, the assay reports it. With another unit only, it is not this amount.
      if (loose && (units?.has("") || !known.has(`#${formatNumber(a.shown)}`))) continue;
      if (a.value !== a.shown && absent.has(`#${formatNumber(a.value)}`)) continue; // "₹1,410 lakh": explained below, by scale
      if (loose || units || values.includes(a.shown) || (a.unit === "%" && known.has(`#${formatNumber(a.value / 100)}`)) || derivable(a.shown, others.filter((v) => v !== a.shown))) notes.push(`No source document says "${a.written}". Check it yourself.`);
      else missing.push(`"${a.written}" does not appear in any source document.`);
    }
    for (const [f, mag, decimals] of scaled(content)) {
      const token = `#${formatNumber(f * mag)}`, near = values.find((v) => Math.abs(v - f * mag) <= (mag / 10 ** decimals) / 2);
      if (!absent.has(token)) continue;
      if (near !== undefined) notes.push(`${grouped(f * mag)} is a rounded figure. The documents say ${grouped(near)}.`);
      else if (stated.has(`#${formatNumber(f)}`)) notes.push(`The documents have ${f}, but not with this unit beside it. The unit may stand in a column heading. Check it yourself.`);
      else continue;
      absent.delete(token); absent.delete(`#${formatNumber(f)}`);
    }
    const bare = bareDigits(content, known), hard = [...hardNumbers(content)];
    const computed = hard.filter((t) => !known.has(t) && !bare.has(t) && !r.poison.includes(t));
    if (computed.length) notes.push(`${computed.map((t) => grouped(Number(t.slice(1)))).join(", ")}: not in the documents, but it follows from other numbers in this sentence. Check the calculation.`);
    const flags = r.flags.flatMap((f) => (!f.startsWith("number_absent") ? [f] : absent.size ? [`number_absent_from_all_sources:${[...absent].map((t) => t.slice(1)).join(",")}`] : []));
    let verdict: CheckedSentence["verdict"] = r.verdict;
    if (missing.length) verdict = "ungrounded";
    else if (r.poison.length && !absent.size && !flags.some((f) => f.startsWith("nonexistent_ref"))) verdict = r.coverage >= 0.6 ? "grounded" : r.coverage >= 0.4 ? "weak" : "unanchored";
    if (verdict === "grounded" && (notes.length || flags.length)) verdict = "weak";
    if (!found.length && !flags.length && !hard.length && words(content).size < 3) verdict = "context";
    counts[verdict] = (counts[verdict] ?? 0) + 1;
    return { text, verdict, reasons: [...explainFlags(flags), ...missing, ...notes], passages: passagesOf(sources, r.anchors.map(([, j]) => refs[j]!)) };
  });
  return { sentences: checked, counts };
}
