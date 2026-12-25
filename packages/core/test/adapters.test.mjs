// Both published board formats, and damaged input.
import test from "node:test";
import assert from "node:assert/strict";
import { loadBoard, fromSwarmSnapshot, fromMcpState, mcpSources } from "./helpers.mjs";

const swarm = {
  task_instruction: "Review", documents: [{ id: "doc_1", name: "a.docx" }],
  entries: [{ id: "e1", type: "observation", content: "c", source: { document: "a.docx", section: "2", evidence: "q" }, created_by: { worker_id: "w1", iteration: 3 }, confidence: 0.5, status: "resolved", supports: ["e0"] }],
};
const mcp = {
  id: "ab12", task: "Review", created_at: "x",
  documents: [{ id: "doc_1", name: "a.docx", text: "one\r\ntwo\n\n" }],
  entries: [{ id: "e1", type: "analysis", content: "c", source: { document: "doc_1" }, created_by: "agent", iteration: 2, supports_entries: ["e0"] }],
};

test("swarm snapshot", () => {
  assert.deepEqual(loadBoard(swarm), {
    format: "swarm", boardId: null, sources: {},
    board: { task: "Review", entries: [{ id: "e1", type: "observation", content: "c", source: { document: "a.docx", section: "2", evidence: "q" }, worker: "w1", iteration: 3, confidence: 0.5, status: "resolved", supports: ["e0"] }] },
  });
});

test("blackboard-mcp state: document IDs become names, text becomes segments", () => {
  assert.deepEqual(loadBoard(mcp), {
    format: "mcp", boardId: "ab12", sources: { "a.docx": ["one", "two"] },
    board: { task: "Review", entries: [{ id: "e1", type: "analysis", content: "c", source: { document: "a.docx", section: null, evidence: "" }, worker: "agent", iteration: 2, confidence: null, status: "active", supports: ["e0"] }] },
  });
});

test("auto detection uses each MCP sign, and task_instruction wins", () => {
  const format = (o) => loadBoard(o).format;
  assert.equal(format({ entries: [] }), "swarm");
  assert.equal(format({ entries: [], created_at: "x" }), "mcp");
  assert.equal(format({ entries: [], documents: [{ text: "" }] }), "mcp");
  assert.equal(format({ entries: [], documents: [{ read_status: "unread" }] }), "mcp");
  assert.equal(format({ entries: [{ supports_entries: [] }] }), "mcp");
  assert.equal(format({ entries: [], documents: [null, 3, "text"] }), "swarm");
  assert.equal(format({ entries: [], created_at: "x", task_instruction: "t" }), "swarm");
  assert.equal(loadBoard(swarm, "mcp").format, "mcp");
  assert.equal(loadBoard(mcp, "swarm").format, "swarm");
  assert.equal(loadBoard({ entries: [], created_at: "x" }).boardId, null);
});

test("task falls back from task_instruction to task to empty", () => {
  assert.equal(fromSwarmSnapshot({ entries: [], task: "b" }).task, "b");
  assert.equal(fromSwarmSnapshot({ entries: [] }).task, "");
  assert.equal(fromMcpState({ entries: [] }).task, "");
});

test("damaged input is refused with a message that says what to do", () => {
  for (const json of [null, 1, "x", [], {}, { entries: {} }]) {
    for (const load of [loadBoard, fromSwarmSnapshot, fromMcpState]) assert.throws(() => load(json), /has no "entries" array\. Pass a blackboard snapshot/);
  }
  for (const bad of [null, 1, "x", []]) assert.throws(() => loadBoard({ entries: [{}, bad] }), /Entry 1 is not an object.*export it again/);
});

test("wrong field types become empty values", () => {
  const [e] = fromSwarmSnapshot({ entries: [{ id: {}, content: null, source: "a.txt", created_by: null, confidence: "0.9", supports: "e1", iteration: "x" }] }).entries;
  assert.deepEqual(e, { id: "", type: "", content: "", source: null, worker: "", iteration: 0, confidence: null, status: "active", supports: [] });
  assert.deepEqual(fromSwarmSnapshot({ entries: [{ source: {} }] }).entries[0].source, { document: null, section: null, evidence: "" });
});

test("numbers given where strings are expected", () => {
  const [e] = fromSwarmSnapshot({ entries: [{ id: 7, content: 5, supports: [1, "e2", null, {}], created_by: 4, iteration: "3", source: { document: 2, section: 1.5 } }] }).entries;
  assert.deepEqual([e.id, e.content, e.supports, e.worker, e.iteration], ["7", "5", ["1", "e2"], "4", 3]);
  assert.deepEqual(e.source, { document: "2", section: "1.5", evidence: "" });
});

test("supports falls back to supports_entries", () => {
  assert.deepEqual(fromSwarmSnapshot({ entries: [{ supports: [], supports_entries: ["a"] }] }).entries[0].supports, ["a"]);
});

test("duplicate and missing document names get distinct names", () => {
  const state = {
    created_at: "x",
    documents: [{ id: "d1", name: "a.txt", text: "one" }, { id: "d2", name: "a.txt", text: "two" }, { id: "d3", text: "three" }, { id: "d4", name: "empty.txt", text: "  \n " }, null],
    entries: ["d1", "d2", "d3", "other"].map((d) => ({ source: { document: d } })),
  };
  const got = loadBoard(state);
  assert.deepEqual(got.board.entries.map((e) => e.source.document), ["a.txt (d1)", "a.txt (d2)", "d3", "other"]);
  assert.deepEqual(got.sources, { "a.txt (d1)": ["one"], "a.txt (d2)": ["two"], d3: ["three"] });
});

test("document names __proto__ and numbers stay ordinary keys", () => {
  const src = mcpSources({ documents: [{ id: "d1", name: "__proto__", text: "x" }, { id: "d2", name: 12, text: "y" }, { id: "d3", name: "constructor", text: "z" }] });
  assert.deepEqual(Object.keys(src).sort(), ["12", "__proto__", "constructor"]);
  assert.deepEqual(Object.getOwnPropertyDescriptor(src, "__proto__").value, ["x"]);
  assert.equal(Object.getPrototypeOf(src), Object.prototype);
  for (const json of [null, 1, [], {}, { documents: "x" }]) assert.deepEqual(mcpSources(json), {});
});

test("a long stored document is segmented", () => {
  const text = `${"a".repeat(400)}. ${"B".repeat(400)}.`;
  assert.equal(mcpSources({ documents: [{ id: "d", name: "n", text }] }).n.length, 2);
});

test("a name that looks like a generated name keeps both documents", { todo: "adapters.ts documentNames: 'a (d1)' collides and one text is lost" }, () => {
  const src = mcpSources({ documents: [{ id: "d1", name: "a", text: "one" }, { id: "d2", name: "a", text: "two" }, { id: "d3", name: "a (d1)", text: "three" }] });
  assert.equal(Object.keys(src).length, 3);
});

test("a hostile iteration value does not throw a TypeError", { todo: "adapters.ts toEntry: Number() of an object with no primitive throws" }, () => {
  assert.doesNotThrow(() => loadBoard(JSON.parse('{"entries":[{"iteration":{"toString":1,"valueOf":1}}]}')));
});
