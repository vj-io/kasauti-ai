// Boards for the report tests: the published ones in golden/, and one built to break the page.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assay, loadBoard } from "@kasauti/core";
import { renderReport } from "../dist/index.js";

const golden = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "golden");
const load = (name) => JSON.parse(readFileSync(join(golden, name), "utf8"));

export function input(name) {
  const { board } = loadBoard(load(`board_${name}.json`)), sources = load(`sources_${name}.json`);
  return { board, sources, result: assay(board, sources), title: name, assayedAt: "2026-12-25T06:00:00Z" };
}
export const flagship = input("credit-agreement");
export const flagshipHtml = renderReport(flagship);

export const ATTACK = `</script><img src=x onerror="window.pwned=1"><!--<script>window.pwned=1</script>`;
const entry = (over) => ({ id: "e1", type: "observation", content: "The fee is $77,000.", source: { document: "a.txt", section: null, evidence: "" }, worker: "w", iteration: 0, confidence: 1, status: "active", supports: [], ...over });

export function hostile() {
  const sources = {
    "a.txt": [`The fee is set out in the letter. ${ATTACK}`, "Line\u2028separator\u2029and \u202Ereversed\u202C text about the letter fee."],
    [`"><img src=x onerror="window.pwned=1">.txt`]: [`Payment ${ATTACK}`],
    ["__proto__"]: ["A document with an awkward name about payment."],
  };
  const board = {
    task: ATTACK,
    entries: [
      entry({ id: ATTACK, content: `The letter fee is $77,000. ${ATTACK}`, worker: ATTACK, status: ATTACK, source: { document: "a.txt", section: ATTACK, evidence: ATTACK } }),
      entry({ content: `Fee of \u202E000,77$\u202C and \u0000 $88,000 in the letter` }),
      entry({ content: `The letter fee is $99,000 ${"W".repeat(100_000)}` }),
      entry({ content: "Payment about 12,345", source: { document: `"><img src=x onerror="window.pwned=1">.txt`, section: null, evidence: "" } }),
      entry({ content: "Awkward payment document", source: { document: "__proto__", section: null, evidence: "" } }),
      entry({ content: "It cites nothing real", source: { document: ATTACK, section: null, evidence: "" } }),
      // Two conclusions that support each other, and one that supports itself.
      entry({ id: "c1", type: "analysis", content: "So the letter fee is $77,000 in all", supports: ["c2"] }),
      entry({ id: "c2", type: "analysis", content: "Hence the letter fee is $77,000 again", supports: ["c1", "c2"] }),
      entry({ id: "L".repeat(300), type: ATTACK, content: "x", supports: ["nowhere", ATTACK] }),
    ],
  };
  return { board, sources, result: assay(board, sources), title: `</title>${ATTACK}`, assayedAt: ATTACK };
}
