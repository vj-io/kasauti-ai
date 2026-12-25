// Contents-page signal, and what the gate and the safe context do with it and with retired entries.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assay, buildCorpus, gate, headingOnly as find, loadBoard, safeContext, toCertificate } from "../dist/index.js";

const golden = (n) => JSON.parse(readFileSync(new URL(`../../../golden/${n}`, import.meta.url), "utf8"));
const bench = (n) => JSON.parse(readFileSync(new URL(`../../../bench/${n}`, import.meta.url), "utf8"));
const obs = (section, content = "The fee is payable.", more = {}) => ({ id: "e1", type: "observation", content, source: { document: "a.txt", section, evidence: "" }, worker: "", iteration: 0, confidence: 1, status: "active", supports: [], ...more });
const sources = { "a.txt": ["Section 2.05 | Interest", "Section 2.06 | Fees; Other Fees", "Schedule 1 | Notices", "1. The parties agree.", "Section 2.06 Fees; Other Fees", "The fee is payable."] };
const headingOnly = (board, src) => find(board, src, buildCorpus(src));
const hits = (...sections) => [...headingOnly({ task: "", entries: sections.map((s) => obs(s)) }, sources)];

test("a label with its layout gap that matches a contents line is found, whatever the gap is made of", () => {
  assert.deepEqual(hits("Section 2.06            Fees; Other Fees", "Section 2.06\tFees; Other Fees", "Section 2.06 ....... Fees; Other Fees"), [0, 1, 2]);
});

test("a proper citation, a label with text behind it and an unknown document are left alone", () => {
  assert.deepEqual(hits("Section 2.06 Fees; Other Fees", "Section 2.06", "Section 2.06            Fees; Other Fees (part 2)", "Section 9.99            Nothing", ""), []);
  assert.deepEqual(hits("Schedule 1            Notices"), [], "the last contents line may have the text after it");
  const cites = (document) => headingOnly({ task: "", entries: [obs("", "x", { source: { document, section: "Section 2.06            Fees; Other Fees", evidence: "" } })] }, sources).size;
  assert.deepEqual(["constructor", "other.txt", "", "a.docx"].map(cites), [0, 0, 0, 1], "names resolve as they do for verdicts");
});

test("the five published boards: found on one, matching the rebuilt reader input, with no hit elsewhere", () => {
  const bare = new Set(bench("root_cause/heading_only_sections.json"));
  for (const b of ["credit-agreement", "safe-agreement", "sanctions", "ucc-liens", "merger-remedies"]) {
    const { board } = loadBoard(golden(`board_${b}.json`)), found = headingOnly(board, golden(`sources_${b}.json`));
    if (b !== "credit-agreement") { assert.equal(found.size, 0, b); continue; }
    const rebuilt = board.entries.flatMap((e, i) => (e.type === "observation" && bare.has(e.source?.section ?? "") ? [i] : []));
    assert.ok(rebuilt.length > 1000);
    assert.deepEqual(rebuilt.filter((i) => !found.has(i)), [], "every entry read from a bare heading is found");
    const unsupported = golden(`assay_${b}.json`).entries.flatMap((r, i) => (r.verdict === "ungrounded" ? [i] : []));
    assert.equal(unsupported.filter((i) => !found.has(i)).length, bench("results/root_cause.json").unsupported_from_other_workers);
  }
});

test("the safe context holds such entries back and says why; the gate only notes them", () => {
  const board = { task: "", entries: [obs("Section 2.06            Fees; Other Fees"), obs("Section 2.06")] }, result = assay(board, sources);
  assert.deepEqual(result.entries.map((r) => [r.verdict, r.heading_only]), [["grounded", true], ["grounded", undefined]]);
  const safe = safeContext(board, result, sources);
  assert.deepEqual([safe.entries.map((e) => e.index), safe.withheld.heading_only, safe.withheld.examples[0].verdict], [[1], 1, "heading_only"]);
  assert.equal(gate(result).pass, true);
  assert.match(gate(result).notes.join(" "), /1 observations are filed under a line of the contents page/);
  assert.match(toCertificate(result, board, sources).hygiene.join(" "), /1 of 2 observations are filed under a line/);
});

test("the gate passes once the agent retires the unsupported fact and the conclusion built on it", () => {
  const bad = obs("Section 2.06", "The agency fee payable is $50,000."), built = { ...bad, type: "analysis", id: "e2", content: "The agency fee payable of $50,000 is low." };
  const at = (status) => gate(assay({ task: "", entries: [obs("Section 2.06"), { ...bad, status }, { ...built, status }] }, sources));
  assert.deepEqual(at("active").violations.map((v) => v.rule), ["maxUngrounded", "maxTainted"]);
  assert.equal(at("superseded").pass, true);
  assert.equal(at("retracted").pass, true);
});

test("the gate never passes a board on which nothing could be checked", () => {
  const uncited = obs("", "A fact.", { source: null });
  for (const entries of [[], [uncited], [{ ...uncited, type: "analysis" }]]) assert.deepEqual(gate(assay({ task: "", entries }, sources)).violations.map((v) => v.rule), ["nothing_to_check"]);
});
