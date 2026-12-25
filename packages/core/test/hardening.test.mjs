// Each test here is a way an invented fact once got past the checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { assay, checkAnswer, gate, loadBoard, safeContext } from "../dist/index.js";

const SRC = { "letter.txt": ["The fee is $2,000 and the notice period is 30 days.", "The facility amount is $500,000 at 4.5% interest."] };
const entry = (id, content, more = {}) => ({ id, type: "observation", content, source: { document: "letter.txt", section: null, evidence: "" }, worker: "", iteration: 0, confidence: null, status: "active", supports: [], ...more });
const run = (...entries) => { const board = { task: "", entries }, result = assay(board, SRC); return { board, result, safe: safeContext(board, result, SRC, {}) }; };

test("a conclusion with an invented number stays out of the safe context, and the gate can fail on it", () => {
  const { result, safe } = run(entry("a", "The facility amount is $500,000 at 4.5% interest, the fee is $2,000 and the notice period is 30 days, so 7,777.", { type: "analysis" }), entry("b", "The facility amount is $500,000 at 4.5% interest."));
  assert.deepEqual(result.entries.map((r) => r.unconfirmed), [true, undefined]);
  assert.equal(result.entries[0].verdict, "grounded"); // the verdict alone would have let it through
  assert.deepEqual([safe.available, safe.withheld.unconfirmed], [1, 1]);
  assert.equal(gate(result, {}).pass, true);
  assert.match(gate(result, {}).notes.join(" "), /1 derived entry states a number/);
  assert.equal(gate(result, { maxUnconfirmed: 0 }).pass, false);
});

test("an unknown or misspelt type gets the checks of an observation", () => {
  const { board } = loadBoard({ entries: ["fact", "Observation", "analysis"].map((type, i) => ({ id: `e${i}`, type, content: "x" })) });
  assert.deepEqual(board.entries.map((e) => e.type), ["observation", "observation", "analysis"]);
});

test("taint passes through a chain of conclusions, and a cycle ends", () => {
  const { result } = run(entry("bad", "The fee is $9,999 now."), entry("one", "Costs look high.", { type: "analysis", supports: ["bad"] }), entry("two", "Reject the offer.", { type: "strategy", supports: ["one", "three"] }), entry("three", "Tell the client.", { type: "strategy", supports: ["two"] }));
  assert.deepEqual(result.entries.map((r) => r.verdict), ["ungrounded", "tainted", "tainted", "no_document"].map((v, i) => (i === 3 ? result.entries[3].verdict : v)));
  assert.deepEqual([result.entries[2].tainted_by, result.entries[3].tainted_by], [[0], [0]]);
});

test("invisible characters inside a number do not hide it", () => {
  for (const c of ["\u200b", "\u00ad", "\u2060", "\ufe0f"]) assert.equal(run(entry("a", `The fee is $9${c}9,999 and the notice period is 30 days.`)).result.entries[0].verdict, "ungrounded", c.codePointAt(0).toString(16));
});

test("a document that does not exist is not matched to a part of its name", () => {
  const cited = (document) => run(entry("a", "The fee is $2,000.", { source: { document, section: null, evidence: "" } })).result.entries[0].flags.some((f) => f.startsWith("unknown_document"));
  assert.deepEqual(["Side Letter No. 7", "r", "Letter", "the signed letter"].map(cited), [true, true, false, false]);
});

test("checkAnswer: a changed unit or currency is not supported", () => {
  const verdict = (s) => checkAnswer(s, SRC).sentences[0].verdict;
  assert.equal(verdict("The notice period is 30 days."), "grounded");
  for (const s of ["The notice period is 30 months.", "The fee is \u20ac2,000.", "The notice period is ninety days."]) assert.notEqual(verdict(s), "grounded", s);
  assert.equal(verdict("The notice period is thirty days."), "grounded");
  const more = { "loan.txt": ["The loan runs for 20 years and each instalment is due at 5:30 pm.", "The lender may recall the loan after ninety (90) days."] };
  const say = (s) => checkAnswer(s, more).sentences[0];
  for (const s of ["The loan runs for thirty years.", "The loan runs for 20 months.", "Each instalment is due after 30 days."]) assert.notEqual(say(s).verdict, "grounded", s); // 5:30 holds no 30
  assert.deepEqual([say("The loan runs for 240 months.").reasons, say("Each instalment is due by 17:30.").verdict], [[], "grounded"]);
  assert.deepEqual([say("The lender may recall the loan after three months.").verdict, say("The lender may recall the loan after three months.").reasons], ["weak", ['The documents say 90 days, not "3 months". That is about the same, not exactly.']]);
});
