// The assay: verdict per entry, taint trace, summary. Port of assay().
import { MAX_ANCHORS } from "./anchor.js";
import { checkEntry } from "./checks.js";
import { buildCorpus, NUMBER_WEIGHT } from "./corpus.js";
import { headingOnly } from "./origin.js";
import { hardNumbers, words } from "./tokens.js";
import type { AssayOptions, AssayResult, Board, Entry, EntryResult, Sources } from "./types.js";
import { roundHalfEven, sha256, utf8 } from "./util.js";

export const VERSION = "0.1.0";
const TAINT_MIN_SHARED_WORDS = 2;

export function assay(board: Board, sources: Sources, options: AssayOptions = {}): AssayResult {
  const corpus = buildCorpus(sources);
  const uid = uidFactory();
  const results: EntryResult[] = board.entries.map((e, index) => {
    const { verdict, ...rest } = checkEntry(corpus, e);
    return { index, id: e.id, uid: uid(e), verdict, ...rest, tainted_by: [] };
  });
  traceTaint(board.entries, results);
  for (const i of headingOnly(board, sources, corpus)) results[i]!.heading_only = true;
  board.entries.forEach((e, i) => { if (e.status === "superseded" || e.status === "retracted") results[i]!.inactive = true; });
  return {
    kasauti_version: VERSION,
    options: { covGrounded: 0.6, covWeak: 0.4, numberWeight: NUMBER_WEIGHT, maxAnchors: MAX_ANCHORS },
    sources: Object.keys(sources).map((name) => {
      const file = options.files && Object.hasOwn(options.files, name) ? options.files[name]! : describe(sources[name]!);
      return { name, sha256: file.sha256, bytes: file.bytes, segments: sources[name]!.length };
    }),
    summary: summarise(board.entries, results, corpus.segments.length),
    entries: results,
  };
}

function describe(segments: string[]) {
  const bytes = utf8(segments.join("\n"));
  return { sha256: sha256(bytes), bytes: bytes.length };
}

/** Content-derived ID. A repeated entry gets a counter, so uids stay unique within a board. */
function uidFactory() {
  const seen = new Map<string, number>();
  return (e: Entry): string => {
    const key = [e.type, e.content, e.source?.document ?? "", e.worker, e.iteration].join("\n");
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return sha256(n === 1 ? key : `${key}\n#${n}`).slice(0, 16);
  };
}

/** Mark derived entries that restate an unsupported value, or rest only on unsupported entries. */
function traceTaint(entries: Entry[], results: EntryResult[]) {
  const poisoned = new Map<string, { index: number; words: Set<string> }[]>();
  const byId = new Map<string, number[]>();
  entries.forEach((e, index) => {
    push(byId, e.id, index);
    const r = results[index]!;
    if (r.verdict !== "ungrounded" || !r.poison.length) return;
    const w = words(e.content);
    for (const t of r.poison) push(poisoned, t, { index, words: w });
  });
  const unsupported = new Set(results.filter((r) => r.verdict === "ungrounded").map((r) => r.index));
  const tainted: [EntryResult, number[]][] = [];
  entries.forEach((e, index) => {
    if (e.type === "observation") return;
    const by = new Set<number>(), own = words(e.content);
    for (const t of hardNumbers(e.content)) {
      for (const p of poisoned.get(t) ?? []) {
        let shared = 0;
        for (const w of own) if (p.words.has(w) && ++shared >= TAINT_MIN_SHARED_WORDS) break;
        if (shared >= TAINT_MIN_SHARED_WORDS) by.add(p.index);
      }
    }
    for (const id of e.supports) {
      const targets = byId.get(id) ?? []; // IDs collide, so follow a link only when every candidate is unsupported
      if (targets.length && targets.every((t) => unsupported.has(t))) for (const t of targets) by.add(t);
    }
    if (by.size) tainted.push([results[index]!, [...by].sort((a, b) => a - b)]);
  });
  for (const [r, by] of tainted) { r.tainted_by = by; r.verdict = "tainted"; }
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value); else map.set(key, [value]);
}

const VERDICT_ORDER = ["grounded", "weak", "unanchored", "misattributed?", "ungrounded", "no_document"];

function summarise(entries: Entry[], results: EntryResult[], segments: number) {
  const observations = results.filter((r) => entries[r.index]!.type === "observation");
  const verdicts: Record<string, number> = {};
  for (const v of VERDICT_ORDER) {
    const n = observations.filter((r) => r.verdict === v).length;
    if (n) verdicts[v] = n;
  }
  const ids = new Map<string, number>();
  for (const e of entries) ids.set(e.id, (ids.get(e.id) ?? 0) + 1);
  const edges = entries.flatMap((e) => e.supports);
  return {
    entries: entries.length,
    observations: observations.length,
    source_segments: Math.max(1, segments),
    observation_verdicts: verdicts,
    observations_grounded_pct: roundHalfEven((100 * (verdicts["grounded"] ?? 0)) / Math.max(1, observations.length), 1),
    observations_ungrounded: verdicts["ungrounded"] ?? 0,
    tainted_derived_entries: results.filter((r) => r.verdict === "tainted").length,
    observations_with_evidence_quote: observations.filter((r) => entries[r.index]!.source?.evidence).length,
    entries_sharing_an_id: [...ids.values()].filter((n) => n > 1).reduce((a, b) => a + b, 0),
    unique_ids: ids.size,
    supports_edges: edges.length,
    supports_edges_ambiguous_target: edges.filter((id) => (ids.get(id) ?? 0) > 1).length,
    confidence_ge_0_9: entries.filter((e) => e.confidence !== null && e.confidence >= 0.9).length,
  };
}
