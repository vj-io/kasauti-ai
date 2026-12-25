// Verdict rules and their order, the trace, identity, the summary and the edge cases of section 12.
import test from "node:test";
import assert from "node:assert/strict";
import { assay, VERSION, sha256, entry, cites, board } from "./helpers.mjs";

// Every source token occurs in one segment, so all words weigh the same and coverage is a plain ratio.
const SRC = { "a.txt": ["alpha bravo charlie delta echo 250"], "b.txt": ["foxtrot 900"] };
const one = (content, over) => assay(board(entry(content, over)), SRC).entries[0];

test("rule 1: no document named", () => {
  assert.equal(one("alpha 7777 Section 9", { source: null }).verdict, "no_document");
  assert.equal(one("alpha", cites("")).verdict, "no_document");
});
test("rule 2: an observation citing an unknown document is ungrounded", () => {
  const r = one("alpha bravo 7777", cites("zzz.txt"));
  assert.equal(r.verdict, "ungrounded");
  assert.deepEqual(r.flags, ["unknown_document:zzz.txt"]); // no number checks without a document
  assert.deepEqual(r.poison, []);
  assert.deepEqual(r.anchors, [["a.txt", 0]]); // anchored against the whole corpus
});
test("rule 3: any other type citing an unknown document is no_document", () => {
  for (const type of ["analysis", "calculation", "strategy", "gap"]) assert.equal(one("alpha", { type, ...cites("zzz.txt") }).verdict, "no_document", type);
});
test("rule 4: absent number or missing reference", () => {
  assert.equal(one("alpha bravo charlie delta 7777").verdict, "ungrounded");
  assert.equal(one("alpha bravo charlie delta echo Section 88").verdict, "ungrounded");
  assert.notEqual(one("alpha bravo charlie delta echo 7777", { type: "analysis" }).verdict, "ungrounded");
});
test("rule 5: number only in another document", () => {
  assert.equal(one("alpha bravo charlie delta echo 900").verdict, "misattributed?");
  assert.equal(one("alpha bravo charlie delta echo 900", { type: "analysis" }).verdict, "grounded");
});
test("rules 6 to 9 by coverage", () => {
  assert.equal(one("alpha bravo charlie delta echo Zephyr").verdict, "weak");
  assert.equal(one("alpha bravo charlie delta echo Zephyr", { type: "analysis" }).verdict, "grounded");
  assert.equal(one("alpha bravo charlie zulu yankee").verdict, "grounded"); // 3 of 5
  assert.equal(one("alpha bravo zulu yankee xray").verdict, "weak"); // 2 of 5
  assert.equal(one("alpha zulu yankee xray whiskey").verdict, "unanchored"); // 1 of 5
  assert.equal(one("alpha bravo zulu yankee Zephyr").verdict, "weak"); // unseen term does not lift or lower
  assert.equal(one("alpha zulu yankee xray Zephyr").verdict, "unanchored");
});

test("rule order conflicts", () => {
  // 4 before 5
  const both = one("alpha bravo charlie delta echo 900 7777");
  assert.equal(both.verdict, "ungrounded");
  assert.deepEqual(both.flags, ["number_absent_from_all_sources:7777", "number_only_in_other_doc:900"]);
  assert.equal(one("alpha bravo 900 Section 88").verdict, "ungrounded");
  // 5 before 6 and 7
  assert.equal(one("alpha bravo charlie delta echo 900 Zephyr").verdict, "misattributed?");
  // 4 before 9
  assert.equal(one("zulu 7777").verdict, "ungrounded");
  // 1 before 2
  assert.equal(one("zulu", cites("  ")).verdict, "no_document");
});

test("coverage is the covered share to three places, 0 for empty content", () => {
  assert.equal(one("alpha bravo zulu").coverage, 0.667);
  const empty = one("");
  assert.equal(empty.verdict, "unanchored");
  assert.equal(empty.coverage, 0);
  assert.deepEqual(empty.anchors, []);
});

const obs = (content, over) => entry(content, { id: "o1", ...over });
const derived = (content, over) => entry(content, { id: "d1", type: "analysis", ...over });
const taint = (...entries) => assay(board(...entries), SRC).entries.map((r) => r.tainted_by);

test("trace by value needs the number and two shared words", () => {
  const bad = obs("alpha bravo penalty 7777");
  assert.deepEqual(taint(bad, derived("alpha bravo so 7777")), [[], [0]]);
  assert.deepEqual(taint(bad, derived("alpha zulu so 7777")), [[], []]);
  assert.deepEqual(taint(bad, derived("alpha bravo so 6666")), [[], []]);
  assert.deepEqual(taint(derived("alpha bravo so 7777"), bad), [[1], []]); // order on the board does not matter
  // An observation is never marked, and a grounded one is no poison.
  assert.deepEqual(taint(bad, obs("alpha bravo 7777 again")), [[], []]);
  assert.deepEqual(taint(obs("alpha bravo 250"), derived("alpha bravo 250")), [[], []]);
});

test("trace by value marks each poisoning observation once, sorted", () => {
  const got = taint(obs("alpha bravo 7777 8888"), obs("alpha bravo 7777"), derived("alpha bravo 7777 8888", { supports: ["o1"] }));
  assert.deepEqual(got[2], [0, 1]);
});

test("trace by value ignores a misattributed observation", () => {
  assert.deepEqual(taint(obs("alpha bravo 900"), derived("alpha bravo 900")), [[], []]);
});

test("trace by link only when every entry with that ID is unsupported", () => {
  const unknown = (c) => obs(c, cites("zzz.txt")); // unsupported without any poison number
  const d = derived("something else", { supports: ["o1"] });
  assert.deepEqual(taint(unknown("x"), d), [[], [0]]);
  assert.deepEqual(taint(unknown("x"), unknown("y"), d), [[], [], [0, 1]]);
  assert.deepEqual(taint(unknown("x"), obs("alpha bravo"), d), [[], [], []]);
  assert.deepEqual(taint(obs("alpha bravo"), unknown("x"), d), [[], [], []]);
  assert.deepEqual(taint(unknown("x"), derived("q", { supports: ["nope"] })), [[], []]);
  // A derived entry that shares the ID keeps the link from tainting.
  assert.deepEqual(taint(unknown("x"), derived("q", { id: "o1" }), d), [[], [], []]);
});

test("a tainted entry gets the verdict tainted and only the trace changes it", () => {
  const r = assay(board(obs("alpha bravo 7777"), derived("alpha bravo 7777"), derived("alpha", { id: "d2" })), SRC);
  assert.deepEqual(r.entries.map((e) => e.verdict), ["ungrounded", "tainted", "grounded"]);
  assert.equal(r.summary.tainted_derived_entries, 1);
});

test("uid: content-derived, stable, and unique for repeated entries", () => {
  const e = entry("alpha", { id: "z", type: "gap", iteration: 3, worker: "w9" });
  const key = "gap\nalpha\na.txt\nw9\n3";
  const uids = assay(board(e, { ...e, id: "other" }, e), SRC).entries.map((r) => r.uid);
  assert.deepEqual(uids, [sha256(key).slice(0, 16), sha256(`${key}\n#2`).slice(0, 16), sha256(`${key}\n#3`).slice(0, 16)]);
  for (const over of [{ content: "beta" }, { type: "analysis" }, cites("b.txt"), { worker: "w" }, { iteration: 4 }]) {
    assert.notEqual(assay(board({ ...e, ...over }), SRC).entries[0].uid, uids[0], JSON.stringify(over));
  }
  assert.equal(assay(board({ ...e, source: null }), SRC).entries[0].uid, sha256("gap\nalpha\n\nw9\n3").slice(0, 16));
  // Content that imitates the repeat counter does not collide with the counter.
  const many = assay(board(...Array(2000).fill(e)), SRC).entries;
  assert.equal(new Set(many.map((r) => r.uid)).size, 2000);
});

test("sources: given file hashes are used, otherwise the extracted text is hashed", () => {
  const r = assay(board(), { "a.txt": ["é", "x"], "b.txt": ["y"] }, { files: { "b.txt": { sha256: "f".repeat(64), bytes: 9 } } });
  assert.deepEqual(r.sources, [
    { name: "a.txt", sha256: sha256("é\nx"), bytes: 4, segments: 2 },
    { name: "b.txt", sha256: "f".repeat(64), bytes: 9, segments: 1 },
  ]);
  assert.equal(r.kasauti_version, VERSION);
  assert.deepEqual(r.options, { covGrounded: 0.6, covWeak: 0.4, numberWeight: 3, maxAnchors: 3 });
});

test("document names __proto__, constructor and numbers", () => {
  const src = JSON.parse('{"__proto__": ["alpha bravo"], "constructor": ["charlie"], "10": ["delta"], "2": ["echo"]}');
  const r = assay(board(entry("alpha bravo", cites("__proto__")), entry("echo", cites("2")), entry("x", cites("toString"))), src);
  assert.deepEqual(r.entries.map((e) => e.verdict), ["grounded", "grounded", "ungrounded"]);
  assert.deepEqual(r.sources.map((s) => s.name), ["2", "10", "__proto__", "constructor"]); // JavaScript key order, fixed
  assert.equal(r.sources.find((s) => s.name === "__proto__").sha256, sha256("alpha bravo"));
  assert.equal(assay(board(), { constructor: ["a"] }, { files: {} }).sources[0].sha256, sha256("a"));
});

test("summary counts", () => {
  const r = assay(board(
    obs("alpha bravo", { confidence: 0.9, source: { document: "a.txt", section: null, evidence: "q" } }),
    obs("alpha bravo 7777", { confidence: 0.89 }),
    obs("alpha", { id: "o2", source: null, confidence: 1 }),
    derived("alpha bravo 7777", { supports: ["o1", "o2", "nope"], source: { document: "a.txt", section: null, evidence: "q" } }),
  ), SRC);
  assert.deepEqual(r.summary, {
    entries: 4, observations: 3, source_segments: 2,
    observation_verdicts: { grounded: 1, ungrounded: 1, no_document: 1 },
    observations_grounded_pct: 33.3, observations_ungrounded: 1, tainted_derived_entries: 1,
    observations_with_evidence_quote: 1, entries_sharing_an_id: 2, unique_ids: 3,
    supports_edges: 3, supports_edges_ambiguous_target: 1, confidence_ge_0_9: 2,
  });
  const empty = assay(board(), {}).summary;
  assert.equal(empty.observations_grounded_pct, 0);
  assert.equal(empty.source_segments, 1);
  // 1 of 16 is 6.25 per cent, an exact tie that goes to the even digit.
  const sixteen = [obs("alpha"), ...Array(15).fill(obs("zulu"))];
  assert.equal(assay(board(...sixteen), SRC).summary.observations_grounded_pct, 6.2);
});

test("same input, same bytes; input is not changed", () => {
  const b = board(obs("alpha 7777"), derived("alpha 7777", { supports: ["o1"] }));
  const before = JSON.stringify([b, SRC]);
  assert.equal(JSON.stringify(assay(b, SRC)), JSON.stringify(assay(b, SRC)));
  assert.equal(JSON.stringify([b, SRC]), before);
});

// system-design.md section 12, one test per row.
const edge = (name, sources, content, check, over) => test(`section 12: ${name}`, () => check(assay(board(entry(content, over)), sources).entries[0]));
const S = (...segs) => ({ "a.txt": segs });

edge("no numbers and low overlap", S("alpha bravo"), "zulu yankee xray", (r) => assert.equal(r.verdict, "unanchored"));
edge("$94 million in source, $94,000,000 in entry", S("a loan of $94 million"), "loan of $94,000,000", (r) => assert.deepEqual([r.verdict, r.flags], ["grounded", []]));
edge("25 bps and 0.25% share a token", S("a fee of 25 bps"), "fee of 0.25%", (r) => assert.deepEqual([r.verdict, r.flags], ["grounded", []]));
test("section 12: 25 bps in entry, 0.25% in source", { todo: "the reference flags #25 as absent; section 12 says it matches" }, () => {
  assert.deepEqual(assay(board(entry("fee of 25 bps")), S("a fee of 0.25%")).entries[0].flags, []);
});
edge("sum stated inside an observation", S("judgment $387,420 costs $1,245"), "judgment $387,420 plus costs $1,245, total $388,665", (r) => assert.deepEqual([r.flags, r.poison], [[], []]));
edge("year only in the entry", S("alpha bravo"), "alpha bravo 2019", (r) => assert.deepEqual([r.verdict, r.poison], ["ungrounded", ["#2019"]]));
edge("Section 6.56 where the document ends at 6.14", S("Section 6.13 notices", "Section 6.14 waiver"), "Section 6.56 waiver", (r) => assert.ok(r.flags.includes("nonexistent_ref:Section 6.56")));
edge("observation cites a document not in the set", S("alpha"), "alpha", (r) => assert.deepEqual([r.verdict, r.flags], ["ungrounded", ["unknown_document:zzz"]]), cites("zzz"));
edge("analysis cites a document not in the set", S("alpha"), "alpha", (r) => assert.equal(r.verdict, "no_document"), { type: "analysis", ...cites("zzz") });
edge("cited by stem", { "draft-credit-agreement.docx": ["alpha"] }, "alpha", (r) => assert.equal(r.verdict, "grounded"), cites("Draft Credit Agreement"));
edge("Zürich in the source, Zurich in the entry", S("the Zürich office"), "the Zurich office", (r) => assert.deepEqual([r.verdict, r.flags], ["grounded", []]));
edge("one capitalised word found in no source", S("alpha bravo charlie delta"), "alpha bravo charlie delta Zephyr", (r) => assert.equal(r.verdict, "weak"));
edge("empty content", S("alpha"), "", (r) => assert.deepEqual([r.verdict, r.coverage], ["unanchored", 0]));
edge("table row text", S("intro", "Tranche A | $5,000,000 | 2030"), "Tranche A $5,000,000 2030", (r) => assert.deepEqual(r.anchors, [["a.txt", 1]]));

test("section 12: two entries share an ID", () => {
  const r = assay(board(obs("alpha"), obs("zulu")), SRC);
  assert.deepEqual(r.entries.map((e) => e.verdict), ["grounded", "unanchored"]);
  assert.equal(r.summary.entries_sharing_an_id, 2);
});

test("section 12: CRLF sources give the same result as LF", async () => {
  const { lines, segments } = await import("./helpers.mjs");
  const run = (eol) => assay(board(entry("alpha bravo 250")), { "a.txt": segments(lines(`alpha bravo${eol}fee 250${eol}`)) });
  assert.equal(JSON.stringify(run("\r\n")), JSON.stringify(run("\n")));
});
