// Retro-anchoring: greedy weighted set cover of an entry by source segments. Port of anchor().
import type { Corpus, Segment } from "./corpus.js";
import { toks } from "./tokens.js";
import type { SegmentRef } from "./types.js";

export const MAX_ANCHORS = 3;
const CANDIDATE_POOL = 80;
const MAX_ALTERNATES = 8;

export interface Anchoring { anchors: SegmentRef[]; alternates: SegmentRef[]; covered: number; mass: number }

/** All comparisons are on integers and every order is fixed, so the result never varies. */
export function anchor(corpus: Corpus, content: string, doc: string | null): Anchoring {
  const entry = toks(content);
  let mass = 0;
  const score = new Map<number, number>();
  for (const t of entry) {
    const w = corpus.weight(t);
    mass += w;
    for (const at of corpus.inverted.get(t) ?? []) {
      if (doc !== null && corpus.segments[at]!.doc !== doc) continue;
      score.set(at, (score.get(at) ?? 0) + w);
    }
  }
  const pool = [...score]
    .sort(([a, x], [b, y]) => {
      const p = corpus.segments[a]!, q = corpus.segments[b]!;
      return y - x || p.rank - q.rank || p.i - q.i;
    })
    .slice(0, CANDIDATE_POOL)
    .map(([at]) => corpus.segments[at]!);

  const overlap = (tokens: Set<string>, s: Segment) => {
    let sum = 0;
    for (const t of tokens) if (s.tokens.has(t)) sum += corpus.weight(t);
    return sum;
  };
  const remaining = new Set(entry), chosen: Segment[] = [];
  let covered = 0;
  while (chosen.length < MAX_ANCHORS) {
    let best: Segment | null = null, gain = 0;
    for (const s of pool) {
      const g = overlap(remaining, s);
      if (g > gain) { best = s; gain = g; } // strict: the earliest segment wins a tie
    }
    if (!best || gain * 100 < 8 * mass) break; // a further anchor must add at least 8% of the weight
    chosen.push(best);
    covered += gain;
    for (const t of best.tokens) remaining.delete(t);
  }
  let alternates: Segment[] = [];
  if (chosen.length) {
    const top = overlap(entry, chosen[0]!);
    alternates = pool.filter((s) => !chosen.includes(s) && overlap(entry, s) * 10 >= 9 * top).slice(0, MAX_ALTERNATES);
  }
  const ref = (s: Segment): SegmentRef => [s.doc, s.i];
  return { anchors: chosen.map(ref), alternates: alternates.map(ref), covered, mass };
}
