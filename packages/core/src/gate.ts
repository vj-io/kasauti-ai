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
  const { maxUngrounded = 0, maxTainted = 0, minGroundedPct, failOnIdCollision = false } = policy;
  const s = result.summary, violations: Violation[] = [], notes: string[] = [];
  const fail = (rule: string, actual: number | null, limit: number | null, message: string) => violations.push({ rule, actual, limit, message });
  // An empty check must not read as a pass.
  if (s.observations === 0) fail("nothing_to_check", 0, null, "The board has no observations, so nothing was checked. Record findings with their source documents, then run the gate again.");
  if (s.observations_ungrounded > maxUngrounded) fail("maxUngrounded", s.observations_ungrounded, maxUngrounded, `${s.observations_ungrounded} unsupported observations (limit ${maxUngrounded}).`);
  if (s.tainted_derived_entries > maxTainted) fail("maxTainted", s.tainted_derived_entries, maxTainted, `${s.tainted_derived_entries} derived entries rest on unsupported observations (limit ${maxTainted}).`);
  if (minGroundedPct !== undefined && s.observations_grounded_pct < minGroundedPct) fail("minGroundedPct", s.observations_grounded_pct, minGroundedPct, `${s.observations_grounded_pct}% of observations are supported (minimum ${minGroundedPct}%).`);
  if (failOnIdCollision && s.entries_sharing_an_id > 0) fail("failOnIdCollision", s.entries_sharing_an_id, 0, `${s.entries_sharing_an_id} entries share an ID with another entry.`);
  const uncited = s.observation_verdicts["no_document"] ?? 0;
  if (uncited) notes.push(`${uncited} observations name no document, so they could not be checked.`);
  return { pass: violations.length === 0, violations, notes };
}

export interface Passage { document: string; segment: number; text: string }
export interface SafeEntry { id: string; uid: string; index: number; type: string; verdict: Verdict; content: string; passages: Passage[] }
export interface SafeContext {
  entries: SafeEntry[];
  /** Entries that qualified, before max_entries was applied. */
  available: number;
  withheld: Record<string, unknown> & { total: number; examples: { id: string; uid: string; verdict: Verdict | "inactive"; content: string }[] };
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
  const severity = ["ungrounded", "tainted", "misattributed?"];
  const held: { index: number; why: Verdict | "inactive" }[] = [];
  for (const r of result.entries) {
    const entry = board.entries[r.index]!;
    const usable = r.verdict === "grounded" || (includeWeak && r.verdict === "weak");
    const active = entry.status !== "retracted" && entry.status !== "superseded";
    if (usable && active) {
      let score = 0;
      if (wanted.size) for (const t of toks(entry.content)) if (wanted.has(t)) score++;
      kept.push({ index: r.index, score });
    } else {
      const why = usable ? "inactive" : r.verdict;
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
