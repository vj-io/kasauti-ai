// The home-loan example is the first thing a reader runs. Its board was written by the real blackboard-mcp server.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const kasauti = (...args) => {
  const r = spawnSync(process.execPath, ["packages/cli/dist/index.js", ...args], { cwd: root, encoding: "utf8" });
  return { status: r.status, json: () => JSON.parse(r.stdout) };
};

test("home loan: only the two invented charges and what was built on them are flagged", () => {
  const r = kasauti("assay", "examples/home-loan/board/state.json", "--json"), entries = r.json().entries;
  assert.equal(r.status, 0);
  assert.deepEqual(entries.map((e) => [e.id, e.verdict]), [
    ["e1", "grounded"], ["e2", "grounded"], ["e3", "grounded"], ["e4", "grounded"], ["e5", "ungrounded"], ["e6", "ungrounded"], ["e7", "grounded"],
    ["e8", "tainted"], ["e9", "tainted"],
  ]);
  assert.equal(kasauti("gate", "examples/home-loan/board/state.json").status, 1);
});

test("home loan: the answer check marks the same two charges", () => {
  const r = kasauti("check", "examples/home-loan/answer.md", "--sources", "examples/home-loan/documents", "--json");
  assert.equal(r.status, 1);
  assert.deepEqual(r.json().sentences.map((s) => s.verdict), ["grounded", "grounded", "ungrounded", "ungrounded", "grounded"]);
});
