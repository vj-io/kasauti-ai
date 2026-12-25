// Corpus weights, anchoring thresholds, document resolution, derivable numbers, references, unseen terms.
import test from "node:test";
import assert from "node:assert/strict";
import { buildCorpus, resolveDocument, unseenTerms, derivable, anchor, checkEntry, entry, cites } from "./helpers.mjs";

test("weights are integer milli-IDF, numbers times three", () => {
  const c = buildCorpus({ "a.txt": ["alpha 250 beta", "beta", "gamma beta"], "b.txt": ["beta gamma"] });
  // N = 4. round(1000 ln(1 + N/df)): df 1 -> 1609, df 2 -> 1099, df 4 -> 693.
  assert.equal(c.weight("alpha"), 1609);
  assert.equal(c.weight("gamma"), 1099);
  assert.equal(c.weight("beta"), 693);
  assert.equal(c.weight("#250"), 4827);
  assert.equal(c.weight("unseen"), 1609);
  assert.equal(c.weight("#999"), 4827);
  assert.equal(c.weight("%999"), 4827);
  assert.deepEqual([...c.allNumbers], ["#250"]);
  assert.equal(c.segments.length, 4);
});

test("a document with no segments is indexed and an empty corpus does not divide by zero", () => {
  assert.equal(buildCorpus({}).weight("x"), 693); // N is 1
  assert.deepEqual([...buildCorpus({ "e.txt": [] }).docs.keys()], ["e.txt"]);
});

// A corpus whose token weights are given by the test, so thresholds can be hit exactly.
const weighted = (segs, weights, sources = { "a.txt": segs }) => {
  const c = buildCorpus(sources);
  return { ...c, weight: (t) => weights[t] ?? 0 };
};

test("verdict thresholds: 0.6 and 0.4 are inclusive", () => {
  for (const [covered, want] of [[600, "grounded"], [599, "weak"], [400, "weak"], [399, "unanchored"]]) {
    const c = weighted(["alpha"], { alpha: covered, omega: 1000 - covered });
    assert.equal(checkEntry(c, entry("alpha omega")).verdict, want, String(covered));
  }
});

test("a further anchor must add at least 8% of the weight", () => {
  for (const [gain, n] of [[80, 2], [79, 1]]) {
    const c = weighted(["alpha", "beta"], { alpha: 900, beta: gain, omega: 100 - gain });
    const a = anchor(c, "alpha beta omega", null);
    assert.equal(a.anchors.length, n, String(gain));
    assert.equal(a.mass, 1000);
  }
  // The first anchor is held to the same floor.
  assert.deepEqual(anchor(weighted(["beta"], { beta: 79, omega: 921 }), "beta omega", null).anchors, []);
});

test("at most three anchors, and the earliest segment wins a tie", () => {
  const c = weighted(["alpha", "bravo", "charlie", "delta", "alpha"], { alpha: 10, bravo: 10, charlie: 10, delta: 10 });
  const a = anchor(c, "alpha bravo charlie delta", null);
  assert.deepEqual(a.anchors, [["a.txt", 0], ["a.txt", 1], ["a.txt", 2]]);
  assert.equal(a.covered, 30);
  assert.deepEqual(a.alternates, [["a.txt", 3], ["a.txt", 4]]);
});

test("ties break by document name in code point order, then segment index", () => {
  const c = buildCorpus({ "😀.txt": ["alpha"], "\uff01.txt": ["alpha"], "b.txt": ["x", "alpha", "alpha"] });
  const a = anchor(c, "alpha", null);
  assert.deepEqual(a.anchors, [["b.txt", 1]]);
  assert.deepEqual(a.alternates, [["b.txt", 2], ["\uff01.txt", 0], ["😀.txt", 0]]);
});

test("an alternate needs 90% of the first anchor's overlap", () => {
  for (const [w, n] of [[90, 1], [89, 0]]) {
    // Segment 0 covers 100, segment 1 covers w and adds nothing new once segment 0 is chosen.
    const c = weighted(["alpha beta", "alpha"], { alpha: w, beta: 100 - w });
    assert.equal(anchor(c, "alpha beta", null).alternates.length, n, String(w));
  }
});

test("candidate pool is 80 and alternates are capped at 8", () => {
  const segs = Array(100).fill("alpha");
  segs.push("rare");
  // "rare" scores below all 100 "alpha" segments, so it falls outside the pool.
  const c = weighted(segs, { alpha: 100, rare: 50 });
  const a = anchor(c, "alpha rare", null);
  assert.deepEqual(a.anchors, [["a.txt", 0]]);
  assert.equal(a.alternates.length, 8);
  assert.equal(a.covered, 100);
  // With 79 ahead of it, it is the 80th candidate and is used.
  assert.equal(anchor(weighted([...Array(79).fill("alpha"), "rare"], { alpha: 100, rare: 50 }), "alpha rare", null).anchors.length, 2);
  assert.equal(anchor(weighted([...Array(80).fill("alpha"), "rare"], { alpha: 100, rare: 50 }), "alpha rare", null).anchors.length, 1);
});

test("anchoring is restricted to the resolved document", () => {
  const c = buildCorpus({ "a.txt": ["alpha"], "b.txt": ["alpha beta"] });
  assert.deepEqual(anchor(c, "alpha beta", "a.txt").anchors, [["a.txt", 0]]);
  assert.deepEqual(anchor(c, "alpha beta", null).anchors, [["b.txt", 0]]);
});

test("empty content and no overlap give no anchors", () => {
  const c = buildCorpus({ "a.txt": ["alpha"] });
  assert.deepEqual(anchor(c, "", null), { anchors: [], alternates: [], covered: 0, mass: 0 });
  assert.deepEqual(anchor(c, "zulu", null).alternates, []);
});

test("document resolution: exact, then stem, then one containment match", () => {
  const c = buildCorpus({ "draft-credit-agreement.docx": [], "Side_Letter.pdf": [], "Side-Letter.docx": [], "notes.txt": [] });
  const r = (s) => resolveDocument(c, s);
  assert.equal(r("Side-Letter.docx"), "Side-Letter.docx"); // exact beats two equal stems
  assert.equal(r("Draft Credit Agreement"), "draft-credit-agreement.docx");
  assert.equal(r("DRAFT_CREDIT_AGREEMENT.pdf"), "draft-credit-agreement.docx");
  assert.equal(r("credit agreement"), "draft-credit-agreement.docx"); // contained in one stem
  assert.equal(r("the meeting notes.txt"), "notes.txt"); // contains one stem
  assert.equal(r("side letter"), null); // two candidates
  assert.equal(r("letter"), null);
  assert.equal(r("unrelated"), null);
  assert.equal(r(""), null);
  assert.equal(r("___"), null);
});

test("a source whose name has no letters or digits never matches by containment", () => {
  const c = buildCorpus({ "___": ["x"], "memo.txt": ["y"] });
  assert.equal(resolveDocument(c, "memo draft"), "memo.txt");
  assert.equal(resolveDocument(c, "other"), null);
  assert.equal(resolveDocument(c, "___"), "___");
});

test("the extension dropped from a stem is two to five characters", () => {
  const c = buildCorpus({ "plan.v": [], "report.xlsx": [] });
  assert.equal(resolveDocument(c, "report"), "report.xlsx");
  assert.equal(resolveDocument(c, "plan v"), "plan.v"); // one character is not an extension
});

test("derivable: each operation, both tolerances, and values that are not derivable", () => {
  for (const [n, others, why] of [
    [388665, [387420, 1245], "sum"], [386175, [387420, 1245], "difference"], [42, [6, 7], "product"],
    [50, [200, 25], "percent of"], [5, [10000, 5], "basis points of"], [4, [100, 25], "a/b"], [0.25, [100, 25], "b/a"],
    [400, [100, 25], "a/b as percent"], [25, [100, 25], "b/a as percent"], [14, [7], "a number with itself"],
  ]) assert.equal(derivable(n, others), true, why);
  assert.equal(derivable(17, [3, 4]), false);
  assert.equal(derivable(5, []), false);
  assert.equal(derivable(1005, [500, 500]), true); // 0.5% of 1005 is 5.025
  assert.equal(derivable(1006, [500, 500]), false); // 0.5% of 1006 is 5.03, the gap is 6
  assert.equal(derivable(0.5109, [0.25, 0.25]), true); // within the absolute 0.011
  assert.equal(derivable(0.5111, [0.25, 0.25]), false);
  assert.equal(derivable(3, [0, 1000]), false); // no division by zero
  assert.equal(derivable(0, [0, 7]), true);
  // Past 400 values the check gives up and does not accuse.
  assert.equal(derivable(-1, Array(400).fill(1000)), false);
  assert.equal(derivable(-1, Array(401).fill(1000)), true);
});

const SRC = {
  "a.txt": ["Section 6.14 covers the fee of 250 dollars", "see Section 7 and item 9.1", "Zürich office"],
  "b.txt": ["Article 12 sets the cap at 900 dollars", "Schedule 3.2 attaches"],
};
const flags = (content, over) => checkEntry(buildCorpus(SRC), entry(content, over)).flags;

test("section references: present, bare number, other document, absent", () => {
  assert.deepEqual(flags("section 6.14"), []);
  assert.deepEqual(flags("Clause 9.1"), []); // the number stands alone in the cited document
  assert.deepEqual(flags("Article 12"), ["ref_in_other_doc:Article 12", "number_only_in_other_doc:12"]);
  assert.deepEqual(flags("Section 6.56").sort(), ["nonexistent_ref:Section 6.56", "number_absent_from_all_sources:6.56"]);
  // 9.1 occurs, so 9 alone and 1 alone do not count as standalone numbers.
  assert.deepEqual(flags("Rule 1"), ["nonexistent_ref:Rule 1"]);
  assert.deepEqual(flags("Rule 6"), []); // as the reference: "6.14" satisfies a bare 6
  for (const kind of ["Section", "Article", "Clause", "Schedule", "Exhibit", "Annex", "Annexure", "Rule", "Paragraph", "SECTION"]) {
    assert.deepEqual(flags(`${kind} 88`, { type: "analysis" }).filter((f) => f.startsWith("nonexistent")), [`nonexistent_ref:${kind} 88`], kind);
  }
  assert.deepEqual(flags("Subsection 88").filter((f) => f.includes("ref")), []);
});

test("number flags: absent, elsewhere and derivable", () => {
  assert.deepEqual(flags("fee 250"), []);
  assert.deepEqual(flags("cap 900"), ["number_only_in_other_doc:900"]);
  assert.deepEqual(flags("fee 250 of 7777"), ["number_absent_from_all_sources:7777"]);
  assert.deepEqual(flags("250 plus 250 is 500"), []);
  assert.deepEqual(flags("list (1) item (2)"), []);
  assert.deepEqual(flags("8888 and 7777"), ["number_absent_from_all_sources:7777,8888"]);
});

test("unseen terms: capitalised, not sentence-initial, in no source in any case", () => {
  const c = buildCorpus(SRC);
  assert.deepEqual(unseenTerms(c, "Zephyr sits at the start"), []);
  assert.deepEqual(unseenTerms(c, "fee. Zephyr, then: Quasar! Nimbus? Vortex"), []);
  assert.deepEqual(unseenTerms(c, "fee at Zephyr and Quasar and Zephyr"), ["Quasar", "Zephyr"]);
  assert.deepEqual(unseenTerms(c, "the Office in Zurich"), []);
  assert.deepEqual(unseenTerms(c, "the Zürich office"), []);
  assert.deepEqual(unseenTerms(c, "an Ace ABCD McGraw"), []); // short, all capitals, mixed case
  assert.deepEqual(unseenTerms(c, "fee.\nZephyr"), []);
  assert.deepEqual(unseenTerms(c, "fee (Zephyr) x.Quasar a Nimbus"), ["Nimbus", "Quasar", "Zephyr"]);
});

test("checkEntry trims the cited name and tolerates a missing source", () => {
  const c = buildCorpus(SRC);
  assert.deepEqual(checkEntry(c, entry("fee 250", cites("  a.txt  "))).flags, []);
  assert.equal(checkEntry(c, entry("fee 250", { source: null })).verdict, "no_document");
  assert.equal(checkEntry(c, entry("fee 250", cites(null))).verdict, "no_document");
});
