// Certificate, Markdown, plain-word explanations, sidecar, and the published schemas.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Ajv from "ajv/dist/2020.js";
import { assay, toCertificate, toMarkdown, toSidecar, supportedSiblings, flaggedEntry, explainFlag, explainFlags, FLAGGED_VERDICTS, VERDICTS, LIMITS, VERSION, sha256, entry, cites, board } from "./helpers.mjs";

const SRC = { "a.txt": ["alpha bravo charlie delta", "echo foxtrot golf hotel", "india juliett kilo lima 900"], "b.txt": ["mike november 4500"] };
const e = (id, content, over) => entry(content, { id, ...over });
const BOARD = board(
  e("good", "alpha bravo charlie delta"),
  e("near", "alpha bravo golf"),
  e("bad", "alpha bravo charlie 7777"),
  e("trace", "alpha bravo so 7777", { type: "analysis", supports: ["bad"] }),
  e("mis", "india juliett kilo 4500", { source: { document: "a.txt", section: "3.1", evidence: "" } }),
  e("low", "zulu yankee xray", { source: { document: "a.txt", section: null, evidence: "" }, worker: "w2", iteration: 4 }),
  e("none", "alpha", { source: null }),
);
const RESULT = assay(BOARD, SRC);

test("flagged entries come most serious first, with reasons and the nearest passage", () => {
  const c = toCertificate(RESULT, BOARD, SRC);
  assert.deepEqual(c.flagged.map((f) => f.id), ["bad", "trace", "mis", "low"]);
  assert.deepEqual(c.flagged.map((f) => f.verdict), FLAGGED_VERDICTS);
  const [bad, trace, mis, low] = c.flagged;
  assert.deepEqual(bad.reasons, ["The value 7,777 does not appear in any source document."]);
  assert.deepEqual(bad.nearest[0], { document: "a.txt", segment: 0, text: "alpha bravo charlie delta" });
  assert.equal(trace.reasons[0], "It rests on an unsupported observation.");
  assert.deepEqual(trace.tainted_by, [2]);
  assert.deepEqual([mis.section, mis.document, low.worker, low.iteration], ["3.1", "a.txt", "w2", 4]);
  assert.deepEqual(low.reasons, [VERDICTS.unanchored.meaning]);
  assert.deepEqual(low.nearest, []);
  assert.deepEqual(c.trace, [{ index: 3, id: "trace", content: "alpha bravo so 7777", from: [{ index: 2, id: "bad", content: "alpha bravo charlie 7777" }], more: 0 }]);
  assert.deepEqual([c.kasauti_version, c.assayed_at, c.task, c.limits], [VERSION, null, "t", LIMITS]);
});

test("what the board already had: grounded observations within one segment, sharing two words", () => {
  const c = toCertificate(RESULT, BOARD, SRC);
  assert.deepEqual(c.flagged[0].board_already_had.map((b) => b.id), ["good", "near"]);
  assert.deepEqual(c.flagged[2].board_already_had, []); // only for unsupported entries
  const b = board(
    e("bad", "alpha bravo golf hotel 7777"),
    e("two", "alpha bravo charlie delta"), // same segment, shares 2
    e("four", "echo foxtrot golf hotel"), // next segment, shares 2
    e("three", "alpha bravo golf"), // grounded or not, ranked by shared words
    e("one", "alpha charlie delta"), // shares 1
    e("analysis", "alpha bravo golf hotel", { type: "analysis" }),
    e("far", "india juliett kilo lima 900"),
  );
  const r = assay(b, SRC);
  const want = r.entries.filter((x) => x.verdict === "grounded").map((x) => x.id);
  assert.ok(want.includes("two") && want.includes("four"));
  assert.deepEqual(supportedSiblings(b, r, 0, 9).map((i) => r.entries[i].id), ["three", "two", "four"].filter((id) => want.includes(id)));
  assert.equal(supportedSiblings(b, r, 0, 1).length, 1);
  assert.deepEqual(supportedSiblings(board(e("x", "zulu")), assay(board(e("x", "zulu")), SRC), 0), []);
});

test("sibling distance and document", () => {
  const src = { "a.txt": ["pad one", "alpha bravo 1111", "pad two", "alpha bravo 2222", "pad", "alpha bravo 3333"], "b.txt": ["x", "alpha bravo 1111"] };
  const b = board(e("s", "alpha bravo 1111"), e("d2", "alpha bravo 2222"), e("d4", "alpha bravo 3333"), e("other", "alpha bravo 1111", cites("b.txt")), e("self", "alpha bravo 1111"));
  const r = assay(b, src);
  assert.deepEqual(supportedSiblings(b, r, 0), [4]);
});

test("source text can be left out, and the time is recorded when given", () => {
  const c = toCertificate(RESULT, BOARD, SRC, { sourceText: false, assayedAt: "2026-01-02T03:04:05Z" });
  assert.ok(c.flagged.every((f) => f.nearest.length === 0));
  assert.equal(c.assayed_at, "2026-01-02T03:04:05Z");
  assert.match(toMarkdown(c), /No model calls\. Assayed 2026-01-02T03:04:05Z\./);
  assert.equal(flaggedEntry(BOARD, RESULT, SRC, RESULT.entries[2]).nearest.length, 1);
});

test("hygiene lines group thousands", () => {
  const r = structuredClone(RESULT);
  Object.assign(r.summary, { observations_with_evidence_quote: 1234567, observations: 1000, entries: 999 });
  const c = toCertificate(r, BOARD, SRC);
  assert.equal(c.hygiene[0], "1,234,567 of 1,000 observations carry an evidence quote.");
  assert.match(c.hygiene[1], / of 999 entries/);
});

test("Markdown has the sources, verdict counts, trace and limits", () => {
  const md = toMarkdown(toCertificate(RESULT, BOARD, SRC));
  assert.ok(md.startsWith("# Kasauti certificate\n"));
  assert.ok(md.includes(`| a.txt | ${RESULT.sources[0].bytes} | 3 | \`${RESULT.sources[0].sha256}\` |`));
  assert.ok(md.includes("7 entries, 6 of them observations."));
  assert.ok(md.includes(`| Unsupported | 1 | ${VERDICTS.ungrounded.meaning} |`));
  assert.ok(md.includes("Derived entries marked tainted: **1**"));
  assert.ok(md.includes("## Trace"));
  assert.ok(md.includes("| bad (#2): alpha bravo charlie 7777 | trace (#3): alpha bravo so 7777 |"));
  assert.ok(md.includes("### ✕ Unsupported: bad (#2)"));
  assert.ok(md.includes("- Cites: a.txt, 3.1"));
  assert.ok(md.includes("- Nearest passage, a.txt segment 0: “alpha bravo charlie delta”"));
  assert.ok(md.includes("- The board already held a supported entry on this passage, good (#0)"));
  assert.ok(md.includes(`## Limits\n\n- ${LIMITS[0]}`));
});

test("Markdown of a clean board says none and has no trace", () => {
  const b = board(e("g", "alpha bravo"));
  const md = toMarkdown(toCertificate(assay(b, SRC), b, SRC));
  assert.ok(md.includes("## Flagged entries\n\nNone."));
  assert.ok(!md.includes("## Trace"));
  assert.ok(!md.includes("Assayed"));
});

test("hostile board and source text stays inert in Markdown", () => {
  const evil = "x\r\n\n# Forged heading\n| a | b |\n<script>alert(1)</script> [go](javascript:alert(1)) ![i](u) `c` **b** ~~s~~ {t} \\[";
  const src = { [evil]: [`7 ${evil}`] };
  const b = board({ ...entry(`${evil} 7777`, { id: evil }), source: { document: evil, section: evil, evidence: "" } }, entry(`${evil} 7777`, { type: "analysis", id: evil, source: null }));
  const md = toMarkdown(toCertificate(assay(b, src), b, src));
  assert.ok(md.includes("\\<script\\>"), "the payload reached the output");
  assert.equal(md.match(/(?<!\\)<script/g), null);
  assert.equal(md.match(/(?<!\\)\[go/g), null);
  assert.equal(md.match(/(?<!\\)`c/g), null);
  assert.deepEqual(md.split("\n").filter((l) => /^#+ Forged|^\| a \|/.test(l)), []);
  for (const raw of [/(?<!\\)\*\*b/, /(?<!\\)~~s/, /(?<!\\)\{t\}/, /(?<!\\)!\\?\[i/]) assert.equal(md.match(raw), null, String(raw));
});

test("every flag kind has a plain sentence", () => {
  for (const [flag, want] of [
    ["unknown_document:x:y.txt", 'It cites "x:y.txt", which is not among the source files.'],
    ["number_absent_from_all_sources:50000", "The value 50,000 does not appear in any source document."],
    ["number_absent_from_all_sources:2019,1999,3019,12000,123,1234.5", "The values 2019; 1999; 3,019; 12,000; 123; 1234.5 do not appear in any source document."],
    ["number_only_in_other_doc:900", "The value 900 does not appear in the cited document, but does appear in another one."],
    ["number_only_in_other_doc:900,7", "The values 900; 7 do not appear in the cited document, but do appear in another one."],
    ["term_absent_from_all_sources:Zed", '"Zed" occurs in no source document.'],
    ["term_absent_from_all_sources:Yak,Zed", '"Yak", "Zed" occur in no source document.'],
    ["nonexistent_ref:Section 9", "Section 9 does not exist in any source document."],
    ["ref_in_other_doc:Rule 3", "Rule 3 is not in the cited document. It occurs in another one."],
    ["something_else:1", "something_else:1"],
    ["constructor:1", "constructor:1"],
  ]) assert.equal(explainFlag(flag), want, flag);
});

test("a section number is not repeated as a missing value", () => {
  assert.deepEqual(explainFlags(["nonexistent_ref:Section 6.56", "number_absent_from_all_sources:6.56"]), [explainFlag("nonexistent_ref:Section 6.56")]);
  assert.deepEqual(explainFlags(["ref_in_other_doc:Article 12", "number_only_in_other_doc:12,900"]), [explainFlag("ref_in_other_doc:Article 12"), explainFlag("number_only_in_other_doc:900")]);
  // Only reference flags remove values; a term flag ending in a number does not.
  assert.equal(explainFlags(["unknown_document:v 12", "number_absent_from_all_sources:12"]).length, 2);
});

const schema = (name) => JSON.parse(readFileSync(new URL(`../../../schemas/${name}`, import.meta.url)));
// The schemas use "format": "date-time", which plain ajv does not check.
const ajv = new Ajv({ strict: false, validateFormats: false, allErrors: true });
const validResult = ajv.compile(schema("assay-result.schema.json"));
const validSidecar = ajv.compile(schema("sidecar.schema.json"));
const check = (validate, value) => assert.ok(validate(JSON.parse(JSON.stringify(value))), JSON.stringify(validate.errors));

test("results match schemas/assay-result.schema.json", () => {
  check(validResult, RESULT);
  check(validResult, assay(board(), {}));
  assert.equal(validResult({ ...RESULT, entries: [{ ...RESULT.entries[0], verdict: "fine" }] }), false, "the validator can fail");
});

test("the sidecar matches schemas/sidecar.schema.json and hashes the anchored text", () => {
  const src = { "a.txt": ["alpha   bravo\t", "x"], "b.txt": [] };
  const b = board(e("g", "alpha bravo"), e("g", "alpha bravo"));
  const r = assay(b, src);
  const s = toSidecar(r, src, { boardId: "B", stateSha256: "0".repeat(64), assayedAt: "2026-01-02T03:04:05Z" });
  check(validSidecar, s);
  assert.equal(validSidecar({ ...s, state_sha256: "abc" }), false, "the validator can fail");
  const h = sha256("a.txt\nalpha bravo").slice(0, 16);
  assert.deepEqual([s.board_id, s.kasauti_version, s.assayed_at, s.state_sha256], ["B", VERSION, "2026-01-02T03:04:05Z", "0".repeat(64)]);
  assert.deepEqual(s.sources[0].segments, [{ i: 0, sha256_16: h }, { i: 1, sha256_16: sha256("a.txt\nx").slice(0, 16) }]);
  assert.deepEqual(Object.keys(s.entries), r.entries.map((x) => x.uid));
  assert.equal(Object.keys(s.entries).length, 2);
  assert.deepEqual(Object.values(s.entries)[0], { id: "g", verdict: "grounded", coverage: 1, flags: [], anchors: [{ doc: "a.txt", i: 0, sha256_16: h }] });
});
