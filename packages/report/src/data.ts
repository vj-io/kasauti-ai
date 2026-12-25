// What the page carries: the board and the result as rows with shared strings, and only the passages some entry points at.
import type { AssayResult, Board, EntryType, SegmentRef, Sources, Verdict } from "@kasauti/core";

type Row = [
  id: string, type: number, content: string, document: number, section: number, evidence: string, worker: number, iteration: number,
  confidence: number | null, status: number, supports: string[], hasSource: 0 | 1,
  uid: string, verdict: number, coverage: number, anchors: [number, number][], flags: string[], poison: string[], tainted_by: number[],
];
export interface Packed {
  title: string; sourceText: boolean; task: string; strings: string[]; rows: Row[];
  head: Omit<AssayResult, "entries">; passages: [document: number, segment: number, text: string][];
}
/** Everything a view needs, in the shapes core works with. */
export interface Context { title: string; sourceText: boolean; board: Board; result: AssayResult; sources: Sources }

export function pack({ title, sourceText, board, result, sources }: Context): Packed {
  const strings: string[] = [], known = new Map<string, number>();
  const ref = (s: string | null): number => {
    if (s === null) return -1;
    if (!known.has(s)) known.set(s, strings.push(s) - 1);
    return known.get(s)!;
  };
  const passages = new Map<string, Packed["passages"][number]>();
  const rows = result.entries.map((r): Row => {
    const e = board.entries[r.index]!;
    const anchors = r.anchors.map(([doc, i]): [number, number] => {
      const text = sourceText && Object.hasOwn(sources, doc) ? sources[doc]![i] : undefined;
      if (text !== undefined) passages.set(`${ref(doc)}:${i}`, [ref(doc), i, text]);
      return [ref(doc), i];
    });
    return [
      // An evidence quote is document text too, so it goes when source text is left out.
      e.id, ref(e.type), e.content, ref(e.source?.document ?? null), ref(e.source?.section ?? null), sourceText ? e.source?.evidence ?? "" : "", ref(e.worker), e.iteration,
      e.confidence, ref(e.status), e.supports, e.source ? 1 : 0,
      r.uid, ref(r.verdict), r.coverage, anchors, r.flags, r.poison, r.tainted_by,
    ];
  });
  const { entries: _, ...head } = result;
  return { title, sourceText, task: board.task, strings, rows, head, passages: [...passages.values()] };
}

export function unpack(p: Packed): Context {
  const at = (i: number) => (i < 0 ? null : p.strings[i]!);
  // Passages keep their original segment numbers, so each document is a sparse array.
  const sources = new Map<string, string[]>();
  for (const [doc, i, text] of p.passages) {
    const name = at(doc)!;
    if (!sources.has(name)) sources.set(name, []);
    sources.get(name)![i] = text;
  }
  return {
    title: p.title, sourceText: p.sourceText, sources: Object.fromEntries(sources),
    board: {
      task: p.task,
      entries: p.rows.map(([id, type, content, document, section, evidence, worker, iteration, confidence, status, supports, hasSource]) => ({
        id, type: at(type) as EntryType, content, source: hasSource ? { document: at(document), section: at(section), evidence } : null,
        worker: at(worker)!, iteration, confidence, status: at(status)!, supports,
      })),
    },
    result: {
      ...p.head,
      entries: p.rows.map(([id, , , , , , , , , , , , uid, verdict, coverage, anchors, flags, poison, tainted_by], index) => ({
        index, id, uid, verdict: at(verdict) as Verdict, coverage, anchors: anchors.map(([d, i]): SegmentRef => [at(d)!, i]), alternates: [], flags, poison, tainted_by,
      })),
    },
  };
}

/** JSON for a non-executing script element: nothing in it can close the element or end a line. */
export const embed = (value: unknown): string =>
  JSON.stringify(value).replace(/[<\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
