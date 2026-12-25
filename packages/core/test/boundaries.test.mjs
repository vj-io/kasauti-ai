// Cases added after a mutation sweep of src: each pins one comparison, guard or constant that the
// other files did not decide.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  assay, toCertificate, toMarkdown, supportedSiblings, explainFlags, explainFlag, parsePolicy, gate, checkCitations, LIMITS,
  buildCorpus, anchor, checkEntry, resolveDocument, unseenTerms, derivable, segments, numbers, formatNumber,
  roundHalfEven, compareCodePoints, sha256, entry, cites, board,
} from "./helpers.mjs";

test("roundHalfEven: a tie whose scaled value is a multiple of three", () => {
  assert.equal(roundHalfEven(0.5625, 3), 0.562);
});

test("compareCodePoints: the shorter prefix sorts first", () => {
  assert.ok(compareCodePoints("a", "ab") < 0);
});

test("sha256 at the edges of the surrogate range and of the 4-byte plane", () => {
  for (const s of ["\ud7ff", "\ue000", "\u{40000}", "\u{7ffff}", "\u{3ffff}", "\u{10ffff}"]) {
    assert.equal(sha256(s), createHash("sha256").update(s).digest("hex"), JSON.stringify(s));
  }
});

test("digits from a later run of a multi-run Unicode digit block", () => {
  assert.deepEqual([...numbers(String.fromCodePoint(0x1d7e1, 0x1d7dc))], ["#94"]); // double-struck 9 and 4
});

test("formatNumber at exactly 1e-9 is not treated as an integer", () => {
  assert.equal(formatNumber(1e-9), "0.0");
});

test("a literal is kept only while it can still take a magnitude of a billion", () => {
  assert.equal(numbers(`1797693134${"0".repeat(290)}`).size, 1);
  assert.equal(numbers(`1797693136${"0".repeat(290)}`).size, 0);
});

test("segments: length counts code points like Python, whatever the surrogates", () => {
  for (const probe of ["\ud800\udc00", "\udbff\udfff", "\ud7ff\udc00", "\udc00\udc00", "\udbff\udbff", "\udbff\ue000", "\udbffa", "a\udc00", "😀"]) {
    const s = `${probe}. (${probe}`, n = [...s].length;
    assert.equal(segments([s], n).length, 1, JSON.stringify(probe));
    assert.equal(segments([s], n - 1).length, 2, JSON.stringify(probe));
  }
});

test("segments: the default limit is 600 and a paragraph at the limit is kept verbatim", () => {
  const p = (gap, n) => `${"a".repeat(297)}.${gap}${"B".repeat(n)}.`;
  assert.deepEqual(segments([p("  ", 299)]), [p("  ", 299)]); // 600 characters
  assert.notDeepEqual(segments([p("  ", 300)]), [p("  ", 300)]); // 601: split and repacked
  assert.deepEqual(segments(["  a.  B  "]), ["  a.  B  "]);
});

test("segments: no split without punctuation", () => {
  const p = `${"a".repeat(400)} B${"a".repeat(400)}`;
  assert.deepEqual(segments([p]), [p]);
});

const weighted = (segs, weights) => ({ ...buildCorpus({ "a.txt": segs }), weight: (t) => weights[t] ?? 0 });

test("anchor: the candidate pool is ordered by score", () => {
  const a = anchor(weighted(["alpha", "alpha bravo", "alpha bravo"], { alpha: 95, bravo: 5 }), "alpha bravo", null);
  assert.deepEqual(a.alternates, [["a.txt", 2], ["a.txt", 0]]);
});

test("anchor: the 8% floor is exact", () => {
  const a = anchor(weighted(["alpha", "beta"], { alpha: 90000, beta: 7999, omega: 2001 }), "alpha beta omega", null);
  assert.equal(a.anchors.length, 1);
});

test("document names: extension at the end only, spaces trimmed, empty stems never match", () => {
  const r = (docs, cited) => resolveDocument(buildCorpus(Object.fromEntries(docs.map((d) => [d, []]))), cited);
  assert.equal(r(["report.pdf", "report-xlsx-notes"], "report.xlsx "), "report.pdf");
  assert.equal(r(["fee.schedule.docx"], "fee schedule"), "fee.schedule.docx");
  assert.equal(r(["report.pdf", "report-final.pdf"], "report.docx"), "report.pdf"); // same stem beats two containments
  assert.equal(r(["___"], "---"), null);
  assert.equal(r([""], ""), null);
});

test("unseen terms: whole words only, and a sentence start at position 2", () => {
  const c = buildCorpus({ a: ["x"] });
  assert.deepEqual(unseenTerms(c, "an JavaScript Quasar1 Nimbus_x"), []);
  assert.deepEqual(unseenTerms(c, ". Zephyr"), []);
});

test("derivable: each of the nine operations on numbers where no other one gives the value", () => {
  for (const n of [92, 68, 960, 9.6, 0.096, 6.667, 0.15, 666.67, 15]) assert.equal(derivable(n, [80, 12]), true, String(n));
  assert.equal(derivable(84, [240, 35]), true); // 35% of 240
  // 3000 x 700 / 10000 = 210, at each edge of the 0.5% tolerance.
  assert.equal(derivable(211.05, [3000, 700]), true);
  assert.equal(derivable(208.956, [3000, 700]), true);
  assert.equal(derivable(200, [100.5]), true); // the gap equals the tolerance
});

test("a number is not derived from itself", () => {
  // With 7777 among its own operands, 7777 x 100 / 100 would excuse it.
  const r = checkEntry(buildCorpus({ "a.txt": ["100 units"] }), entry("100 units 7777"));
  assert.deepEqual(r.flags, ["number_absent_from_all_sources:7777"]);
});

test("references: letter suffixes compare without case, and the full phrase may run on", () => {
  const c = buildCorpus({ "a.txt": ["clause 6a applies", "Section 6.14 ends"], "b.txt": ["Section 7B follows"] });
  const flags = (s) => checkEntry(c, entry(s, { type: "analysis" })).flags.filter((f) => /^(nonexistent_ref|ref_in)/.test(f));
  assert.deepEqual(flags("Section 6A"), []);
  assert.deepEqual(flags("Section 7B"), ["ref_in_other_doc:Section 7B"]);
  // As the reference: "section 6.1" is a substring of "section 6.14".
  assert.deepEqual(flags("Section 6.1"), []);
});

test("trace: tainted_by is sorted whichever route found the source first", () => {
  const r = assay(board(
    entry("x", { id: "o1", ...cites("zz") }),
    entry("alpha bravo 7777", { id: "o2" }),
    entry("alpha bravo 7777", { id: "d", type: "analysis", supports: ["o1"] }),
  ), { "a.txt": ["alpha bravo"] });
  assert.deepEqual(r.entries[2].tainted_by, [0, 1]);
  const c = toCertificate(r, board(entry("x"), entry("y"), entry("z", { type: "analysis" })), {});
  assert.equal(c.flagged.find((f) => f.index === 2).reasons[0], "It rests on 2 unsupported observations.");
});

test("summary: one observation, and verdict keys in a fixed order", () => {
  const one = assay(board(entry("alpha")), { "a.txt": ["alpha"] }).summary;
  assert.deepEqual([one.observations_grounded_pct, one.observations_ungrounded], [100, 0]);
  const all = assay(board(
    entry("x", { source: null }), entry("x 7777"), entry("alpha bravo 900"), entry("zulu"), entry("alpha zulu"), entry("alpha"),
  ), { "a.txt": ["alpha bravo"], "b.txt": ["900"] }).summary;
  assert.deepEqual(Object.keys(all.observation_verdicts), ["grounded", "weak", "unanchored", "misattributed?", "ungrounded", "no_document"]);
});

test("policy zero is valid, and nothing_to_check reports zero", () => {
  assert.deepEqual(parsePolicy({ maxTainted: 0 }), { maxTainted: 0 });
  const [v] = gate(assay(board(), {})).violations;
  assert.deepEqual([v.actual, v.limit], [0, null]);
});

const SRC = { "a.txt": ["alpha bravo charlie", "delta echo foxtrot", "900"], "b.txt": ["4500"] };
const many = board(
  entry("alpha bravo delta echo 7777"),
  entry("alpha bravo"), entry("alpha bravo"), entry("alpha bravo"), entry("alpha bravo"),
);
const manyResult = assay(many, SRC);

test("siblings: three by default", () => {
  assert.equal(supportedSiblings(many, manyResult, 0).length, 3);
});

test("siblings: an entry with no anchor has none", () => {
  const b = board(entry("zulu"), entry("alpha bravo"));
  assert.deepEqual(supportedSiblings(b, assay(b, SRC), 0), []);
});

test("certificate Markdown: one passage and one sibling per entry, trimmed text, no false None", () => {
  const md = toMarkdown(toCertificate(manyResult, many, SRC));
  assert.ok(toCertificate(manyResult, many, SRC).flagged[0].nearest.length > 1);
  assert.equal(md.match(/- Nearest passage/g).length, 1);
  assert.equal(md.match(/- The board already held/g).length, 1);
  assert.ok(!md.includes("None."));
  const padded = board(entry("  padded 7777\n"));
  assert.ok(toMarkdown(toCertificate(assay(padded, SRC), padded, SRC)).includes("\n> padded 7777\n"));
});

test("certificate: only unsupported entries list what the board already had", () => {
  const b = board(entry("alpha bravo 4500"), entry("alpha bravo"));
  const [mis] = toCertificate(assay(b, SRC), b, SRC).flagged;
  assert.deepEqual([mis.verdict, mis.board_already_had], ["misattributed?", []]);
});

test("certificate Markdown: verdict table order, zero counts, blank line after the trace", () => {
  const b = board(entry("x 7777", { id: "o" }), entry("y", { type: "analysis", supports: ["o"] }));
  const md = toMarkdown(toCertificate(assay(b, SRC), b, SRC));
  assert.deepEqual([...md.matchAll(/^\| ([A-Z][A-Za-z ]+) \| (\d+) \|/gm)].map((m) => [m[1], Number(m[2])]),
    [["Supported", 0], ["Weak", 0], ["Unanchored", 0], ["Possibly misattributed", 0], ["Unsupported", 1], ["No document", 0]]);
  assert.match(md, /\|\n\n## Flagged entries/);
});

test("explanations: only whole integers of four digits get commas, and only years do not", () => {
  const say = (v) => explainFlag(`number_absent_from_all_sources:${v}`).split(" ")[2];
  assert.equal(say("0.123456"), "0.123456");
  assert.equal(say("12345.1234"), "12345.1234");
  assert.equal(say("20000"), "20,000");
  assert.equal(explainFlags(["unknown_document:nonexistent_ref:v 12", "number_absent_from_all_sources:12"]).length, 2);
  assert.equal(explainFlags(["ref_in_other_doc:Rule 12", "unknown_document:12"]).length, 2);
});

test("limits are listed in a fixed order", () => {
  assert.deepEqual(LIMITS.map((l) => l.split(" ")[0]), ["Strong", "The", "Supported", "Text", "Word"]);
});

const FILE = Array.from({ length: 40 }, (_, i) => `const v${i + 1} = ${i + 1};`).join("\n");
const cite = (s) => checkCitations(s, () => FILE).map((c) => [c.status, c.foundAt, c.message])[0];

test("citations: first and last lines, neighbouring lines, several quotes, messages", () => {
  assert.equal(cite("a.ts:1 `v1 = 1`")[0], "exact");
  assert.equal(cite("a.ts:20 `nope` or `v20 = 20`")[0], "exact");
  assert.deepEqual(cite("a.ts:20 `v19 = 19`"), ["moved", 19, "The quoted code is on line 19, 1 line away."]);
  assert.deepEqual(cite("a.ts:5 `v1 = 1;`"), ["moved", 1, "The quoted code is on line 1, 4 lines away."]);
  assert.deepEqual(cite("a.ts:40 `zzz`"), ["wrong", null, "The quoted code is not in a.ts."]);
  assert.deepEqual(cite("a.ts:20 `v1 = 1;`"), ["wrong", 1, "The quoted code is on line 1, not near the cited line."]);
});

test("citations: a line number followed by a letter or a column is not read", () => {
  assert.deepEqual(checkCitations("a.ts:3x a.ts:3:7 a.ts:12345678", () => FILE), []);
});

test("a very long section number does not crash the assay", { todo: "checks.ts: new RegExp(bare) throws 'Regular expression too large'" }, () => {
  assert.doesNotThrow(() => assay(board(entry(`Section ${"1".repeat(100_000)}`)), SRC));
});
