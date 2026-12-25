// Source index: integer weights, inverted index, per-document facts. Port of class Index.
import { fold, numbers, toks } from "./tokens.js";
import { compareCodePoints } from "./util.js";
import type { Sources } from "./types.js";

export interface Segment { doc: string; i: number; rank: number; tokens: Set<string> }

export interface Corpus {
  segments: Segment[];
  docs: Map<string, { numbers: Set<string>; text: string }>;
  allNumbers: Set<string>;
  vocab: Set<string>;
  /** token -> positions in `segments` */
  inverted: Map<string, number[]>;
  /** Integer milli-weight. Integers keep every sum exact and independent of order. */
  weight(token: string): number;
}

export const NUMBER_WEIGHT = 3;

export function buildCorpus(sources: Sources): Corpus {
  const names = Object.keys(sources);
  const rank = new Map([...names].sort(compareCodePoints).map((n, i) => [n, i]));
  const segments: Segment[] = [];
  const inverted = new Map<string, number[]>();
  const docs: Corpus["docs"] = new Map();
  const allNumbers = new Set<string>();
  const vocab = new Set<string>();
  for (const doc of names) {
    const docNumbers = new Set<string>();
    sources[doc]!.forEach((text, i) => {
      const tokens = toks(text), at = segments.length;
      segments.push({ doc, i, rank: rank.get(doc)!, tokens });
      for (const t of tokens) {
        const list = inverted.get(t);
        if (list) list.push(at); else inverted.set(t, [at]);
      }
      for (const n of numbers(text)) { docNumbers.add(n); allNumbers.add(n); }
    });
    const text = fold(sources[doc]!.join(" ")).replace(/\s+/g, " ").toLowerCase();
    docs.set(doc, { numbers: docNumbers, text });
    for (const [w] of text.matchAll(/[a-z]+/g)) vocab.add(w);
  }
  const N = Math.max(1, segments.length);
  const milli = (df: number) => Math.round(1000 * Math.log(1 + N / df));
  const unseen = milli(1);
  const cache = new Map<string, number>();
  for (const [t, list] of inverted) cache.set(t, milli(list.length) * (isNumeric(t) ? NUMBER_WEIGHT : 1));
  return {
    segments, docs, allNumbers, vocab, inverted,
    weight: (t) => cache.get(t) ?? unseen * (isNumeric(t) ? NUMBER_WEIGHT : 1),
  };
}

const isNumeric = (t: string) => t[0] === "#" || t[0] === "%";
