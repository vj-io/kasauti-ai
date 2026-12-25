// checkAnswer and checkCitations.
import test from "node:test";
import assert from "node:assert/strict";
import { checkAnswer, sentences, checkCitations } from "./helpers.mjs";

test("sentence splitting keeps U.S., Rs., Section 2.06 and abbreviations whole", () => {
  assert.deepEqual(sentences("The U.S. Treasury paid. It cost Rs. 5 lakh. See Section 2.06. Then stop."), [
    "The U.S. Treasury paid.", "It cost Rs. 5 lakh.", "See Section 2.06.", "Then stop.",
  ]);
  for (const s of ["No. 4 applies", "Mr. Shah and Dr. Rao", "Acme Inc. Holdings", "Acme Ltd. 5 shares", "Co. Ltd", "A vs. B", "Sec. 4 and Art. 5", "See Mrs. K or Ms. P"]) {
    assert.deepEqual(sentences(s), [s], s);
  }
  assert.deepEqual(sentences('He said "stop." Then left! Why? ₹5 more. 9 days (all). "Yes." $4 due.'), [
    'He said "stop."', "Then left!", "Why?", "₹5 more.", "9 days (all).", '"Yes."', "$4 due.",
  ]);
  assert.deepEqual(sentences("fee of 2. then more"), ["fee of 2. then more"]); // lower case does not start a sentence
});

test("sentence splitting strips list markers, headings, quotes and emphasis", () => {
  assert.deepEqual(sentences("# Title\r\n- one\r* two\n• three\n> four\n1. five\n12) six\n\n**bold** `code` __u__\n2019. Year"), [
    "Title", "one", "two", "three", "four", "five", "six", "bold code u", "2019.", "Year",
  ]);
  assert.deepEqual(sentences("  \n\n"), []);
});

const SRC = { "a.txt": ["The loan amount is $94,000,000 under Section 2.01."], "b.txt": ["The maturity date is in 2030."] };

test("checkAnswer: verdicts, reasons and passages across all documents", () => {
  const r = checkAnswer("The loan amount is $94,000,000. The maturity date is in 2031. See Section 9.9 now.", SRC);
  assert.deepEqual(r.sentences.map((s) => s.verdict), ["grounded", "ungrounded", "ungrounded"]);
  assert.deepEqual(r.counts, { grounded: 1, ungrounded: 2 });
  assert.deepEqual(r.sentences[0].passages[0], { document: "a.txt", segment: 0, text: SRC["a.txt"][0] });
  assert.deepEqual(r.sentences[1].passages[0].document, "b.txt");
  assert.match(r.sentences[1].reasons[0], /2031/);
});

test("checkAnswer: a sentence with nothing to check is context", () => {
  const verdict = (s) => checkAnswer(s, SRC).sentences[0].verdict;
  assert.equal(verdict("Sure thing."), "context");
  assert.equal(verdict("Totally unrelated gibberish."), "unanchored"); // three words
  assert.equal(verdict("Total: 77."), "ungrounded"); // a number
  assert.equal(verdict("See Rule 8."), "ungrounded"); // a flag
  assert.notEqual(verdict("See Qwerty."), "context"); // two words, but the unseen name is flagged
  assert.deepEqual(checkAnswer("", SRC), { sentences: [], counts: {} });
  assert.equal(checkAnswer("The loan amount stated.", {}).sentences[0].verdict, "unanchored");
});

test("checkAnswer: a one-digit amount with a unit is a fact", () => {
  const src = { "invoice.txt": ["1. Goods: 40 boxes at Rs 500 each.", "GST at 5% is added.", "The warranty is for two years.", "A discount of 200 bps applies to the 7 regular buyers."] };
  const one = (s, from = src) => checkAnswer(s, from).sentences[0];
  assert.deepEqual([one("GST at 5% is added.").verdict, one("GST at five per cent is added.").reasons, one("The warranty is for 2 years.").reasons, one("The discount is 2%.").reasons], ["grounded", [], [], []]);
  assert.deepEqual([one("GST at 7% is added.").verdict, one("GST at 7% is added.").reasons], ["weak", ['No source document says "7%". Check it yourself.']]); // 7 buyers, not 7%
  assert.deepEqual([one("Delivery costs Rs 9.").verdict, one("Delivery costs Rs 9.").reasons], ["ungrounded", ['"Rs 9" does not appear in any source document.']]);
  assert.equal(one("The warranty is for 9 years.").verdict, "ungrounded");
  for (const s of ["Pay Rs 9 lakh.", "Pay $9,000.", "Pay $9.50.", "Growth was 19%.", "It is 3.9%."]) assert.ok(!one(s).reasons.some((r) => /"[^"]*9[^"]*"/.test(r)), s); // part of a longer number: the assay checks it
  assert.deepEqual(one("One day this will matter to buyers.").reasons, []);
  assert.equal(one("There are 9 of them.").verdict, "context"); // no unit
  assert.match(one("The rate is 5%.", { "rates.xlsx": ["Rate | 0.05"] }).reasons[0], /No source document says "5%"/); // a percent cell holds 0.05
  assert.equal(one("Fees rose by 5%.", { a: ["Fees were 100 and are now 105."] }).verdict === "ungrounded", true);
  assert.equal(one("Fees rose from 100 to 105, or 5%.", { a: ["Fees were 100 and are now 105."] }).verdict, "weak"); // computed from sourced numbers
});

test("checkAnswer: the number of a clause does not support an amount", () => {
  const src = { "lease.txt": ["2. The deposit is Rs 1,50,000.", "3. The monthly rent is Rs 48,500.", "(4) Notice is two months."] };
  const one = (s, from = src) => checkAnswer(s, from).sentences[0].verdict;
  assert.deepEqual(["The deposit is ₹3 lakh.", "The deposit is ₹4 lakh.", "Notice is 3 months.", "The deposit is ₹1.5 lakh.", "Notice is 2 months."].map((s) => one(s)), ["ungrounded", "ungrounded", "ungrounded", "grounded", "grounded"]);
  assert.equal(one("Revenue was ₹3 crore.", { "sales.xlsx": ["Rs crore | 2026", "Revenue | 3"] }), "weak"); // the unit may stand in a column heading
});

test("citations: code is compared only within its sentence", () => {
  assert.deepEqual(status("The value `v1 = 1` is set at src/a.ts:1. See src/a.ts:30 for the rest."), [["exact", 1], ["unverified", null]]);
  assert.deepEqual(status("The value is `v5 = 5`. It is set at src/a.ts:5."), [["exact", 5]]);
  assert.deepEqual(status("The value `v5 = 5. Then` is at src/a.ts:5."), [["wrong", null]]); // a full stop in the code does not split it
});

const FILE = Array.from({ length: 40 }, (_, i) => `const v${i + 1} = ${i + 1};`).join("\n");
const read = (p) => (p === "src/a.ts" ? FILE : p === "crlf.txt" ? "one\r\ntwo   spaced\r\nthree" : null);
const cite = (s) => checkCitations(s, read);
const status = (s) => cite(s).map((c) => [c.status, c.foundAt]);

test("citations: each status", () => {
  assert.deepEqual(status("src/a.ts:20 has `v20 = 20`"), [["exact", 20]]);
  assert.deepEqual(status("src/a.ts:20 has `v30 = 30`"), [["moved", 30]]);
  assert.deepEqual(status("src/a.ts:20 has `v10 = 10`"), [["moved", 10]]);
  assert.deepEqual(status("src/a.ts:20 has `v31 = 31`"), [["wrong", 31]]); // 11 lines away
  assert.deepEqual(status("src/a.ts:20 has `v9 = 9`"), [["wrong", 9]]);
  assert.deepEqual(status("src/a.ts:20 has `nothing like it`"), [["wrong", null]]);
  assert.deepEqual(status("src/a.ts:20 is fine"), [["unverified", null]]);
  assert.deepEqual(status("src/b.ts:1 is fine"), [["missing_file", null]]);
  assert.deepEqual(status("src/a.ts:41 `v1 = 1`"), [["out_of_range", null]]);
  assert.deepEqual(status("src/a.ts:0"), [["out_of_range", null]]);
  assert.deepEqual(status("src/a.ts:40"), [["unverified", null]]);
  assert.match(cite("src/a.ts:20 `v21 = 21`")[0].message, /1 line away/);
  assert.match(cite("src/a.ts:20 `v22 = 22`")[0].message, /2 lines away/);
});

test("citations: ranges", () => {
  const [c] = cite("src/a.ts:5-8 `v7 = 7`");
  assert.deepEqual([c.path, c.line, c.endLine, c.status], ["src/a.ts", 5, 8, "exact"]);
  assert.deepEqual(status("src/a.ts:5-8 `v18 = 18`"), [["moved", 18]]); // 10 after the end
  assert.deepEqual(status("src/a.ts:5-8 `v19 = 19`"), [["wrong", 19]]);
  assert.deepEqual(status("src/a.ts:8-5"), [["out_of_range", null]]);
  assert.deepEqual(status("src/a.ts:39-41"), [["out_of_range", null]]);
});

test("citations: per answer line, CRLF files, squashed spaces, citations are not quotes", () => {
  assert.deepEqual(status("`v3 = 3`\nsrc/a.ts:3"), [["unverified", null]]);
  assert.deepEqual(status("see crlf.txt:2 `two    spaced`"), [["exact", 2]]);
  assert.deepEqual(status("`src/a.ts:3`"), [["unverified", null]]);
  assert.deepEqual(status("`src/a.ts:3` and `src/a.ts:4`: `v4 = 4`"), [["moved", 4], ["exact", 4]]);
  assert.deepEqual(status("src/a.ts:3 `  `"), [["unverified", null]]);
  assert.deepEqual(status("no citation here: 12"), []);
  assert.deepEqual(status("http://host.com:80/x and v1.2:3"), []);
});

test("citations: the file is read once", () => {
  let reads = 0;
  checkCitations("x.ts:1 x.ts:2\nx.ts:3", () => { reads++; return null; });
  assert.equal(reads, 1);
});

test("citations: a Windows path is not reduced to its file name", () => {
  const got = cite("see src\\a.ts:3").map((c) => c.path);
  assert.notDeepEqual(got, ["a.ts"]);
});

test("citations: long hostile lines finish quickly", () => {
  const t = performance.now();
  for (const line of ["a/".repeat(100_000), "@".repeat(100_000), `${"a.".repeat(100_000)}:`, "`".repeat(100_000), "a.ts:1".repeat(5000)]) cite(line);
  assert.ok(performance.now() - t < 5000);
});

test("checkAnswer: $94 million matches a source that says $94,000,000", () => {
  assert.equal(checkAnswer("The loan amount is $94 million.", { a: ["The loan amount is $94,000,000."] }).sentences[0].reasons.length, 0);
});

test("citations: path:line:column, a trailing colon and either slash are read", () => {
  const got = checkCitations("a.ts:2:7 and a.ts:3: error, src\\b.ts:1", (p) => ({ "a.ts": "1\n2\n3", "src/b.ts": "1" })[p] ?? null);
  assert.deepEqual(got.map((c) => [c.path, c.line, c.endLine, c.status]), [["a.ts", 2, 2, "unverified"], ["a.ts", 3, 3, "unverified"], ["src/b.ts", 1, 1, "unverified"]]);
});

test("citations: many citations and quotes on one line stay fast on a long file", () => {
  const start = performance.now(), file = Array.from({ length: 20_000 }, (_, i) => `line ${i} of the file`).join("\n");
  const row = Array.from({ length: 200 }, (_, i) => `a.ts:${i + 1} \`nothing ${i}\``).join(" ");
  assert.equal(checkCitations(row, () => file).filter((c) => c.status === "wrong").length, 200);
  assert.ok(performance.now() - start < 10_000);
});
