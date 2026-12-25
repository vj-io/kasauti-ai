// Time the TypeScript port on the published boards: reading the sources is not included, building the index is.
// Usage: node bench/port_time.mjs   (writes bench/results/port_time.json; run it on a quiet machine)
import { readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { assay, loadBoard } from "../packages/core/dist/index.js";

const RUNS = 15, read = (f) => JSON.parse(readFileSync(new URL(`../golden/${f}`, import.meta.url), "utf8"));
const boards = {};
for (const name of ["credit-agreement", "safe-agreement", "sanctions", "ucc-liens", "merger-remedies"]) {
  const { board } = loadBoard(read(`board_${name}.json`)), sources = read(`sources_${name}.json`);
  const ms = Array.from({ length: RUNS }, () => { const t = performance.now(); assay(board, sources); return performance.now() - t; }).sort((a, b) => a - b);
  boards[name] = { entries: board.entries.length, fastest_ms: Math.round(ms[0]), median_ms: Math.round(ms[RUNS >> 1]) };
}
const out = { runs: RUNS, cpu: cpus()[0].model.trim(), node: process.version, boards };
writeFileSync(new URL("results/port_time.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log(out);
