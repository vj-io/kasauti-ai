// The certificate: everything a reader needs to follow a verdict, as data and as Markdown.
import { explainFlags, LIMITS, meaningOf, VERDICTS } from "./explain.js";
import { passagesOf, type Passage } from "./gate.js";
import { HEADING_ONLY_NOTE } from "./origin.js";
import { words } from "./tokens.js";
import type { AssayResult, Board, Entry, EntryResult, Sources, SourceInfo, Summary, Verdict } from "./types.js";

export interface FlaggedEntry {
  index: number; id: string; uid: string; type: string; verdict: Verdict;
  content: string; document: string | null; section: string | null; worker: string; iteration: number;
  reasons: string[]; flags: string[]; nearest: Passage[];
  /** Supported observations about the same passage: what the board already had right. */
  board_already_had: { index: number; id: string; uid: string; content: string }[];
  tainted_by: number[];
}

export interface Certificate {
  kasauti_version: string;
  options: AssayResult["options"];
  assayed_at: string | null;
  task: string;
  sources: SourceInfo[];
  summary: Summary;
  flagged: FlaggedEntry[];
  trace: { index: number; id: string; content: string; from: { index: number; id: string; content: string }[]; more: number }[];
  hygiene: string[];
  limits: string[];
}

const wordCache = new WeakMap<Entry, Set<string>>();
const wordsOf = (e: Entry) => { let w = wordCache.get(e); if (!w) wordCache.set(e, (w = words(e.content))); return w; };

/** Supported observations anchored within one segment of this entry's best passage, closest wording first. */
export function supportedSiblings(board: Board, result: AssayResult, index: number, max = 3): number[] {
  const own = result.entries[index]!, top = own.anchors[0];
  if (!top) return [];
  const mine = wordsOf(board.entries[index]!);
  return result.entries
    .filter((r) => r.verdict === "grounded" && r.index !== index && board.entries[r.index]!.type === "observation" &&
      r.anchors[0]?.[0] === top[0] && Math.abs(r.anchors[0][1] - top[1]) <= 1)
    .map((r) => {
      let shared = 0;
      for (const w of wordsOf(board.entries[r.index]!)) if (mine.has(w)) shared++;
      return { index: r.index, shared };
    })
    .filter((c) => c.shared >= 2)
    .sort((a, b) => b.shared - a.shared || a.index - b.index)
    .slice(0, max)
    .map((c) => c.index);
}

/** A conclusion may rest on thousands of observations. The certificate names this many of them, and counts the rest. */
const MAX_ROOTS = 20;

/** Verdicts that mean "do not rely on this", most serious first. */
export const FLAGGED_VERDICTS: Verdict[] = ["ungrounded", "tainted", "misattributed?", "unanchored"];

export function flaggedEntry(board: Board, result: AssayResult, sources: Sources, r: EntryResult, sourceText = true): FlaggedEntry {
  const e = board.entries[r.index]!;
  const reasons = explainFlags(r.flags);
  if (r.tainted_by.length) reasons.unshift(`It rests on ${r.tainted_by.length === 1 ? "an unsupported observation" : `${r.tainted_by.length} unsupported observations`}.`);
  if (!reasons.length) reasons.push(meaningOf(r));
  if (r.heading_only) reasons.push(HEADING_ONLY_NOTE);
  const siblings = r.verdict === "ungrounded" ? supportedSiblings(board, result, r.index) : [];
  return {
    index: r.index, id: r.id, uid: r.uid, type: e.type, verdict: r.verdict, content: e.content,
    document: e.source?.document ?? null, section: e.source?.section ?? null, worker: e.worker, iteration: e.iteration,
    reasons, flags: r.flags, nearest: sourceText ? passagesOf(sources, r.anchors) : [],
    board_already_had: siblings.map((i) => ({ index: i, id: result.entries[i]!.id, uid: result.entries[i]!.uid, content: board.entries[i]!.content })),
    tainted_by: r.tainted_by,
  };
}

export function toCertificate(
  result: AssayResult, board: Board, sources: Sources, options: { sourceText?: boolean; assayedAt?: string } = {},
): Certificate {
  const s = result.summary, brief = (i: number) => ({ index: i, id: result.entries[i]!.id, content: board.entries[i]!.content });
  const flagged = FLAGGED_VERDICTS.flatMap((v) => result.entries.filter((r) => r.verdict === v));
  return {
    kasauti_version: result.kasauti_version, options: result.options, assayed_at: options.assayedAt ?? null, task: board.task,
    sources: result.sources, summary: s,
    flagged: flagged.map((r) => flaggedEntry(board, result, sources, r, options.sourceText ?? true)),
    trace: result.entries.filter((r) => r.tainted_by.length).map((r) => ({ ...brief(r.index), from: r.tainted_by.slice(0, MAX_ROOTS).map(brief), more: Math.max(0, r.tainted_by.length - MAX_ROOTS) })),
    hygiene: [
      `${n(s.observations_with_evidence_quote)} of ${n(s.observations)} observations carry an evidence quote.`,
      `${n(s.entries_sharing_an_id)} of ${n(s.entries)} entries share an ID with another entry.`,
      `${n(s.supports_edges_ambiguous_target)} of ${n(s.supports_edges)} support links point to an ID that several entries use.`,
      `${n(s.confidence_ge_0_9)} of ${n(s.entries)} entries state a confidence of 0.9 or more.`,
      `${n(result.entries.filter((r) => r.heading_only).length)} of ${n(s.observations)} observations are filed under a line of the contents page. Treat them as unread, whatever their verdict.`,
      `${n(result.entries.filter((r) => r.unconfirmed && r.verdict !== "tainted").length)} derived entries state a number or section found in no source and not computed from their other numbers.`,
    ],
    limits: LIMITS,
  };
}

const n = (x: number) => String(x).replace(/\B(?=(\d{3})+$)/g, ",");

/** Board and source text is untrusted: keep it on one line and inert in Markdown and in HTML renderers. */
const inert = (s: string) => s.replace(/\s+/g, " ").trim().replace(/[\\`*_{}[\]<>|#!~]/g, "\\$&");

export function toMarkdown(c: Certificate): string {
  const s = c.summary, v = (k: string) => n(s.observation_verdicts[k] ?? 0);
  const out = [
    "# Kasauti certificate", "",
    `Kasauti ${c.kasauti_version}. No model calls.${c.assayed_at ? ` Assayed ${c.assayed_at}.` : ""}`, "",
    "## Sources", "", "| File | Bytes | Segments | SHA-256 |", "|---|---:|---:|---|",
    ...c.sources.map((f) => `| ${inert(f.name)} | ${n(f.bytes)} | ${n(f.segments)} | \`${f.sha256}\` |`), "",
    "## Verdicts", "", `${n(s.entries)} entries, ${n(s.observations)} of them observations.`, "",
    "| Verdict | Observations | Meaning |", "|---|---:|---|",
    ...(["grounded", "weak", "unanchored", "misattributed?", "ungrounded", "no_document"] as Verdict[]).map((k) => `| ${VERDICTS[k].label} | ${v(k)} | ${VERDICTS[k].meaning} |`), "",
    `Derived entries marked tainted: **${n(s.tainted_derived_entries)}**`, "",
  ];
  if (c.trace.length) {
    out.push("## Trace", "", "Conclusions that repeat or rest on an unsupported observation.", "", "| Unsupported observation | Conclusion it reached |", "|---|---|");
    for (const t of c.trace) {
      for (const f of t.from) out.push(`| ${inert(f.id)} (#${f.index}): ${inert(f.content)} | ${inert(t.id)} (#${t.index}): ${inert(t.content)} |`);
      if (t.more) out.push(`| ${n(t.more)} more | ${inert(t.id)} (#${t.index}) |`);
    }
    out.push("");
  }
  out.push("## Flagged entries", "");
  if (!c.flagged.length) out.push("None.", "");
  for (const f of c.flagged) {
    out.push(`### ${VERDICTS[f.verdict].mark} ${VERDICTS[f.verdict].label}: ${inert(f.id)} (#${f.index})`, "", `> ${inert(f.content)}`, "",
      `- Cites: ${f.document ? inert(f.document) : "no document"}${f.section ? `, ${inert(f.section)}` : ""}`,
      ...f.reasons.map((r) => `- ${inert(r)}`),
      ...f.nearest.slice(0, 1).map((p) => `- Nearest passage, ${inert(p.document)} segment ${p.segment}: “${inert(p.text)}”`),
      ...f.board_already_had.slice(0, 1).map((b) => `- The board already held a supported entry on this passage, ${inert(b.id)} (#${b.index}): “${inert(b.content)}”`), "");
  }
  out.push("## Hygiene", "", ...c.hygiene.map((h) => `- ${h}`), "", "## Limits", "", ...c.limits.map((l) => `- ${l}`), "");
  return out.join("\n");
}
