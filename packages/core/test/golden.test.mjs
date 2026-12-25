// Golden parity tests. These must pass before anything else is built.
// They compare the TypeScript port with the output of reference/kasauti.py.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const golden = join(here, "..", "..", "..", "golden");
const load = (name) => JSON.parse(readFileSync(join(golden, name), "utf8"));

const BOARDS = ["credit-agreement", "safe-agreement", "sanctions", "ucc-liens", "merger-remedies"];

/** Map a golden mini-board (swarm snapshot fields) to the internal Board type. */
function toBoard(mini) {
  return {
    task: mini.task ?? "",
    entries: mini.entries.map((e) => ({
      id: e.id,
      type: e.type,
      content: e.content,
      source: e.source ?? null,
      worker: e.created_by?.worker_id ?? "",
      iteration: e.created_by?.iteration ?? 0,
      confidence: e.confidence ?? null,
      status: e.status ?? "active",
      supports: e.supports ?? [],
    })),
  };
}

const core = await import("../dist/index.js").catch(() => null);

test("core is built", () => {
  assert.ok(core, "Run `npm run build` first.");
  assert.ok(existsSync(join(golden, "tokens.json")), "golden/ is missing. Copy it from the planning package.");
});

test("tokens: numbers() and words() match the reference", { skip: !core?.numbers }, () => {
  for (const c of load("tokens.json")) {
    assert.deepEqual([...core.numbers(c.text)].sort(), c.numbers, `numbers(${JSON.stringify(c.text)})`);
    assert.deepEqual([...core.words(c.text)].sort(), c.words, `words(${JSON.stringify(c.text)})`);
  }
});

for (const b of BOARDS) {
  test(`assay parity: ${b}`, { skip: !core }, () => {
    const expected = load(`assay_${b}.json`);
    const got = core.assay(toBoard(load(`board_${b}.json`)), load(`sources_${b}.json`));
    assert.deepEqual(got.summary, expected.summary, "summary");
    assert.equal(got.entries.length, expected.entries.length, "entry count");
    for (let i = 0; i < expected.entries.length; i++) {
      const e = expected.entries[i], g = got.entries[i];
      const where = `${b} entry #${i}`;
      assert.equal(g.verdict, e.verdict, `${where} verdict`);
      assert.deepEqual(g.flags, e.flags, `${where} flags`);
      assert.deepEqual(g.poison, e.poison, `${where} poison`);
      assert.deepEqual(g.tainted_by, e.tainted_by ?? [], `${where} tainted_by`);
      assert.deepEqual(g.anchors, e.anchors, `${where} anchors`);
      assert.deepEqual(g.alternates, e.alternates, `${where} alternates`);
      assert.equal(Math.round(g.coverage * 1000), Math.round(e.coverage * 1000), `${where} coverage`);
    }
  });
}

test("deterministic: two runs give identical JSON", { skip: !core }, () => {
  const board = toBoard(load("board_safe-agreement.json")), src = load("sources_safe-agreement.json");
  assert.equal(JSON.stringify(core.assay(board, src)), JSON.stringify(core.assay(board, src)));
});
