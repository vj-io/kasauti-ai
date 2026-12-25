// The report as text: size, freshness of the inlined assets, what is embedded, and what is left out.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { flaggedEntry } from "@kasauti/core";
import { generate, TARGET } from "../build.mjs";
import { pack, unpack } from "../dist/data.js";
import { renderReport } from "../dist/index.js";
import { annotate } from "../dist/marks.js";
import { chains } from "../dist/trace.js";
import { ATTACK, flagship, flagshipHtml, hostile, input } from "./fixtures.mjs";

const context = (i, sourceText = true) => ({ title: i.title, sourceText, board: i.board, result: i.result, sources: i.sources });
const embedded = (html) => JSON.parse(/<script type="application\/json" id="data">(.*?)<\/script>/s.exec(html)[1]);

test("the generated assets match their sources", async () => {
  assert.equal(await generate(), readFileSync(TARGET, "utf8"), "src/assets.generated.ts is out of date. Run `node packages/report/build.mjs`, rebuild, and commit it.");
});

test("the flagship report is under 2 MB", (t) => {
  const size = Buffer.byteLength(flagshipHtml), data = /id="data">(.*?)<\/script>/s.exec(flagshipHtml)[1].length;
  t.diagnostic(`${size} bytes: data ${data}, style and fonts ${/<style>(.*?)<\/style>/s.exec(flagshipHtml)[1].length}`);
  assert.equal(flagship.result.entries.length, 2400);
  assert.ok(size < 2_000_000, `${size} bytes`);
});

test("rendering is deterministic", () => assert.equal(renderReport(flagship), flagshipHtml));

test("the client gets back what core produced", () => {
  const extra = { ...flagship, result: { ...flagship.result, entries: flagship.result.entries.map((r) => (r.index === 7 ? { ...r, later: ["a field core may add"] } : r)) } };
  const back = unpack(JSON.parse(JSON.stringify(pack(context(extra)))));
  assert.deepEqual(back.board, flagship.board);
  assert.deepEqual(back.result, { ...extra.result, entries: extra.result.entries.map((r) => ({ ...r, alternates: [] })) });
  let passages = 0;
  for (const r of flagship.result.entries) {
    const want = flaggedEntry(flagship.board, flagship.result, flagship.sources, r), got = flaggedEntry(back.board, back.result, back.sources, back.result.entries[r.index]);
    assert.deepEqual(got, want);
    passages += got.nearest.length;
  }
  assert.ok(passages > 2400, `${passages} passages compared`);
});

test("sourceText: false leaves no passage in the file", (t) => {
  for (const name of ["credit-agreement", "sanctions"]) {
    const i = input(name);
    // What the agents wrote stays in the report, so a passage they copied into a claim does not count against it.
    const written = i.board.entries.map((e) => `${e.content}\n${e.source?.section ?? ""}\n${e.source?.document ?? ""}`).join("\n") + i.board.task;
    const passages = [...new Set(Object.values(i.sources).flat())].filter((s) => s.length >= 25 && !written.includes(s));
    const evidence = i.board.entries.map((e) => e.source?.evidence ?? "").filter((s) => s.length >= 25 && !written.includes(s));
    const found = (sourceText) => {
      const html = renderReport({ ...i, sourceText }), text = JSON.stringify(embedded(html)) + html.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&");
      const count = (list) => list.filter((s) => text.includes(s) || text.includes(JSON.stringify(s).slice(1, -1))).length;
      return [count(passages), count(evidence)];
    };
    const [with_, quotes] = found(true);
    t.diagnostic(`${name}: ${passages.length} passages and ${evidence.length} quotes searched; with source text ${with_} and ${quotes} are found`);
    assert.ok(with_ > 100 && quotes > 10, "the search must find passages when they are there");
    assert.deepEqual(found(false), [0, 0]);
  }
});

test("hostile text cannot leave its element", () => {
  const html = renderReport(hostile());
  assert.equal(html.match(/<script/g).length, 2, "only the data and the client");
  assert.equal(html.match(/<\/script/g).length, 2);
  assert.ok(!/<img/i.test(html) && !html.includes("<!--"));
  assert.ok(!/[\u2028\u2029\u202E\u0000]/.test(html), "line separators and bidi overrides are escaped or shown by code point");
  assert.ok(html.includes("[U+202E]"));
  assert.equal(embedded(html).task, ATTACK, "the text itself is kept");
});

test("both chains run from the unsupported fact to the last conclusion", () => {
  const line = (step) => [step.index, ...step.children.flatMap(line)];
  const id = (i) => flagship.board.entries[i].id;
  const trees = chains(context(flagship)).map(line);
  assert.deepEqual(trees, [[108, 2351, 2363, 2398], [112, 2353, 2365, 2398]]);
  assert.deepEqual(trees.map((t) => t.slice(0, 3).map(id)), [["e256", "e863", "e804"], ["e260", "e865", "e806"]]);
});

test("a long or circular chain is cut to a readable depth and loses no step", () => {
  const n = 3000, entry = (i) => ({ id: `s${i}`, type: i ? "analysis" : "observation", content: "", source: null, worker: "", iteration: 0, confidence: null, status: "active", supports: [`s${i - 1}`, `s${i + 1}`] });
  const board = { task: "", entries: Array.from({ length: n }, (_, i) => entry(i)) };
  const result = { entries: board.entries.map((_, index) => ({ index, verdict: index ? "tainted" : "ungrounded", tainted_by: index ? [0] : [], poison: [], flags: [] })) };
  let deepest = 0;
  const walk = (s, depth) => { deepest = Math.max(deepest, depth); return 1 + s.children.reduce((sum, c) => sum + walk(c, depth + 1), 0); };
  const [tree] = chains({ board, result });
  assert.equal(walk(tree, 0), n);
  assert.ok(deepest <= 8, `depth ${deepest}`);
});

test("marks follow core's idea of a value", () => {
  const show = (text, facts) => annotate(text, facts).map((s) => (s.mark ? `[${s.mark}:${s.text}]` : s.text)).join("");
  assert.equal(show("a fee of $50k, or $50,000, not $500", { missing: new Set(["#50000"]) }), "a fee of [missing:$50k], or [missing:$50,000], not $500");
  assert.equal(show("$50 million", { found: new Set(["#50"]) }), "$50 million", "50 alone does not match 50 million");
  assert.equal(show("175 bps", { found: new Set(["%1.75", "#1.75"]) }), "[found:175 bps]");
  assert.equal(show("under Section 6.15.", { missingRefs: ["Section 6.15"], found: new Set(["section"]) }), "under [missing:Section 6.15].");
  assert.equal(show("the annual agency fee", { found: new Set(["annual", "agency"]) }), "the [found:annual agency] fee");
  // Every disputed value of the flagship board is visible in its claim.
  let checked = 0;
  for (const r of flagship.result.entries) if (r.poison.length) {
    checked++;
    assert.ok(annotate(flagship.board.entries[r.index].content, { missing: new Set(r.poison) }).some((s) => s.mark === "missing"), `#${r.index}`);
  }
  assert.ok(checked > 20, `${checked} entries checked`);
});
