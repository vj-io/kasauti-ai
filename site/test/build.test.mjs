// The built pages, read as files. Run `npm run build && node site/build.mjs` first.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LIMITS } from "@kasauti/core";
import { DIST, load, REPO, RESULTS, trackC } from "../build.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const html = (name) => readFileSync(join(DIST, name), "utf8");
const PAGES = ["index.html", "try.html", "results.html"];
const ENTITIES = { "&quot;": '"', "&#39;": "'", "&lt;": "<", "&gt;": ">", "&amp;": "&" };
const textOf = (markup) => markup.replace(/<(script|style)\b.*?<\/\1>/gs, " ").replace(/<[^>]*>/g, " ").replace(/&(?:quot|#39|lt|gt|amp);/g, (e) => ENTITIES[e]);
const figures = (text) => [...text.matchAll(/\d[\d.,]*/g)].map((m) => m[0].replace(/[.,]+$/, ""));

test("every figure on a page is computed from data, or is named in the page's typed list", () => {
  const known = new Set(Object.values(load().values).flatMap((v) => figures(textOf(String(v)))));
  const typed = (name) => [...readFileSync(join(root, "site/src", name), "utf8").matchAll(/<!-- typed: (.*?) -->/g)].flatMap((m) => m[1].split(" "));
  const loose = (name, markup) => { const allowed = new Set(typed(name)); return figures(textOf(markup)).filter((f) => !known.has(f) && !allowed.has(f)); };
  for (const name of PAGES) {
    assert.ok(figures(textOf(html(name))).length >= 3, `${name} holds figures to check`);
    assert.deepEqual(loose(name, html(name)), [], name);
    assert.deepEqual(loose(name, html(name).replace("</main>", "<p>It catches 97.3% of 8,888 errors.</p></main>")), ["97.3", "8,888"], "the control: typed figures are found");
  }
});

test("the board table agrees with the Python reference's own verdicts", () => {
  const table = /Verdicts on observations.*?<tbody>(.*?)<\/tbody>/s.exec(html("results.html"))[1];
  const rows = [...table.matchAll(/<tr>.*?<\/tr>/gs)].map((r) => [...r[0].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((c) => c[1].replaceAll(",", "")));
  const golden = readdirSync(join(root, "golden")).filter((f) => f.startsWith("assay_")).map((f) => JSON.parse(readFileSync(join(root, "golden", f), "utf8")).summary);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((r) => [r[0], r[1], r[4], r[5]].map(Number)).sort((a, b) => a[3] - b[3]),
    golden.map((s) => [s.observations_ungrounded, s.observations, s.tainted_derived_entries, s.entries]).sort((a, b) => a[3] - b[3]));
});

test("every relative link and asset resolves, and the linked results are the repository's own files", () => {
  const ids = new Map(PAGES.map((p) => [p, new Set([...html(p).matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))]));
  const entries = JSON.parse(readFileSync(join(root, "golden/board_credit-agreement.json"), "utf8")).entries.length;
  const samples = [...html("try.html").matchAll(/data-sample="([^"]+)"/g)].map((m) => m[1]).concat("memory", "answer");
  let checked = 0;
  for (const page of PAGES) for (const [, target] of html(page).matchAll(/ (?:href|src)="([^"]+)"/g)) {
    if (/^https:/.test(target)) { assert.ok([REPO, "https://github.com/dl1683/irys-stateful-swarms", "https://github.com/harveyai/harvey-labs"].includes(target), target); continue; }
    assert.ok(!target.startsWith("/"), `${target} would not work from a sub-path`);
    const [file, hash] = target.split("#"), to = file || page;
    assert.ok(existsSync(join(DIST, to)), `${page} links to ${target}`);
    if (hash && to === "report.html") assert.ok(Number(/^(?:entry|trace)-(\d+)$/.exec(hash)?.[1] ?? /^entries\?/.test(hash) - 1) < entries, target);
    else if (hash) assert.ok(ids.get(to).has(hash) || (to === "try.html" && samples.includes(hash)), `${page} links to ${target}`);
    checked++;
  }
  assert.ok(checked > 40, `${checked} links checked`);
  for (const f of RESULTS) assert.equal(html(`data/${f}`), readFileSync(join(root, "bench/results", f), "utf8"), f);
});

test("wording: the limits are core's own, and the words that would overstate are absent", () => {
  for (const name of ["index.html", "results.html"]) for (const l of LIMITS) assert.ok(textOf(html(name)).includes(l), `${name}: ${l.slice(0, 40)}`);
  for (const name of PAGES) assert.doesNotMatch(textOf(html(name)), /hallucinat|\bbroken\b|revolutionary|state.of.the.art|\bbest\b|seamless|powerful/i, name);
  assert.equal(textOf(html("results.html")).match(/not run yet/g).length, RESULTS.includes("track_c.jsonl") ? 1 : 2);
});

test("every page brings a policy that allows no other host and no inline code", () => {
  for (const name of PAGES) {
    const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html(name))[1];
    assert.match(policy, /^default-src 'none'; /);
    assert.doesNotMatch(policy, /unsafe|https?:|\*/);
    assert.equal(/connect-src ([^;]+)/.exec(policy)?.[1], name === "try.html" ? "'self'" : undefined);
    assert.ok(html(name).indexOf("Content-Security-Policy") < html(name).indexOf("<link"), "the policy comes before anything loads");
    assert.doesNotMatch(html(name), / style="| on[a-z]+="/);
  }
});

/** A copy of the repository that a test may change. */
function copyOf(t) {
  const copy = mkdtempSync(join(tmpdir(), "kasauti-site-"));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  for (const dir of ["bench/results", "bench/track_c_followup/questions.json", "bench/track_c_followup/protocol.md", "golden", "scripts", "design", "docs", "examples", "third_party", "site", "packages/core", "packages/extract", "packages/report"]) {
    cpSync(join(root, dir), join(copy, dir), { recursive: true, filter: (p) => !/node_modules|site\/dist/.test(p.slice(root.length)) });
  }
  cpSync(join(root, "package.json"), join(copy, "package.json"));
  symlinkSync(join(root, "node_modules"), join(copy, "node_modules"));
  return { copy, run: () => spawnSync(process.execPath, ["site/build.mjs"], { cwd: copy, encoding: "utf8" }) };
}

test("a missing results file stops the build and is named", (t) => {
  const { copy, run } = copyOf(t), whole = run();
  assert.equal(whole.status, 0, `the control: the copy builds when nothing is missing. ${whole.stderr}`);
  for (const file of ["lineage.json", "track_b.jsonl", "track_a_precision.csv"]) {
    rmSync(join(copy, "bench/results", file));
    const r = run();
    assert.notEqual(r.status, 0, file);
    assert.match(r.stderr, new RegExp(file.replace(".", "\\.")));
    cpSync(join(root, "bench/results", file), join(copy, "bench/results", file));
  }
});

const { questions } = JSON.parse(readFileSync(join(root, "bench/track_c_followup/questions.json"), "utf8"));
/** Invented rows. `bad` and `right` say how many of a cell's three answers hold an invented item, or are correct. */
const rowsWith = (bad, right) => ["raw_board", "safe_context", "full_read"].flatMap((arm) => questions.flatMap((q, i) => [0, 1, 2].map((run) => {
  const target = q.group === "target", wrong = target && run < bad(arm, i);
  return { question: q.id, group: q.group, kind: q.kind, arm, run, model: "a-test-model", invented: wrong && run % 2 ? ["#123456"] : [], board_items: wrong && !(run % 2) ? ["x"] : [], abstained: target && run === 2, label: target ? "x" : run < right(arm, i - 10) ? "correct" : "incorrect" };
})));
const CASES = {
  supported: rowsWith((arm, i) => (arm === "raw_board" ? (i < 6 ? 2 : 1) : arm === "safe_context" && i < 2 ? 3 : 0), (arm, i) => (arm === "safe_context" && i === 0 ? 1 : 2)),
  "not supported": rowsWith((arm, i) => (arm === "raw_board" && i < 5 ? 3 : 0), () => 3),
  none: rowsWith((arm) => (arm === "raw_board" ? 3 : 0), () => 3).slice(1),
};

test("the model test is judged as bench/track_c_followup/score.py judges it", () => {
  const more = { "safe context fails three": rowsWith((arm, i) => (arm === "raw_board" || (arm === "safe_context" && i < 3) ? 2 : 0), () => 3), "safe context loses two controls": rowsWith((arm) => (arm === "raw_board" ? 2 : 0), (arm, i) => (arm === "safe_context" && i < 2 ? 1 : 3)) };
  const seen = new Set();
  for (const [name, rows] of Object.entries({ ...CASES, ...more })) {
    const py = spawnSync("python3", ["-c", "import json,sys,score,check; print(score.summarise(json.load(sys.stdin), check.load()[0]))"], { cwd: join(root, "bench/track_c_followup"), input: JSON.stringify(rows), encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    assert.equal(py.status, 0, py.stderr);
    const { arms, verdict } = trackC(rows, questions);
    assert.equal(py.stdout.trim().split("\n").at(-1), verdict === "none" ? `verdict: none (${rows.length} of 180 answers)` : `verdict: hypothesis ${verdict}`, name);
    const theirs = [...py.stdout.matchAll(/targets \((\d+) answers\).*?abstained (\d+);.*?poisoned questions (\d+)\/10\n.*?questions right (\d+)\/10/gs)].map((m) => m.slice(1).map(Number));
    assert.deepEqual(Object.values(arms).map((a) => [a.targets, a.abstained, a.poisoned, a.right]), theirs, name);
    seen.add(verdict);
  }
  assert.equal(seen.size, 3, "all three verdicts were reached");
});

test("the results page shows the model test when its file is there, with its limits and verdict", (t) => {
  const { copy, run } = copyOf(t), page = () => textOf(readFileSync(join(copy, "site/dist/results.html"), "utf8")).replace(/\s+/g, " ");
  const file = join(copy, "bench/results/track_c.jsonl");
  rmSync(file, { force: true });
  assert.equal(run().status, 0);
  assert.match(page(), /Whether a model then gives fewer invented answers: not run yet\./);
  for (const [verdict, rows] of Object.entries(CASES)) {
    writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
    const r = run();
    assert.equal(r.status, 0, r.stderr);
    assert.ok(page().includes(verdict === "none" ? "No verdict yet: 179 of 180 answers are in." : `The result: ${verdict}.`), verdict);
    assert.doesNotMatch(page(), /Whether a model then gives fewer invented answers/);
    assert.match(page(), /One board, one model, three runs per cell\. Ten targets and ten controls\./);
    assert.match(page(), /this is not a sample of ordinary questions/);
    assert.equal(readFileSync(join(copy, "site/dist/data/track_c.jsonl"), "utf8"), readFileSync(file, "utf8"));
  }
});
