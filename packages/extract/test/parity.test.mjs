// Parity gate: every segment of every file behind golden/sources_*.json must be identical.
// The source documents are not in the repository. Fetch them with `bash scripts/repro.sh`,
// or point KASAUTI_LAB at an existing harvey-labs checkout.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadSources } from "../dist/node.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const lab = process.env.KASAUTI_LAB ?? join(root, "_work", "lab");
const TASKS = { // labels and folders from reference/run_examples.py
  "credit-agreement": "banking-finance/compare-credit-agreement-to-commitment-letter",
  "safe-agreement": "emerging-companies-venture-capital/draft-safe-agreement",
  "sanctions": "international-trade-sanctions/extract-transaction-entity-details",
  "ucc-liens": "banking-finance/extract-lien-and-debt-information-from-ucc-filings",
  "merger-remedies": "antitrust-competition/compare-proposed-merger-remedies-against-precedent-commitment-decisions",
};
const skip = existsSync(join(lab, "tasks")) ? false : `No source documents at ${lab}. Run \`bash scripts/repro.sh\` or set KASAUTI_LAB.`;

let same = 0, seen = 0;
for (const [label, task] of Object.entries(TASKS)) {
  test(`parity: ${label}`, { skip }, async () => {
    const golden = JSON.parse(readFileSync(join(root, "golden", `sources_${label}.json`), "utf8"));
    const dir = join(lab, "tasks", task, "documents");
    assert.deepEqual(readdirSync(dir).sort(), Object.keys(golden).sort());
    const { sources } = await loadSources(dir);
    for (const [name, want] of Object.entries(golden)) {
      seen++;
      const got = sources[name] ?? [];
      const at = want.findIndex((s, i) => s !== got[i]);
      assert.equal(at, -1, `${name} segment ${at}\n  want ${JSON.stringify(want[at])}\n  got  ${JSON.stringify(got[at])}`);
      assert.equal(got.length, want.length, `${name}: extra segment ${JSON.stringify(got[want.length])}`);
      same++;
    }
  });
}
test("parity: every golden document was compared", { skip }, (t) => {
  t.diagnostic(`${same} of ${seen} files identical`);
  assert.equal(seen, 36);
  assert.equal(same, seen);
});
