// Pass/fail policy, and the context an agent may safely build an answer from.
import { toks } from "./tokens.js";
import type { AssayResult, Board, GatePolicy, Sources, Verdict } from "./types.js";

export interface Violation { rule: string; actual: number | null; limit: number | null; message: string }
export interface GateResult { pass: boolean; violations: Violation[]; notes: string[] }

/** Validate an untrusted policy object. Throws a message that says what to change. */
export function parsePolicy(json: unknown): GatePolicy {
  if (typeof json !== "object" || json === null || Array.isArray(json)) throw new Error("The policy must be a JSON object, for example {\"maxUngrounded\": 0}.");
  const rules: Record<keyof GatePolicy, (v: unknown) => boolean> = {
    maxUngrounded: (v) => Number.isInteger(v) && (v as number) >= 0,
    maxTainted: (v) => Number.isInteger(v) && (v as number) >= 0,
    maxUnconfirmed: (v) => Number.isInteger(v) && (v as number) >= 0,
    minGroundedPct: (v) => typeof v === "number" && v >= 0 && v <= 100,
    failOnIdCollision: (v) => typeof v === "boolean",
  };
  for (const [key, value] of Object.entries(json)) {
    if (!Object.hasOwn(rules, key)) throw new Error(`Unknown policy field "${key}". Use ${Object.keys(rules).join(", ")}.`);
    if (!rules[key as keyof GatePolicy](value)) throw new Error(`Policy field "${key}" has an invalid value: ${JSON.stringify(value)}. See schemas/gate-policy.schema.json.`);
  }
  return json as GatePolicy;
}

export function gate(result: AssayResult, policy: GatePolicy = {}): GateResult {
  const { maxUngrounded = 0, maxTainted = 0, maxUnconfirmed, minGroundedPct, failOnIdCollision = false } = policy;
  const live = (verdict: Verdict) => result.entries.filter((r) => r.verdict === verdict && !r.inactive).length;
  const ungrounded = live("ungrounded"), tainted = live("tainted");
  const s = result.summary, uncited = s.observation_verdicts["no_document"] ?? 0, violations: Violation[] = [], notes: string[] = [];
  const fail = (rule: string, actual: number | null, limit: number | null, message: string) => violations.push({ rule, actual, limit, message });
  // An empty check must not read as a pass.
  if (s.observations === uncited) fail("nothing_to_check", 0, null, "No observation names a source document, so nothing was checked. Record findings with the document they come from, then run the gate again.");
  if (ungrounded > maxUngrounded) fail("maxUngrounded", ungrounded, maxUngrounded, `${ungrounded} unsupported observation${ungrounded === 1 ? "" : "s"} (limit ${maxUngrounded}).`);
  if (tainted > maxTainted) fail("maxTainted", tainted, maxTainted, `${tainted} derived ${tainted === 1 ? "entry rests" : "entries rest"} on unsupported observations (limit ${maxTainted}).`);
  const unconfirmed = result.entries.filter((r) => r.unconfirmed && r.verdict !== "tainted" && !r.inactive).length;
  if (maxUnconfirmed !== undefined && unconfirmed > maxUnconfirmed) fail("maxUnconfirmed", unconfirmed, maxUnconfirmed, `${unconfirmed} derived entries state a number or section found in no source (limit ${maxUnconfirmed}).`);
  else if (unconfirmed) notes.push(`${unconfirmed} derived ${unconfirmed === 1 ? "entry states" : "entries state"} a number or section found in no source and not computed from the entry's other numbers. The safe context leaves ${unconfirmed === 1 ? "it" : "them"} out. Set maxUnconfirmed to fail on ${unconfirmed === 1 ? "it" : "them"}.`);
  const retired = result.entries.filter((r) => r.inactive && (r.verdict === "ungrounded" || r.verdict === "tainted")).length;
  if (retired) notes.push(`${retired} unsupported or tainted ${retired === 1 ? "entry is" : "entries are"} not counted, because the board marks ${retired === 1 ? "it" : "them"} as superseded or retracted.`);
  if (minGroundedPct !== undefined && s.observations_grounded_pct < minGroundedPct) fail("minGroundedPct", s.observations_grounded_pct, minGroundedPct, `${s.observations_grounded_pct}% of observations are supported (minimum ${minGroundedPct}%).`);
  if (failOnIdCollision && s.entries_sharing_an_id > 0) fail("failOnIdCollision", s.entries_sharing_an_id, 0, `${s.entries_sharing_an_id} entries share an ID with another entry.`);
  if (uncited) notes.push(`${uncited} ${uncited === 1 ? "observation names" : "observations name"} no document, so ${uncited === 1 ? "it" : "they"} could not be checked.`);
  const headings = result.entries.filter((r) => r.heading_only).length;
  if (headings) notes.push(`${headings} ${headings === 1 ? "observation is" : "observations are"} filed under a line of the contents page, where the agent may have seen a heading and no text. The safe context leaves ${headings === 1 ? "it" : "them"} out.`);
  return { pass: violations.length === 0, violations, notes };
}

export interface Passage { document: string; segment: number; text: string }
export interface SafeEntry { id: string; uid: string; index: number; type: string; verdict: Verdict; content: string; passages: Passage[] }
/** Why an entry is held back: its verdict, or a reason that applies to supported entries. */
export type Withheld = Verdict | "inactive" | "heading_only" | "unconfirmed";
export interface SafeContext {
  entries: SafeEntry[];
  /** Entries that qualified, before max_entries was applied. */
  available: number;
  withheld: Record<string, unknown> & { total: number; examples: { id: string; uid: string; verdict: Withheld; content: string }[] };
}

export interface SafeContextOptions { query?: string; maxEntries?: number; includeWeak?: boolean }

export const passagesOf = (sources: Sources, refs: [string, number][]): Passage[] =>
  refs.flatMap(([document, segment]) => {
    const text = Object.hasOwn(sources, document) ? sources[document]![segment] : undefined;
    return text === undefined ? [] : [{ document, segment, text }];
  });

/** Supported entries with the passage behind each, and a count of everything held back. */
export function safeContext(board: Board, result: AssayResult, sources: Sources, options: SafeContextOptions = {}): SafeContext {
  const { query = "", maxEntries = 60, includeWeak = false } = options;
  const wanted = toks(query);
  const counts: Record<string, number> = {}, examples: SafeContext["withheld"]["examples"] = [];
  const kept: { index: number; score: number }[] = [];
  const severity = ["ungrounded", "tainted", "unconfirmed", "misattributed?"];
  const held: { index: number; why: Withheld }[] = [];
  for (const r of result.entries) {
    const entry = board.entries[r.index]!;
    const usable = r.verdict === "grounded" || (includeWeak && r.verdict === "weak");
    if (usable && !r.inactive && !r.heading_only && !r.unconfirmed) {
      let score = 0;
      if (wanted.size) for (const t of toks(entry.content)) if (wanted.has(t)) score++;
      kept.push({ index: r.index, score });
    } else {
      const why = !usable ? r.verdict : r.inactive ? "inactive" : r.unconfirmed ? "unconfirmed" : "heading_only";
      counts[why] = (counts[why] ?? 0) + 1;
      held.push({ index: r.index, why });
    }
  }
  kept.sort((a, b) => b.score - a.score || a.index - b.index);
  const rank = (w: string) => (severity.indexOf(w) + severity.length + 1) % (severity.length + 1);
  held.sort((a, b) => rank(a.why) - rank(b.why) || a.index - b.index);
  for (const { index, why } of held.slice(0, 5)) {
    const r = result.entries[index]!;
    examples.push({ id: r.id, uid: r.uid, verdict: why, content: board.entries[index]!.content });
  }
  return {
    entries: kept.slice(0, Math.max(0, maxEntries)).map(({ index }) => {
      const r = result.entries[index]!, e = board.entries[index]!;
      return { id: r.id, uid: r.uid, index, type: e.type, verdict: r.verdict, content: e.content, passages: passagesOf(sources, r.anchors) };
    }),
    available: kept.length,
    withheld: { total: held.length, ...counts, examples },
  };
}
