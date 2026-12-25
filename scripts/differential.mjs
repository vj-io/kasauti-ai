// Differential test: random boards and sources through the Python reference and the TypeScript port.
// Usage: node scripts/differential.mjs [cases] [seed]      needs python3 (standard library only)
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";
import { assay, segments } from "../packages/core/dist/index.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [cases, seed] = [Number(process.argv[2] ?? 400), Number(process.argv[3] ?? 7)];
let s = seed >>> 0;
const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
const int = (n) => Math.floor(rnd() * n), pick = (a) => a[int(a.length)];

// Known, deliberate difference, kept out of the pool: Python's re.I lets [A-Z] match the Turkish "İ" and "ı",
// so the reference reads "Section 6.56İstanbul" as a reference to "6.56İ" and flags it. The port does not.
const WORDS = "the Borrower shall pay Agent annual fee Lender Zürich Zurich naïve covenant's cross-default Schedule Estimate leverage ratio Sept straße ﬁnance ＦＵＬＬ किराया Москва 日本 😀 _x_ Notes due".split(" ");
const NUMBERS = ["$50,000", "$4.1 million", "4,100,000", "2.01 million", "0.0078125", "0.00001", "0.0000001", "1e5", "4.25%", "425 bps", "4.25 per cent", "4.25 per\u00a0cent",
  "₹5 crore", "12.5 lakh", "₹५,००,०००", "٣٤٥", "1.2B", "2bn", "1.5 bn", "$4.1 billion", "3 mm", "7 kk", "5 mé", "12345678901234567890123", "99.9999999999", "1,", "10,20", "3.5.2", "250 basis points", "$ 9", "10%", "0.5", "007", "2028", "1.0000001", "₹2.5 Cr", "25,000,000", "25 lacs", "5 lack", "12 mn", "1.2 trillion", "3 tn", "2 crow", ".75%", "$.5 million", "x.5", "0.75%"];
const REFS = ["Section 2.06", "Section 2.0", "Section 6.5", "Section 6.56", "section 6.5a", "Article 9", "Annexure 4", "Annex 12", "Schedule 6.01", "Rule 10B", "xSection 7", "éSection 8", "Clause  3.1"];
const GLUE = [" ", " ", " ", " ", ". ", ": ", ", ", "\n", "\u00a0", " (", ") ", "; ", ""];
const text = (n) => { let t = ""; for (let i = 0; i < n; i++) t += pick(rnd() < 0.55 ? WORDS : rnd() < 0.7 ? NUMBERS : REFS) + pick(GLUE); return t; };
const DOCS = ["draft-credit-agreement.docx", "Commitment_Letter.docx", "fees.xlsx", "Ünï.txt", "😀.txt", "ﬀ.txt"];

const input = Array.from({ length: cases }, () => {
  const names = DOCS.filter(() => rnd() < 0.5);
  const sources = Object.fromEntries(names.map((d) => [d, Array.from({ length: int(8) }, () => text(1 + int(14)))]));
  const all = Object.values(sources).flat();
  const entries = Array.from({ length: int(9) }, () => ({
    id: `e${int(5)}`, type: pick(["observation", "observation", "observation", "analysis", "calculation"]),
    content: rnd() < 0.4 && all.length ? pick(all) + pick(GLUE) + text(int(3)) : text(int(12)),
    source: pick([null, { document: pick([...DOCS, "Draft Credit Agreement", "commitment", "nowhere.pdf", "", " fees ", "Side commitment letter no 7 of 2031", "Commitment Letter dated 2 May", "r", "credit"]), evidence: pick(["", "q"]) }]),
    confidence: pick([null, 0.5, 0.9, 1]), supports: Array.from({ length: int(3) }, () => `e${int(6)}`),
  }));
  return { sources, entries, paragraphs: Array.from({ length: 2 }, () => text(40 + int(160))) };
});

const driver = `
import sys, json; sys.dont_write_bytecode = True; sys.path.insert(0, sys.argv[1])
from kasauti import assay
import re
src = open(sys.argv[1] + '/extract.py', encoding='utf-8').read()
ns = {'re': re}; exec(src[src.index('SENT = '):src.index("if __name__")], ns)
json.dump([dict(assay=assay(dict(entries=c['entries']), c['sources']), segments=ns['segments'](c['paragraphs'])) for c in json.load(sys.stdin)], sys.stdout)`;
const py = spawnSync("python3", ["-c", driver, join(root, "reference")], { input: JSON.stringify(input), encoding: "utf8", maxBuffer: 2 ** 30 });
if (py.status !== 0) { console.error(py.stderr); process.exit(2); }

const seen = {};
JSON.parse(py.stdout).forEach((want, n) => {
  const c = input[n];
  const got = assay({ task: "", entries: c.entries.map((e) => ({ worker: "", iteration: 0, status: "active", ...e })) }, c.sources);
  want.assay.entries.forEach((e, i) => {
    const { index, id, uid, unconfirmed, ...g } = got.entries[i];
    assert.deepEqual(g, e, `case ${n} entry ${i}: ${JSON.stringify(c.entries[i].content)}`);
    seen[e.verdict] = (seen[e.verdict] ?? 0) + 1;
  });
  assert.deepEqual(got.summary, want.assay.summary, `case ${n} summary`);
  assert.deepEqual(segments(c.paragraphs), want.segments, `case ${n} segments`);
});
const missing = ["grounded", "weak", "unanchored", "misattributed?", "ungrounded", "tainted", "no_document"].filter((v) => !seen[v]);
assert.deepEqual(missing, [], "every verdict must occur, or the comparison proves little");
console.log(`differential: ${cases} boards, seed ${seed}, identical. Verdicts seen: ${JSON.stringify(seen)}`);
