// Which words of a claim or passage to mark. Core decides what a word or a value is, so a mark never disagrees with a verdict.
import { numbers, words, type EntryResult } from "@kasauti/core";

export type Mark = "found" | "missing" | "elsewhere" | "unseen";
export interface Span { text: string; mark?: Mark }
export interface Facts {
  /** Tokens of the other side: of the passages when marking a claim, of the claim when marking a passage. */
  found?: Set<string>;
  missing?: Set<string>; elsewhere?: Set<string>; unseen?: Set<string>;
  /** Section-style references as the flags spell them, for example "Section 6.15". */
  missingRefs?: string[]; elsewhereRefs?: string[];
}

/** The checkable facts of one entry that its flags dispute. */
export function disputed(r: EntryResult): Facts {
  const values = (kind: string) => r.flags.filter((f) => f.startsWith(`${kind}:`)).flatMap((f) => f.slice(kind.length + 1).split(","));
  return {
    missing: new Set(r.poison), elsewhere: new Set(values("number_only_in_other_doc").map((v) => `#${v}`)), unseen: new Set(values("term_absent_from_all_sources")),
    missingRefs: values("nonexistent_ref"), elsewhereRefs: values("ref_in_other_doc"),
  };
}

// A number with the word after it, which may be its unit, or a word.
const RUN = /\$?\p{Nd}+(?:,+\p{Nd}+)*(?:\.\p{Nd}+)?(?:\s?(?:%|\p{L}+))?|\p{L}[\p{L}\p{M}'-]*/gu;

export function annotate(text: string, facts: Facts): Span[] {
  const marks: { start: number; end: number; mark: Mark }[] = [];
  const refs = (list: string[] = [], mark: Mark) => {
    for (const ref of new Set(list)) {
      const pattern = ref.split(/\s+/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
      for (const m of text.matchAll(new RegExp(`${pattern}(?![\\p{Nd}])`, "gu"))) marks.push({ start: m.index, end: m.index + m[0].length, mark });
    }
  };
  refs(facts.missingRefs, "missing");
  refs(facts.elsewhereRefs, "elsewhere");
  const taken = [...marks].sort((a, b) => a.start - b.start);
  let next = 0;
  RUN.lastIndex = 0;
  for (let m = RUN.exec(text); m; m = RUN.exec(text)) {
    let run = m[0];
    const start = m.index;
    while (next < taken.length && taken[next]!.end <= start) next++;
    if (next < taken.length && taken[next]!.start < start + run.length) { RUN.lastIndex = taken[next]!.end; continue; }
    let mark: Mark | undefined;
    if (/\p{Nd}/u.test(run)) {
      const bare = run.replace(/\s?\p{L}+$/u, ""), alone = numbers(bare);
      let all = [...numbers(run)];
      const scaled = all.some((t) => !alone.has(t)); // the word was a unit: "$94 million", "25 bps"
      if (!scaled) { run = bare; RUN.lastIndex = start + run.length; all = [...alone]; }
      // "$50 million" also yields 50. That part alone is no match, but every form of a percentage is.
      const forms = scaled && !all.some((t) => t[0] === "%") ? all.slice(0, 1) : all;
      if (all.some((t) => facts.missing?.has(t))) mark = "missing";
      else if (all.some((t) => facts.elsewhere?.has(t))) mark = "elsewhere";
      else if (forms.some((t) => facts.found?.has(t))) mark = "found";
    } else if (facts.unseen?.has(run)) mark = "unseen";
    else for (const w of words(run)) if (facts.found?.has(w)) mark = "found";
    if (mark) marks.push({ start, end: start + run.length, mark });
  }
  marks.sort((a, b) => a.start - b.start);
  const out: Span[] = [];
  let at = 0;
  for (const { start, end, mark } of marks) {
    const gap = text.slice(at, start), last = out.at(-1);
    if (last?.mark === "found" && mark === "found" && /^\s*$/.test(gap)) last.text += gap + text.slice(start, end); // one mark for a matched phrase
    else {
      if (gap) out.push({ text: gap });
      out.push({ text: text.slice(start, end), mark });
    }
    at = end;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
