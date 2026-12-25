// The pass/fail policy, policy validation and the context an agent may answer from.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assay, gate, parsePolicy, safeContext, passagesOf, entry, board, cites } from "./helpers.mjs";

const result = (summary) => ({
  summary: { observations: 10, observations_ungrounded: 0, tainted_derived_entries: 0, observations_grounded_pct: 50, entries_sharing_an_id: 0, observation_verdicts: {}, ...summary },
  // The gate counts live entries, so the counts are backed by entries.
  entries: [["ungrounded", summary.observations_ungrounded], ["tainted", summary.tainted_derived_entries]].flatMap(([verdict, n = 0]) => Array.from({ length: n }, () => ({ verdict }))),
});
const rules = (summary, policy) => gate(result(summary), policy).violations.map((v) => v.rule);

test("gate: every field at its boundary", () => {
  assert.deepEqual(gate(result({})), { pass: true, violations: [], notes: [] });
  assert.deepEqual(rules({ observations_ungrounded: 1 }), ["maxUngrounded"]);
  assert.deepEqual(rules({ observations_ungrounded: 2 }, { maxUngrounded: 2 }), []);
  assert.deepEqual(rules({ observations_ungrounded: 3 }, { maxUngrounded: 2 }), ["maxUngrounded"]);
  assert.deepEqual(rules({ tainted_derived_entries: 1 }), ["maxTainted"]);
  assert.deepEqual(rules({ tainted_derived_entries: 2 }, { maxTainted: 2 }), []);
  assert.deepEqual(rules({ tainted_derived_entries: 3 }, { maxTainted: 2 }), ["maxTainted"]);
  assert.deepEqual(rules({}, { minGroundedPct: 50 }), []);
  assert.deepEqual(rules({}, { minGroundedPct: 50.1 }), ["minGroundedPct"]);
  assert.deepEqual(rules({ observations_grounded_pct: 0 }, { minGroundedPct: 0 }), []);
  assert.deepEqual(rules({ entries_sharing_an_id: 2 }), []);
  assert.deepEqual(rules({ entries_sharing_an_id: 2 }, { failOnIdCollision: true }), ["failOnIdCollision"]);
  assert.deepEqual(rules({}, { failOnIdCollision: true }), []);
});

test("gate: violations carry the value, the limit and a message", () => {
  const v = gate(result({ observations_ungrounded: 3, entries_sharing_an_id: 2 }), { maxUngrounded: 1, failOnIdCollision: true }).violations;
  assert.deepEqual(v.map((x) => [x.actual, x.limit]), [[3, 1], [2, 0]]);
  assert.match(v[0].message, /3 unsupported observations \(limit 1\)/);
});

test("gate: an empty board does not pass, even with generous limits", () => {
  const r = gate(assay(board(), {}), { maxUngrounded: 99 });
  assert.equal(r.pass, false);
  assert.deepEqual(r.violations.map((v) => v.rule), ["nothing_to_check"]);
  assert.equal(gate(assay(board(entry("x", { type: "analysis" })), {})).pass, false);
});

test("gate: observations without a document are noted", () => {
  const r = gate(assay(board(entry("x", { source: null }), entry("y", { source: null })), {}));
  assert.deepEqual(r.notes, ["2 observations name no document, so they could not be checked."]);
});

test("parsePolicy accepts each field at its edges", () => {
  for (const p of [{}, { maxUngrounded: 0 }, { maxTainted: 7 }, { minGroundedPct: 0 }, { minGroundedPct: 100 }, { minGroundedPct: 12.5 }, { failOnIdCollision: false }, { failOnIdCollision: true }]) {
    assert.deepEqual(parsePolicy(p), p);
  }
});

test("parsePolicy rejects anything else and says what to change", () => {
  for (const p of [null, [], 1, "x", undefined]) assert.throws(() => parsePolicy(p), /must be a JSON object/, String(p));
  for (const [k, v] of [
    ["maxUngrounded", -1], ["maxUngrounded", 1.5], ["maxUngrounded", "0"], ["maxTainted", -1], ["maxTainted", null],
    ["minGroundedPct", -0.1], ["minGroundedPct", 100.1], ["minGroundedPct", "50"], ["minGroundedPct", NaN], ["failOnIdCollision", 1], ["failOnIdCollision", "true"],
  ]) assert.throws(() => parsePolicy({ [k]: v }), new RegExp(`"${k}" has an invalid value`), `${k}=${v}`);
  for (const p of [{ maxUngrounded: 0, extra: 1 }, JSON.parse('{"__proto__": 1}'), { toString: 1 }]) {
    assert.throws(() => parsePolicy(p), /Unknown policy field/);
  }
});

test("parsePolicy agrees with schemas/gate-policy.schema.json", async () => {
  const { default: Ajv } = await import("ajv/dist/2020.js");
  const valid = new Ajv().compile(JSON.parse(readFileSync(new URL("../../../schemas/gate-policy.schema.json", import.meta.url))));
  for (const p of [{}, { maxUngrounded: 0 }, { maxUngrounded: -1 }, { minGroundedPct: 101 }, { nope: 1 }, { failOnIdCollision: 0 }, { maxTainted: 1.5 }, []]) {
    let ok = true;
    try { parsePolicy(p); } catch { ok = false; }
    assert.equal(ok, valid(p), JSON.stringify(p));
  }
});

const SRC = { "a.txt": ["alpha bravo charlie delta echo", "fee 250"] };
const context = (entries, options) => {
  const b = board(...entries);
  return safeContext(b, assay(b, SRC), SRC, options);
};
const named = (id, content, over) => entry(content, { id, ...over });

test("safeContext: weak excluded by default, included on request", () => {
  const es = [named("g", "alpha bravo"), named("w", "alpha zulu"), named("u", "zulu yankee")];
  const r = context(es);
  assert.deepEqual(r.entries.map((e) => e.id), ["g"]);
  assert.equal(r.available, 1);
  assert.deepEqual([r.withheld.total, r.withheld.weak, r.withheld.unanchored], [2, 1, 1]);
  assert.deepEqual(context(es, { includeWeak: true }).entries.map((e) => e.id), ["g", "w"]);
});

test("safeContext: retracted and superseded entries are held as inactive", () => {
  const r = context([named("a", "alpha", { status: "retracted" }), named("b", "bravo", { status: "superseded" }), named("c", "charlie", { status: "resolved" }), named("z", "zulu", { status: "retracted" })]);
  assert.deepEqual(r.entries.map((e) => e.id), ["c"]);
  assert.equal(r.withheld.inactive, 2);
  assert.equal(r.withheld.unanchored, 1); // an unsupported entry keeps its verdict as the reason
});

test("safeContext: query ranking, board order on ties, then the limit", () => {
  const es = [named("1", "alpha"), named("2", "bravo charlie"), named("3", "delta echo fee 250"), named("4", "bravo")];
  const ids = (o) => context(es, o).entries.map((e) => e.id);
  assert.deepEqual(ids(), ["1", "2", "3", "4"]);
  assert.deepEqual(ids({ query: "bravo charlie 250" }), ["2", "3", "4", "1"]);
  assert.deepEqual(ids({ query: "bravo", maxEntries: 1 }), ["2"]);
  assert.deepEqual(ids({ maxEntries: 0 }), []);
  assert.deepEqual(ids({ maxEntries: -1 }), []);
  assert.equal(context(es, { maxEntries: 1 }).available, 4);
});

test("safeContext: the default limit is 60", () => {
  const r = context(Array.from({ length: 61 }, (_, i) => named(String(i), "alpha")));
  assert.deepEqual([r.entries.length, r.available], [60, 61]);
});

test("safeContext: entries carry the passage behind them", () => {
  const [e] = context([named("g", "fee 250")]).entries;
  assert.deepEqual(e.passages, [{ document: "a.txt", segment: 1, text: "fee 250" }]);
  assert.deepEqual([e.index, e.type, e.verdict, e.content, e.uid.length], [0, "observation", "grounded", "fee 250", 16]);
});

test("safeContext: five examples, most serious first", () => {
  const es = [
    named("nodoc", "alpha", { source: null }), named("unanchored", "zulu"), named("mis", "alpha 900", cites("b.txt")),
    named("bad", "alpha 7777"), named("taint", "alpha 7777", { type: "analysis", supports: ["bad"] }),
    named("bad2", "bravo 8888"), named("unanchored2", "yankee"),
  ];
  const src = { "a.txt": ["alpha 900"], "b.txt": ["alpha bravo"] };
  const b = board(...es), r = safeContext(b, assay(b, src), src);
  assert.deepEqual(r.withheld.examples.map((e) => e.id), ["bad", "bad2", "taint", "mis", "nodoc"]);
  assert.equal(r.withheld.total, 7);
  assert.deepEqual(r.withheld.examples[0], { id: "bad", uid: assay(b, src).entries[3].uid, verdict: "ungrounded", content: "alpha 7777" });
});

test("passagesOf skips references that do not exist, including prototype names", () => {
  assert.deepEqual(passagesOf({ a: ["x"] }, [["a", 0], ["a", 5], ["b", 0], ["constructor", 0], ["__proto__", 0]]), [{ document: "a", segment: 0, text: "x" }]);
});
