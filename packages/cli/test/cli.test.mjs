// The built binary, run as a user runs it. `npm run build` first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const bin = join(root, "packages/cli/dist/index.js");
const work = mkdtempSync(join(tmpdir(), "kasauti-cli-"));
process.on("exit", () => rmSync(work, { recursive: true, force: true }));

const run = (args, options = {}) => {
  const r = spawnSync(process.execPath, [bin, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });
  assert.doesNotMatch(r.stderr, /\n\s+at /, `stack trace for ${args.join(" ")}`);
  return r;
};
const expect = (code, args, options) => {
  const r = run(args, options);
  assert.equal(r.status, code, `${args.join(" ")}\n${r.stdout}\n${r.stderr}`);
  return r;
};
const file = (path, content) => {
  const full = join(work, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, typeof content === "string" ? content : JSON.stringify(content));
  return full;
};
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const group = (x) => x.toLocaleString("en-US");
/** renderReport comes from another package. Until it does, the report tests cannot run. */
const noReport = (r) => /Not implemented/.test(r.stderr);

// A small board with one fact of each kind.
const note = "Alpha Holdings will pay a closing fee of 25,000 dollars to the lender under Section 4 of the agreement.";
const invented = "Alpha Holdings will pay an annual agency fee of 73,500 dollars to the lender.";
const obs = (id, content, document = "agreement.txt") => ({ id, type: "observation", content, source: { document } });
const entries = [
  obs("e1", note),
  obs("e2", invented),
  { id: "e3", type: "analysis", content: "The annual agency fee of 73,500 dollars raises the lender cost.", supports: ["e2"] },
];
const board = file("small/board.json", { task_instruction: "Review", entries });
const src = dirname(file("small/sources/agreement.txt", `Section 4. ${note}\r\nThe agreement is governed by the law of New York.\r\n`));
const clean = file("small/clean.json", { task_instruction: "Review", entries: [entries[0]] });
const mcp = file("mcp/state.json", {
  id: "a1b2", created_at: "x", task: "t",
  documents: [{ id: "doc_1", name: "agreement.txt", text: `Title\n\n${note}\n` }],
  entries: [obs("e1", note, "doc_1"), obs("e2", invented, "doc_1")],
});

test("assay on the five public boards matches the golden summaries and prints the sample layout", () => {
  let boards = 0;
  for (const f of readdirSync(join(root, "golden"))) {
    if (!f.startsWith("board_")) continue;
    const name = f.slice(6, -5), dir = `golden/${name}`;
    // Text files segment back to the same segments; the extension changes, the stem does not.
    for (const [doc, segs] of Object.entries(read(join(root, "golden", `sources_${name}.json`)))) file(`${dir}/${doc.replace(/\.\w+$/, ".txt")}`, segs.join("\n"));
    const path = join(root, "golden", f), s = read(join(root, "golden", `assay_${name}.json`)).summary;
    // Through a pipe, so a large result must arrive whole.
    assert.deepEqual(JSON.parse(expect(0, ["assay", path, "--sources", join(work, dir), "--json"]).stdout).summary, s);
    const text = expect(0, ["assay", path, "--sources", join(work, dir)]).stdout;
    const v = (k) => group(s.observation_verdicts[k] ?? 0).padStart(5);
    for (const line of [
      `board      ${f}  (${group(s.entries)} entries, ${group(s.observations)} observations)`,
      `  grounded          ${v("grounded")}   ${s.observations_grounded_pct.toFixed(1)}%`,
      `  weak              ${v("weak")}`,
      `  unanchored        ${v("unanchored")}`,
      `  misattributed?    ${v("misattributed?")}`,
      `  UNSUPPORTED       ${v("ungrounded")}   ← a cited document, number or section reference found in no source`,
      `  TAINTED           ${group(s.tainted_derived_entries).padStart(5)}   ← restate an unsupported value`,
      `  evidence quotes  ${group(s.observations_with_evidence_quote).padStart(5)} / ${group(s.observations)} observations`,
      `  shared IDs       ${group(s.entries_sharing_an_id).padStart(5)} / ${group(s.entries)} entries`,
      `  ambiguous links  ${group(s.supports_edges_ambiguous_target).padStart(5)} / ${group(s.supports_edges)}`,
    ]) assert.ok(text.split("\n").includes(line), `missing line "${line}" in\n${text}`);
    assert.doesNotMatch(text, /\x1b/, "no colour when piped");
    boards++;
  }
  assert.equal(boards, 5);
});

test("the credit-agreement output is the block in the contract, byte for byte", () => {
  const block = (text) => text.slice(text.indexOf("\nobservations\n"), text.indexOf("\n", text.indexOf("  bare headings")));
  const contract = readFileSync(join(root, "docs/architecture/mcp-and-cli-contracts.md"), "utf8").replaceAll("\r\n", "\n");
  const got = expect(0, ["assay", join(root, "golden/board_credit-agreement.json"), "--sources", join(work, "golden/credit-agreement")]).stdout;
  assert.ok(block(contract).length > 300);
  assert.equal(block(got), block(contract));
});

test("help, version and usage errors", () => {
  assert.match(expect(0, ["--help"]).stdout, /cite-check/);
  assert.match(expect(0, ["--version"]).stdout, /^\d+\.\d+\.\d+\n$/);
  for (const args of [[], ["nope"], ["toString"], ["assay"], ["assay", board, "--bogus"], ["assay", board, "--root", src],
    ["assay", board], ["assay", board, "--sources", join(work, "absent")], ["assay", board, "--sources", board],
    ["assay", board, "--sources", src, "--format", "xml"], ["assay", join(work, "absent.json"), "--sources", src],
    ["assay", work, "--sources", src]]) expect(2, args);
});

test("unreadable JSON, a board without entries, and a folder without sources", () => {
  const bad = expect(2, ["assay", file("bad.json", '{"secret\u001b]0;x\u0007'), "--sources", src]);
  assert.match(bad.stderr, /not valid JSON/);
  assert.doesNotMatch(bad.stderr, /secret|\x1b/);
  expect(2, ["assay", file("noentries.json", {}), "--sources", src]);
  mkdirSync(join(work, "nothing"));
  assert.match(expect(2, ["assay", board, "--sources", join(work, "nothing")]).stderr, /No source file could be read/);
});

test("control characters from a board or a file name never reach the terminal", () => {
  const evil = "\u001b[2J\u009b31m\u202e\r\n::error::x##[stop-commands]y";
  const path = file("evil/board\u001b[31m.json", { entries: [obs(evil, invented + evil), obs("e2", note, `ghost${evil}.txt`)] });
  const codes = [0, 0, 1, 0, 1, 2];
  const results = [
    run(["assay", path, "--sources", src]), run(["assay", path, "--sources", src, "--json"]),
    run(["gate", path, "--sources", src]), run(["lineage", dirname(file(`evil/s/blackboard_iter_0_seed.json`, readFileSync(path, "utf8"))), "--sources", src]),
    run(["check", file("evil/answer.md", `The fee is 99,999 dollars ${evil}`), "--sources", src]),
    run(["assay", `x${evil}`, "--sources", src]),
  ];
  assert.deepEqual(results.map((r) => r.status), codes);
  assert.match(results[4].stdout, /\[2J/, "the text is printed, only the control characters are gone");
  for (const r of results) assert.doesNotMatch(r.stdout + r.stderr, /[\u001b\u009b\u202e\r]|^::|##\[/m);
  assert.equal(JSON.parse(results[1].stdout).entries[0].id, evil, "JSON keeps the value, escaped");
});

test("gate: pass, fail, thresholds, policy file", () => {
  assert.match(expect(0, ["gate", clean, "--sources", src]).stdout, /result: pass \(1 observation checked\)/);
  const failed = expect(1, ["gate", board, "--sources", src]).stdout;
  assert.equal(failed.match(/^FAIL/gm).length, 2);
  assert.match(failed, /unsupported observations/);
  expect(0, ["gate", board, "--sources", src, "--max-ungrounded", "1", "--max-tainted", "1"]);
  const policy = file("policy.json", { maxUngrounded: 1, maxTainted: 1 });
  expect(0, ["gate", board, "--sources", src, "--policy", policy]);
  expect(1, ["gate", board, "--sources", src, "--policy", policy, "--max-tainted", "0"]);
  expect(1, ["gate", board, "--sources", src, "--policy", policy, "--min-grounded-pct", "99"]);
  expect(1, ["gate", file("shared.json", { entries: [entries[0], entries[0]] }), "--sources", src, "--fail-on-id-collision"]);
  assert.equal(JSON.parse(expect(1, ["gate", board, "--sources", src, "--json"]).stdout).pass, false);
  for (const bad of [["--max-ungrounded", "abc"], ["--max-ungrounded", ""], ["--max-tainted", "-1"], ["--min-grounded-pct", "101"],
    ["--policy", file("badpolicy.json", { maxUngroundd: 1 })]]) expect(2, ["gate", board, "--sources", src, ...bad]);
});

test("gate never passes when nothing was checked, and passes notes through", () => {
  for (const [name, list] of [["empty", []], ["uncited", [{ id: "e1", type: "observation", content: note }]]]) {
    const r = expect(1, ["gate", file(`${name}.json`, { entries: list }), "--sources", src]);
    assert.match(r.stdout, /nothing was checked/);
    assert.doesNotMatch(r.stdout, /result: pass/);
  }
  assert.match(expect(0, ["gate", file("part.json", { entries: [entries[0], { id: "e9", type: "observation", content: note }] }), "--sources", src]).stdout, /note  1 observation names no document/);
});

test("an MCP state uses its own document text, with any line ending", () => {
  assert.equal(JSON.parse(expect(0, ["assay", mcp, "--json"]).stdout).summary.observations_ungrounded, 1);
  const crlf = file("mcp/crlf.json", readFileSync(mcp, "utf8").replaceAll("\\n", "\\r\\n"));
  assert.equal(JSON.parse(expect(0, ["assay", crlf, "--json"]).stdout).summary.observations_ungrounded, 1);
});

test("--out refuses the board, a source, their links, and the sources folder", () => {
  const before = [readFileSync(board), readFileSync(join(src, "agreement.txt"))];
  const hard = join(work, "hard.json"), soft = join(work, "soft.json"), alias = join(work, "alias");
  linkSync(board, hard);
  symlinkSync(join(src, "agreement.txt"), soft);
  symlinkSync(src, alias);
  for (const target of [board, hard, soft, join(src, "new.json"), join(src, "deep/er/new.json"), join(alias, "new.json"), join(work, "small")]) {
    expect(2, ["assay", board, "--sources", src, "--out", target]);
  }
  expect(2, ["assay", board, "--sources", alias, "--out", join(src, "new.json")]);
  assert.deepEqual([readFileSync(board), readFileSync(join(src, "agreement.txt"))], before);
  assert.deepEqual(readdirSync(src), ["agreement.txt"]);
  const made = join(work, "made/deeper/out.json");
  expect(0, ["assay", board, "--sources", src, "--out", made]);
  assert.equal(read(made).summary.entries, 3);
  assert.deepEqual(readdirSync(dirname(made)), ["out.json"], "no temporary file left");
});

test("verify recomputes and reports differences", () => {
  const saved = join(work, "cert.json");
  expect(0, ["assay", board, "--sources", src, "--out", saved]);
  assert.match(expect(0, ["verify", saved, board, "--sources", src]).stdout, /^match: 3 verdicts and 1 source/);
  const forged = read(saved);
  forged.entries[1].verdict = "grounded";
  assert.match(expect(1, ["verify", file("forged.json", forged), board, "--sources", src]).stdout, /Entry #1 \(e2\): saved verdict supported, recomputed unsupported/);
  const edited = dirname(file("edited/agreement.txt", readFileSync(join(src, "agreement.txt"), "utf8") + "The agency fee is 73,500 dollars.\n"));
  assert.match(expect(1, ["verify", saved, board, "--sources", edited]).stdout, /Source agreement.txt differs/);
  expect(1, ["verify", saved, clean, "--sources", src]);
  expect(1, ["verify", file("nulls.json", { sources: [null], entries: [null], summary: {} }), board, "--sources", src]);
  expect(2, ["verify", file("notcert.json", []), board, "--sources", src]);
});

test("report and --report write a certificate and a page, and never overwrite inputs", (t) => {
  const saved = join(work, "report-in.json"), dir = join(work, "out");
  expect(0, ["assay", board, "--sources", src, "--out", saved]);
  const forged = read(saved);
  forged.entries[1].verdict = "grounded";
  expect(1, ["report", file("forged2.json", forged), board, "--sources", src, "--out", join(work, "never")]);
  assert.ok(!existsSync(join(work, "never")));
  expect(2, ["report", saved, board, "--sources", src]);
  const r = run(["report", saved, board, "--sources", src, "--out", dir]);
  if (noReport(r)) return t.skip("renderReport is not implemented in this tree");
  assert.equal(r.status, 0, r.stderr);
  assert.match(readFileSync(join(dir, "certificate.md"), "utf8"), /# Kasauti certificate/);
  assert.match(readFileSync(join(dir, "report.html"), "utf8"), /<html/i);
  assert.match(expect(0, ["assay", board, "--sources", src, "--report", join(work, "out2")]).stdout, /report: .*report\.html/);
  expect(2, ["assay", board, "--sources", src, "--report", src]);
});

test("a file name that the disk spells in another Unicode form is found again", () => {
  const long = "Mu\u0308ller.txt", short = "M\u00fcller.txt"; // Linux keeps these apart. macOS finds the file by either.
  const dir = dirname(file(`accents/sources/${long}`, `${note}\n`)), about = file("accents/board.json", { task_instruction: "Review", entries: [obs("e1", note, short)] });
  assert.match(expect(0, ["assay", about, "--sources", dir]).stdout, /100/);
  assert.deepEqual(JSON.parse(expect(0, ["anchors", about, "--sources", dir, "--export", "witness"]).stdout).map((w) => w.lines), [[1, 1]]);
  const hard = join(work, "accents/other-name.txt");
  linkSync(join(dir, long), hard);
  assert.match(expect(2, ["assay", about, "--sources", dir, "--out", hard]).stderr, /is the board or a source file/);
});

test("check: exit codes, plain words, stdin, byte order mark", () => {
  const bad = expect(1, ["check", file("bad.md", `\ufeff- ${invented}\r\n- ${note}\r\n`), "--sources", src]).stdout;
  assert.match(bad, /✕ Unsupported {2}Alpha Holdings/);
  assert.match(bad, /1 unsupported, 1 supported/);
  expect(0, ["check", "-", "--sources", src], { input: note });
  assert.equal(JSON.parse(expect(1, ["check", "-", "--sources", src, "--json"], { input: invented }).stdout).counts.ungrounded, 1);
  expect(2, ["check", "-", "--sources", src], { input: " \n" });
  expect(2, ["check", "-"], { input: note });
});

test("check: what could not be confirmed is said, and --strict fails on it", () => {
  const open = "The parties also agreed on several further unspecified commitments.";
  const loose = expect(0, ["check", "-", "--sources", src], { input: `${note}\n${open}` }).stdout;
  assert.match(loose, /1 sentence could not be confirmed from the documents\. Check it yourself\. Use --strict/);
  expect(1, ["check", "-", "--sources", src, "--strict"], { input: `${note}\n${open}` });
  assert.doesNotMatch(expect(0, ["check", "-", "--sources", src, "--strict"], { input: note }).stdout, /could not be confirmed/);
});

test("an answer that is not text is refused, not read as noise", () => {
  const pdf = file("answer.pdf", "%PDF-1.4\nBT (The fee is 5) Tj ET"), image = file("answer.png", "\x89PNG\0\0 5,000");
  for (const path of [pdf, image]) {
    assert.match(expect(2, ["check", path, "--sources", src]).stderr, /is not a text file\. Save the answer as \.md or \.txt/);
    expect(2, ["cite-check", path, "--root", src]);
  }
});

test("each command is a file that exists before the build, so npm links it on the first install", () => {
  for (const name of ["cli", "mcp"]) {
    for (const path of Object.values(read(join(root, "packages", name, "package.json")).bin)) {
      assert.ok(existsSync(join(root, "packages", name, path)) && !path.includes("dist"), path);
    }
  }
});

test("lineage says which snapshot each flagged entry first appears in", () => {
  const dir = join(work, "swarm");
  const snap = (name, list) => file(`swarm/${name}`, { task_instruction: "t", entries: list });
  // Named so that text order differs from run order.
  snap("blackboard_iter_10_post.json", entries);
  snap("blackboard_iter_2_post.json", entries.slice(0, 2));
  snap("blackboard_iter_2_pre.json", entries.slice(0, 1));
  snap("blackboard_iter_0_seed.json", []);
  file("swarm/notes.json", "x");
  const out = join(work, "lineage.json");
  const result = JSON.parse(expect(0, ["lineage", dir, "--sources", src, "--json", "--out", out]).stdout);
  assert.deepEqual(result, read(out));
  assert.deepEqual(result.snapshots.map((s) => [s.name.slice(16, -5), s.iteration, s.entries, s.unsupported, s.tainted]),
    [["0_seed", 0, 0, 0, 0], ["2_pre", 2, 1, 0, 0], ["2_post", 2, 2, 1, 0], ["10_post", 10, 3, 1, 1]]);
  assert.deepEqual(result.born.map((b) => [b.id, b.index, b.verdict, b.first]),
    [["e2", 1, "ungrounded", "blackboard_iter_2_post.json"], ["e3", 2, "tainted", "blackboard_iter_10_post.json"]]);
  assert.deepEqual(Object.keys(result.born[0]), ["uid", "id", "index", "verdict", "first"]);
  assert.match(expect(0, ["lineage", dir, "--sources", src]).stdout, /TAINTED +#2 e3 {2}blackboard_iter_10_post\.json/);
  expect(2, ["lineage", dir, "--sources", src, "--out", join(dir, "blackboard_iter_2_pre.json")]);
  // Two stages without a fixed order: the smaller one is earlier, whatever its name.
  snap("blackboard_iter_10_zz_gap.json", entries.slice(0, 2));
  snap("blackboard_iter_10_aa_late.json", entries);
  assert.deepEqual(JSON.parse(expect(0, ["lineage", dir, "--sources", src, "--json"]).stdout).snapshots.slice(3).map((s) => s.entries), [3, 2, 3]);
  const odd = snap("blackboard_iter_x.json", entries);
  assert.match(expect(2, ["lineage", dir, "--sources", src]).stderr, /Cannot place blackboard_iter_x\.json/);
  rmSync(odd);
  snap("blackboard_iter_1_pre.json", [obs("gone", "A different fact about 5,000 units.")]);
  assert.match(expect(2, ["lineage", dir, "--sources", src]).stderr, /only add entries/);
  expect(2, ["lineage", src, "--sources", src]);
  expect(2, ["lineage", board, "--sources", src]);
});

test("anchors: quotes and witness only for supported entries; sidecar beside an MCP board", () => {
  const flagship = [join(root, "golden/board_credit-agreement.json"), "--sources", join(work, "golden/credit-agreement")];
  const unread = new Set(JSON.parse(expect(0, ["assay", ...flagship, "--json"]).stdout).entries.filter((e) => e.heading_only).map((e) => e.uid));
  assert.ok(unread.size > 1000);
  assert.deepEqual(JSON.parse(expect(0, ["anchors", ...flagship, "--export", "quotes"]).stdout).filter((q) => unread.has(q.uid)), [], "no quote for an entry read from a bare heading");
  const quotes = JSON.parse(expect(0, ["anchors", board, "--sources", src, "--export", "quotes"]).stdout);
  assert.deepEqual(quotes.map((q) => [q.id, q.document]), [["e1", "agreement.txt"]]);
  assert.ok(quotes[0].evidence.includes("25,000"));
  // Blank lines count: the passage is on line 3 of the stored text and line 1 of the file.
  assert.deepEqual(JSON.parse(expect(0, ["anchors", mcp, "--export", "witness"]).stdout)[0].lines, [3, 3]);
  assert.deepEqual(JSON.parse(expect(0, ["anchors", board, "--sources", src, "--export", "witness"]).stdout)[0].lines, [1, 1]);
  const before = readFileSync(mcp);
  expect(0, ["anchors", mcp, "--export", "sidecar"]);
  assert.equal(read(join(dirname(mcp), "kasauti.json")).board_id, "a1b2");
  assert.deepEqual(readFileSync(mcp), before);
  expect(2, ["anchors", board, "--sources", src, "--export", "sidecar"]);
  expect(2, ["anchors", file("self/kasauti.json", readFileSync(mcp, "utf8")), "--export", "sidecar"]);
  expect(2, ["anchors", board, "--sources", src, "--export", "xml"]);
  expect(2, ["anchors", board, "--sources", src, "--export", "quotes", "--out", board]);
});

test("cite-check finds wrong citations and never reads outside the root", () => {
  const code = dirname(file("repo/src/a.js", "const one = 1;\nfunction pay() {}\n"));
  const repo = dirname(code);
  file("secret.js", "const password = 1;\n");
  symlinkSync(join(work, "secret.js"), join(repo, "link.js"));
  symlinkSync(work, join(repo, "up"));
  const cite = (text) => file("cite.md", text);
  assert.match(expect(0, ["cite-check", cite("`function pay` is at src/a.js:2"), "--root", repo]).stdout, /✓ exact/);
  for (const path of ["link.js", "../secret.js", "up/secret.js", "src/../../secret.js"]) {
    const r = expect(1, ["cite-check", cite(`\`password\` is at ${path}:1`), "--root", repo]);
    assert.match(r.stdout, /missing file/, path);
    assert.match(r.stderr, /leaves --root/, path);
  }
  expect(1, ["cite-check", cite("see src/a.js:40"), "--root", repo]);
  assert.match(expect(0, ["cite-check", cite("no citations here"), "--root", repo]).stdout, /nothing was checked/);
  expect(2, ["cite-check", cite("x"), "--root", join(work, "absent")]);
  expect(2, ["cite-check", cite("x")]);
});

test("the packed package installs with no dependencies and runs", { timeout: 120_000 }, () => {
  const dir = join(work, "pack"), app = join(dir, "app"), env = { ...process.env, npm_config_cache: join(dir, "cache") };
  mkdirSync(app, { recursive: true });
  const npm = (args, cwd) => execFileSync("npm", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const [{ filename }] = JSON.parse(npm(["pack", "--json", "--pack-destination", dir], join(root, "packages/cli")));
  writeFileSync(join(app, "package.json"), '{"private":true}');
  npm(["install", "--offline", "--no-fund", "--no-audit", join(dir, filename)], app);
  assert.deepEqual(readdirSync(join(app, "node_modules")).filter((n) => !n.startsWith(".")), ["kasauti"]);
  assert.equal(read(join(app, "node_modules/kasauti/package.json")).dependencies, undefined);
  assert.match(npm(["exec", "--offline", "--no", "--", "kasauti", "--help"], app), /Usage: kasauti/);
  const npx = execFileSync("npx", ["--offline", "--no", "kasauti", "assay", board, "--sources", src], { cwd: app, env, encoding: "utf8" });
  assert.match(npx, /UNSUPPORTED/);
});

test("action.yml runs the gate, writes the summary and does not run its inputs", () => {
  const yml = readFileSync(join(root, "action.yml"), "utf8");
  const script = yml.slice(yml.lastIndexOf("      run: |\n") + 13).replace(/^ {8}/gm, "");
  assert.doesNotMatch(yml.replace(/^ +KASAUTI_\w+: \$\{\{.*\}\}$/gm, ""), /\$\{\{/);
  const summary = join(work, "summary.md"), pwned = join(work, "pwned");
  const step = (vars) => {
    writeFileSync(summary, "");
    return spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
      cwd: work, encoding: "utf8",
      env: { ...process.env, GITHUB_ACTION_PATH: root, GITHUB_STEP_SUMMARY: summary, KASAUTI_BOARD: board, KASAUTI_SOURCES: src,
        KASAUTI_MAX_UNGROUNDED: "0", KASAUTI_MAX_TAINTED: "0", KASAUTI_REPORT: "", ...vars },
    });
  };
  assert.equal(step({}).status, 1);
  assert.match(readFileSync(summary, "utf8"), /^### Kasauti gate\n\n {4}Kasauti .*\n[\s\S]* {4}FAIL/);
  assert.equal(step({ KASAUTI_BOARD: clean }).status, 0);
  assert.equal(step({ KASAUTI_BOARD: `$(touch ${pwned})` }).status, 2);
  assert.equal(step({ KASAUTI_MAX_UNGROUNDED: `0; touch ${pwned}` }).status, 2);
  assert.ok(!existsSync(pwned));
});

test("a source file that cannot be read is named, and the gate gives no result", () => {
  const dir = "unread/sources", b = file("unread/board.json", { task_instruction: "Review", entries: [entries[0]] });
  file(`${dir}/agreement.txt`, note);
  expect(0, ["gate", b, "--sources", join(work, dir)]); // the control: the same board passes without the damaged file
  file(`${dir}/annex.docx`, "not a zip");
  const r = expect(2, ["gate", b, "--sources", join(work, dir)]);
  assert.match(r.stderr, /could not read annex\.docx: This is not a \.docx[^\n]*Facts found only in this file will look unsupported\.\n.*The gate gives no result, because 1 source file could not be read: annex\.docx\. Fix the file/s);
  assert.equal(r.stdout, "");
  assert.match(expect(0, ["assay", b, "--sources", join(work, dir)]).stderr, /could not read annex\.docx/);
});

test("the built files run without node_modules beside them, and read a PDF", () => {
  const away = join(work, "away");
  cpSync(join(root, "packages/cli/dist"), away, { recursive: true });
  writeFileSync(join(away, "package.json"), '{"type":"module"}');
  const pdfs = join(work, "pdfs");
  mkdirSync(pdfs);
  cpSync(join(root, "packages/extract/test/fixtures/chromium.pdf"), join(pdfs, "letter.pdf"));
  const r = spawnSync(process.execPath, [join(away, "index.js"), "check", "-", "--sources", pdfs, "--json"], { cwd: work, input: `The Commitment is $94,000,000 at SOFR + 4.25% per annum. A fee of 918273 rupees is payable.`, encoding: "utf8" });
  assert.equal(r.stderr, "");
  const got = JSON.parse(r.stdout);
  assert.deepEqual(got.sentences.map((s) => s.verdict), ["grounded", "ungrounded"]);
});

const lab = process.env.KASAUTI_LAB ?? join(root, "_work/lab");
test("the public credit agreement, from its Word, Excel and email files, gives the golden result", { skip: !existsSync(lab) && "no source documents; run bash scripts/repro.sh" }, () => {
  const r = expect(0, ["assay", join(root, "golden/board_credit-agreement.json"), "--sources", join(lab, "tasks/banking-finance/compare-credit-agreement-to-commitment-letter/documents"), "--json"]);
  const golden = read(join(root, "golden/assay_credit-agreement.json")), got = JSON.parse(r.stdout);
  assert.deepEqual(got.entries.map((e) => [e.verdict, e.flags, e.anchors]), golden.entries.map((e) => [e.verdict, e.flags, e.anchors]));
  assert.equal(got.entries.length, 2400);
});
