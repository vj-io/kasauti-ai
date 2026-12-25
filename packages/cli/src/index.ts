// kasauti CLI. See docs/architecture/mcp-and-cli-contracts.md.
import { readdir, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { parseArgs, type ParseArgsConfig } from "node:util";
import {
  assay, checkAnswer, checkCitations, gate, lines, loadBoard, parsePolicy, segments, sha256, toCertificate, toMarkdown, toSidecar,
  VERDICTS, VERSION,
  type AssayResult, type Board, type BoardFormat, type CitationStatus, type EntryResult, type GatePolicy, type Sources, type Verdict,
} from "@kasauti/core";
import { loadSources, type LoadedSources } from "@kasauti/extract/node";
import { renderReport } from "@kasauti/report";
import { checkTarget, clean, json, parseJson, readBytes, readJson, readStdin, UsageError, writeAtomic, type Protected } from "./io.js";

const HELP = `Kasauti ${VERSION}. Checks what an AI agent remembers against the documents it cites. Offline, no model calls.

Usage: kasauti <command> [options]

  assay <board> [--sources <dir>] [--out <file>] [--report <dir>]
  gate <board> [same as assay] [--max-ungrounded <n>] [--max-tainted <n>]
       [--max-unconfirmed <n>] [--min-grounded-pct <p>] [--fail-on-id-collision] [--policy <file>]
  report <assay.json> <board> [--sources <dir>] --out <dir>
  verify <assay.json> <board> [--sources <dir>]
  check <answer.md|-> --sources <dir> [--strict]
  lineage <snapshot folder> --sources <dir> [--out <file>]
  anchors <board> [--sources <dir>] --export <quotes|witness|sidecar> [--out <file>]
  cite-check <answer.md> --root <dir>

Common options: --json, --format <swarm|mcp|auto>, --no-source-text, --verbose, --help, --version.
--sources is needed for swarm snapshots. An MCP state.json can use the document text it stores.

Exit codes: 0 done or passed, 1 findings (gate, check, verify, report, cite-check), 2 usage or input error.`;

const OPTIONS = {
  sources: { type: "string" }, out: { type: "string" }, report: { type: "string" }, root: { type: "string" },
  export: { type: "string" }, format: { type: "string" }, policy: { type: "string" },
  "max-ungrounded": { type: "string" }, "max-tainted": { type: "string" }, "max-unconfirmed": { type: "string" }, "min-grounded-pct": { type: "string" },
  "fail-on-id-collision": { type: "boolean" }, "no-source-text": { type: "boolean" }, strict: { type: "boolean" }, verbose: { type: "boolean" },
  json: { type: "boolean" }, help: { type: "boolean", short: "h" }, version: { type: "boolean" },
} satisfies ParseArgsConfig["options"];

type Name = keyof typeof OPTIONS;
type Values = { [K in Name]?: (typeof OPTIONS)[K]["type"] extends "boolean" ? boolean : string };

const ASSAY: Name[] = ["sources", "out", "report", "format", "no-source-text", "verbose"];
const COMMANDS: Record<string, { args: string[]; options: Name[]; run: (args: string[], v: Values) => Promise<number> }> = {
  assay: { args: ["<board>"], options: ASSAY, run: runAssay },
  gate: { args: ["<board>"], options: [...ASSAY, "policy", "max-ungrounded", "max-tainted", "max-unconfirmed", "min-grounded-pct", "fail-on-id-collision"], run: runGate },
  report: { args: ["<assay.json>", "<board>"], options: ["sources", "out", "format", "no-source-text", "verbose"], run: runReport },
  verify: { args: ["<assay.json>", "<board>"], options: ["sources", "format", "verbose"], run: runVerify },
  check: { args: ["<answer.md|->"], options: ["sources", "no-source-text", "strict"], run: runCheck },
  lineage: { args: ["<snapshot folder>"], options: ["sources", "out"], run: runLineage },
  anchors: { args: ["<board>"], options: ["sources", "export", "out", "format", "verbose"], run: runAnchors },
  "cite-check": { args: ["<answer.md>"], options: ["root"], run: runCiteCheck },
};

const out = (line = "") => void process.stdout.write(`${line}\n`);
const err = (line: string) => void process.stderr.write(`${clean(line)}\n`);
const n = (x: number) => String(x).replace(/\B(?=(\d{3})+$)/g, ",");
const count = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;
const colour = process.stdout.isTTY && !process.env["NO_COLOR"];
/** Colour repeats what the words already say. */
const red = (s: string) => (colour ? `\x1b[31m${s}\x1b[0m` : s);

function need(value: string | undefined, message: string): string {
  if (!value) throw new UsageError(message);
  return value;
}

// ---- loading ----

interface Run {
  board: Board; sources: Sources; result: AssayResult; seconds: number;
  boardPath: string; boardBytes: Buffer; boardJson: unknown; boardId: string | null; format: BoardFormat;
  loaded: LoadedSources | null; keep: Protected;
}

async function readSources(dir: string): Promise<LoadedSources> {
  const root = await realpath(dir).catch(() => null);
  if (root === null || !statSync(root).isDirectory()) throw new UsageError(`${dir} is not a folder. Pass the folder that holds the source files to --sources.`);
  const loaded = await loadSources(root);
  for (const s of loaded.skipped) err(s.unreadable ? `could not read ${s.reason} Facts found only in this file will look unsupported.` : `skipped ${s.name}: ${s.reason}`);
  for (const w of loaded.warnings) err(`warning: ${w}`);
  return loaded;
}

const sourceFiles = (dir: string, loaded: LoadedSources) => Object.keys(loaded.files).map((name) => join(dir, name));

async function load(boardPath: string, v: Values): Promise<Run> {
  const format = v.format ?? "auto";
  if (format !== "auto" && format !== "swarm" && format !== "mcp") throw new UsageError("--format takes swarm, mcp or auto.");
  const start = performance.now();
  const boardBytes = await readBytes(boardPath);
  const boardJson = parseJson(boardPath, boardBytes);
  const b = loadBoard(boardJson, format);
  const readAt = performance.now();
  const loaded = v.sources === undefined ? null : await readSources(v.sources);
  const sources = loaded?.sources ?? b.sources;
  if (!Object.keys(sources).length) {
    throw new UsageError(b.format === "mcp"
      ? "No source text. Pass --sources <dir>, or register documents with bb_add_document."
      : "A swarm snapshot holds no document text. Pass --sources <dir>.");
  }
  const sourcesAt = performance.now();
  const result = assay(b.board, sources, loaded ? { files: loaded.files } : {});
  const end = performance.now();
  if (v.verbose) err(`board ${Math.round(readAt - start)} ms, sources ${Math.round(sourcesAt - readAt)} ms, assay ${Math.round(end - sourcesAt)} ms`);
  const keep: Protected = { files: [boardPath, ...(loaded ? sourceFiles(v.sources!, loaded) : [])], ...(loaded ? { sourcesDir: v.sources! } : {}) };
  return { board: b.board, sources, result, seconds: (end - start) / 1000, boardPath, boardBytes, boardJson, boardId: b.boardId, format: b.format, loaded, keep };
}

// ---- writing ----

/** certificate.md and report.html. Both are built before either is written. */
async function writeReport(dir: string, run: Run, v: Values): Promise<string[]> {
  const sourceText = !v["no-source-text"], assayedAt = new Date().toISOString();
  const certificate = toCertificate(run.result, run.board, run.sources, { sourceText, assayedAt });
  const html = renderReport({ board: run.board, result: run.result, sources: run.sources, title: basename(run.boardPath), assayedAt, sourceText });
  const files: [string, string][] = [
    // Board text reaches the Markdown, and `cat` would run its terminal escapes.
    [join(dir, "certificate.md"), toMarkdown(certificate).split("\n").map((l) => clean(l)).join("\n")],
    [join(dir, "report.html"), html],
  ];
  for (const [path] of files) await checkTarget(path, run.keep);
  for (const [path, content] of files) await writeAtomic(path, content);
  return files.map(([path]) => path);
}

async function writeOutputs(run: Run, v: Values): Promise<string[]> {
  if (v.out !== undefined) await checkTarget(v.out, run.keep);
  const written = v.report === undefined ? [] : await writeReport(v.report, run, v);
  if (v.out !== undefined) await writeAtomic(v.out, `${json(run.result)}\n`);
  return written;
}

const boardLine = (run: Run) => `board      ${clean(basename(run.boardPath))}  (${count(run.result.summary.entries, "entry", "entries")}, ${count(run.result.summary.observations, "observation")})`;
const sourcesLine = (result: AssayResult) => `sources    ${count(result.sources.length, "document")}, ${count(result.sources.reduce((a, s) => a + s.segments, 0), "segment")}`;

// ---- commands ----

async function runAssay([boardPath]: string[], v: Values) {
  const run = await load(boardPath!, v);
  const written = await writeOutputs(run, v);
  if (v.json) { out(json(run.result)); return 0; }
  const s = run.result.summary;
  const row = (label: string, value: number, tail = "") => `  ${label.padEnd(18)}${n(value).padStart(5)}${tail}`;
  const verdict = (k: string) => s.observation_verdicts[k] ?? 0;
  out(`Kasauti ${VERSION} — assay`);
  out(boardLine(run));
  out(sourcesLine(run.result));
  out(`time       ${run.seconds.toFixed(1)} s, 0 model calls`);
  out();
  out("observations");
  out(row("grounded", verdict("grounded"), `   ${s.observations_grounded_pct.toFixed(1)}%`));
  out(row("weak", verdict("weak")));
  out(row("unanchored", verdict("unanchored")));
  out(row("misattributed?", verdict("misattributed?")));
  out(red(row("UNSUPPORTED", verdict("ungrounded"), "   ← a cited document, number or section reference found in no source")));
  if (verdict("no_document")) out(row("no document", verdict("no_document")));
  out("derived entries");
  out(red(row("TAINTED", s.tainted_derived_entries, "   ← restate an unsupported value")));
  out();
  out("hygiene");
  const ratio = (label: string, a: number, b: number, tail = "") => `  ${label.padEnd(17)}${n(a).padStart(5)} / ${n(b)}${tail}`;
  out(ratio("evidence quotes", s.observations_with_evidence_quote, s.observations, " observations"));
  out(ratio("shared IDs", s.entries_sharing_an_id, s.entries, " entries"));
  out(ratio("ambiguous links", s.supports_edges_ambiguous_target, s.supports_edges));
  const headings = run.result.entries.filter((r) => r.heading_only).length;
  if (headings) out(ratio("bare headings", headings, s.observations, " observations   ← filed under a contents-page line; the text may not have been read"));
  if (written.length || v.out !== undefined) out();
  if (written.length) out(`report: ${clean(written[1])}`);
  if (v.out !== undefined) out(`result: ${clean(v.out)}`);
  return 0;
}

async function policyFrom(v: Values): Promise<GatePolicy> {
  const number = (name: "max-ungrounded" | "max-tainted" | "max-unconfirmed" | "min-grounded-pct", pattern: RegExp) => {
    const raw = v[name];
    if (raw === undefined) return undefined;
    if (!pattern.test(raw)) throw new UsageError(`--${name} needs a number such as 0, not "${raw}".`);
    return Number(raw);
  };
  const flags: GatePolicy = {};
  const u = number("max-ungrounded", /^\d+$/), t = number("max-tainted", /^\d+$/), c = number("max-unconfirmed", /^\d+$/), p = number("min-grounded-pct", /^\d+(\.\d+)?$/);
  if (u !== undefined) flags.maxUngrounded = u;
  if (t !== undefined) flags.maxTainted = t;
  if (c !== undefined) flags.maxUnconfirmed = c;
  if (p !== undefined) flags.minGroundedPct = p;
  if (v["fail-on-id-collision"]) flags.failOnIdCollision = true;
  const file = v.policy === undefined ? {} : parsePolicy(await readJson(v.policy));
  return parsePolicy({ ...file, ...flags });
}

async function runGate([boardPath]: string[], v: Values) {
  const policy = await policyFrom(v);
  const run = await load(boardPath!, v);
  const unread = run.loaded?.skipped.filter((s) => s.unreadable).map((s) => s.name) ?? [];
  if (unread.length) throw new UsageError(`The gate gives no result, because ${count(unread.length, "source file")} could not be read: ${unread.slice(0, 5).join(", ")}. Fix the file, or take it out of the folder if no entry cites it.`);
  const verdict = gate(run.result, policy);
  const s = run.result.summary, checked = s.observations - (s.observation_verdicts["no_document"] ?? 0);
  await writeOutputs(run, v);
  if (v.json) out(json(verdict));
  else {
    out(`Kasauti ${VERSION} — gate`);
    out(boardLine(run));
    out(sourcesLine(run.result));
    for (const violation of verdict.violations) out(`${red("FAIL")}  ${clean(violation.message)}`);
    for (const note of verdict.notes) out(`note  ${clean(note)}`);
    out(verdict.pass ? `result: pass (${count(checked, "observation")} checked)` : `result: ${red("fail")} (${count(verdict.violations.length, "rule")} violated)`);
  }
  return verdict.pass ? 0 : 1;
}

const FIELDS: (keyof EntryResult)[] = ["uid", "id", "verdict", "coverage", "anchors", "alternates", "flags", "poison", "tainted_by", "heading_only", "inactive", "unconfirmed"];
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const verdictName = (v: unknown) => (typeof v === "string" && Object.hasOwn(VERDICTS, v) ? VERDICTS[v as Verdict].label.toLowerCase() : String(v));

/** Where a saved result disagrees with one recomputed from the same board and sources. Empty when it matches. */
async function differences(savedPath: string, run: Run): Promise<string[]> {
  const saved = await readJson(savedPath);
  if (!isObject(saved) || !Array.isArray(saved["sources"]) || !Array.isArray(saved["entries"]) || !isObject(saved["summary"])) {
    throw new UsageError(`${savedPath} is not a saved result. Pass the file written by "kasauti assay --out".`);
  }
  const now = run.result, found: string[] = [];
  if (saved["kasauti_version"] !== now.kasauti_version) found.push(`It was written by version ${String(saved["kasauti_version"])}; this is ${now.kasauti_version}.`);
  const theirs = new Map((saved["sources"] as unknown[]).filter(isObject).map((s) => [s["name"], s]));
  for (const s of now.sources) {
    const t = theirs.get(s.name);
    if (!t) found.push(`Source ${s.name} was not part of the saved run.`);
    else if (t["sha256"] !== s.sha256 || t["segments"] !== s.segments) found.push(`Source ${s.name} differs from the saved run.`);
  }
  for (const name of theirs.keys()) if (!now.sources.some((s) => s.name === name)) found.push(`Source ${String(name)} of the saved run is missing.`);
  if (saved["sources"].length !== theirs.size) found.push("The saved result lists a source twice or has a damaged source record.");
  const entries = saved["entries"] as unknown[];
  if (entries.length !== now.entries.length) found.push(`The saved result has ${entries.length} entries; the board has ${now.entries.length}.`);
  now.entries.forEach((entry, i) => {
    const t = entries[i];
    const fields = FIELDS.filter((k) => !isObject(t) || JSON.stringify(t[k]) !== JSON.stringify(entry[k]));
    if (!fields.length) return;
    found.push(fields.includes("verdict") && isObject(t)
      ? `Entry #${i} (${entry.id}): saved verdict ${verdictName(t["verdict"])}, recomputed ${verdictName(entry.verdict)}.`
      : `Entry #${i} (${entry.id}): ${fields.join(", ")} differ.`);
  });
  for (const [key, value] of Object.entries(now.summary)) {
    if (JSON.stringify(saved["summary"][key]) !== JSON.stringify(value)) found.push(`Summary field ${key.replace("ungrounded", "unsupported")} differs.`);
  }
  if (JSON.stringify(saved["options"]) !== JSON.stringify(now.options)) found.push("The assay options differ.");
  return found;
}

function printDifferences(found: string[]) {
  for (const d of found.slice(0, 10)) out(`  ${clean(d)}`);
  if (found.length > 10) out(`  and ${count(found.length - 10, "more difference")}`);
}

async function runVerify([saved, boardPath]: string[], v: Values) {
  const run = await load(boardPath!, v);
  const found = await differences(saved!, run);
  if (v.json) out(json({ match: !found.length, differences: found }));
  else if (!found.length) out(`match: ${count(run.result.entries.length, "verdict")} and ${count(run.result.sources.length, "source")} are the same as in the saved result.`);
  else { out(red("NO MATCH: the saved result differs from a fresh run.")); printDifferences(found); }
  return found.length ? 1 : 0;
}

async function runReport([saved, boardPath]: string[], v: Values) {
  const dir = need(v.out, "report needs --out <dir> for certificate.md and report.html.");
  const run = await load(boardPath!, v);
  // A report is only rendered for a result that still holds for this board and these sources.
  const found = await differences(saved!, run);
  if (found.length) {
    if (v.json) out(json({ written: [], differences: found }));
    else { out(red("Not written: the saved result does not match this board and these sources.")); printDifferences(found); }
    return 1;
  }
  run.keep.files.push(saved!);
  const written = await writeReport(dir, run, v);
  if (v.json) out(json({ written, differences: [] }));
  else for (const path of written) out(`wrote ${clean(path)}`);
  return 0;
}

/** The text of an answer. A PDF or an image read as text would give sentences of noise. */
async function readAnswer(path: string): Promise<string> {
  const bytes = await readBytes(path);
  if (bytes.includes(0) || bytes.subarray(0, 5).toString("latin1") === "%PDF-") throw new UsageError(`${path} is not a text file. Save the answer as .md or .txt.`);
  return bytes.toString("utf8").replace(/^\ufeff/, "");
}

async function runCheck([path]: string[], v: Values) {
  const dir = need(v.sources, "check needs --sources <dir> with the documents to check against.");
  const loaded = await readSources(dir);
  const text = path === "-" ? await readStdin() : await readAnswer(path!);
  const checked = checkAnswer(text, loaded.sources);
  if (!checked.sentences.length) throw new UsageError("The answer is empty, so nothing was checked. Pass a file or pipe in text.");
  const unsupported = checked.counts["ungrounded"] ?? 0;
  const open = checked.sentences.filter((s) => !["grounded", "ungrounded", "context"].includes(s.verdict)).length;
  const code = unsupported || (v.strict && open) ? 1 : 0;
  if (v["no-source-text"]) for (const s of checked.sentences) s.passages = [];
  if (v.json) { out(json(checked)); return code; }
  out(`Kasauti ${VERSION} — check`);
  out(`sources    ${count(Object.keys(loaded.sources).length, "document")}, ${count(Object.values(loaded.sources).reduce((a, s) => a + s.length, 0), "segment")}`);
  out();
  for (const s of checked.sentences) {
    if (s.verdict === "context") continue;
    const { mark, label } = VERDICTS[s.verdict];
    const head = `${mark} ${label}`;
    out(`${s.verdict === "ungrounded" ? red(head) : head}  ${clean(s.text)}`);
    for (const reason of s.reasons) out(`    ${clean(reason)}`);
    const p = s.passages[0];
    if (p && s.verdict !== "grounded") out(`    nearest: ${clean(p.document)} segment ${p.segment}: “${clean(p.text)}”`);
  }
  const label = (k: string) => (k === "context" ? "with nothing to check" : VERDICTS[k as Verdict].label.toLowerCase());
  out();
  out(Object.entries(checked.counts).map(([k, x]) => `${n(x)} ${label(k)}`).join(", "));
  if (open) out(`${count(open, "sentence")} could not be confirmed from the documents. Check ${open === 1 ? "it" : "them"} yourself.${v.strict ? "" : " Use --strict to fail on these too."}`);
  return code;
}

const SNAPSHOT = /^blackboard_iter_(\d+)_([A-Za-z][\w-]*?)(?:_(\d+))?\.json$/;
const STAGES = ["seed", "pre", "post"];

async function runLineage([dir]: string[], v: Values) {
  const sourcesDir = need(v.sources, "lineage needs --sources <dir>: swarm snapshots hold no document text.");
  const names = await readdir(dir!).catch(() => { throw new UsageError(`${dir} is not a folder. Pass the folder of blackboard_iter_*.json snapshots.`); });
  const rank = (stage: string) => (STAGES.indexOf(stage) + STAGES.length + 1) % (STAGES.length + 1);
  const found = names.flatMap((name) => {
    const m = SNAPSHOT.exec(name);
    if (m) return [{ name, iteration: Number(m[1]), stage: m[2]!, step: Number(m[3] ?? 0) }];
    // Leaving a snapshot out would move every "first appearance", so an odd name is not ignored.
    if (/^blackboard_iter_.*\.json$/.test(name)) throw new UsageError(`Cannot place ${name} in the run. Name it blackboard_iter_<n>_<stage>.json or move it out of the folder.`);
    if (/^blackboard.*\.json$/.test(name)) err(`skipped ${name}: it is not named blackboard_iter_<n>_<stage>.json.`);
    return [];
  });
  if (!found.length) throw new UsageError(`No blackboard_iter_<n>_<stage>.json files in ${dir}. Pass the swarm's snapshot folder.`);
  const loaded = await readSources(sourcesDir);
  const assayed = [];
  for (const s of found) assayed.push({ ...s, run: assay(loadBoard(await readJson(join(dir!, s.name)), "swarm").board, loaded.sources, { files: loaded.files }) });
  // Stages other than seed, pre and post have no fixed order; snapshots only grow, so size decides.
  assayed.sort((a, b) => a.iteration - b.iteration || rank(a.stage) - rank(b.stage) || a.run.entries.length - b.run.entries.length || a.step - b.step || (a.name < b.name ? -1 : 1));
  const snapshots = assayed, runs = assayed.map((s) => s.run);

  const final = runs[runs.length - 1]!, kept = new Set(final.entries.map((e) => e.uid));
  const first = new Map<string, string>();
  runs.forEach((run, i) => {
    for (const e of run.entries) {
      if (!kept.has(e.uid)) throw new UsageError(`${snapshots[i]!.name} has an entry that the final snapshot lacks. Snapshots of one run only add entries; pass one run's folder.`);
      if (!first.has(e.uid)) first.set(e.uid, snapshots[i]!.name);
    }
    const next = new Set(runs[i + 1]?.entries.map((e) => e.uid));
    if (runs[i + 1] && run.entries.some((e) => !next.has(e.uid))) err(`warning: ${snapshots[i + 1]!.name} lacks entries of ${snapshots[i]!.name}. Check that "first appearance" follows the real run order.`);
  });
  const result = {
    snapshots: snapshots.map((s, i) => ({
      name: s.name, iteration: s.iteration, entries: runs[i]!.summary.entries,
      unsupported: runs[i]!.summary.observations_ungrounded, tainted: runs[i]!.summary.tainted_derived_entries,
    })),
    born: final.entries.filter((e) => e.verdict === "ungrounded" || e.verdict === "tainted")
      .map((e) => ({ uid: e.uid, id: e.id, index: e.index, verdict: e.verdict, first: first.get(e.uid)! })),
  };
  if (v.out !== undefined) {
    await checkTarget(v.out, { files: [...snapshots.map((s) => join(dir!, s.name)), ...sourceFiles(sourcesDir, loaded)], sourcesDir });
    await writeAtomic(v.out, `${json(result)}\n`);
  }
  if (v.json) { out(json(result)); return 0; }
  out(`Kasauti ${VERSION} — lineage`);
  out(sourcesLine(final));
  out();
  const width = Math.max(8, ...snapshots.map((s) => s.name.length));
  out(`${"snapshot".padEnd(width)}  entries  unsupported  tainted`);
  for (const s of result.snapshots) out(`${s.name.padEnd(width)}  ${n(s.entries).padStart(7)}  ${n(s.unsupported).padStart(11)}  ${n(s.tainted).padStart(7)}`);
  out();
  out(result.born.length ? "first appearance" : "No unsupported observation or tainted conclusion.");
  for (const b of result.born) out(`  ${b.verdict === "tainted" ? "TAINTED    " : "UNSUPPORTED"}  #${b.index} ${clean(b.id)}  ${b.first}`);
  if (v.out !== undefined) out(`\nresult: ${clean(v.out)}`);
  return 0;
}

/** Raw text of each source that has lines: .txt and .md files, or the text stored on an MCP board. */
async function rawTexts(run: Run, sourcesDir: string | undefined): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  const stored = isObject(run.boardJson) && Array.isArray(run.boardJson["documents"]) ? run.boardJson["documents"] : [];
  for (const [name, segs] of Object.entries(run.sources)) {
    let candidates: string[] = [];
    if (sourcesDir === undefined) candidates = stored.flatMap((d) => (isObject(d) && typeof d["text"] === "string" ? [d["text"]] : []));
    else if (/\.(txt|md)$/i.test(name)) candidates = [(await readBytes(join(sourcesDir, name))).toString("utf8").replace(/^\ufeff/, "")];
    // Matching on segments finds the document without repeating how core names it.
    const want = JSON.stringify(segs), text = candidates.find((t) => JSON.stringify(segments(lines(t))) === want);
    if (text !== undefined) texts.set(name, text);
  }
  return texts;
}

async function runAnchors([boardPath]: string[], v: Values) {
  const kind = v.export;
  if (kind !== "quotes" && kind !== "witness" && kind !== "sidecar") throw new UsageError("anchors needs --export quotes, witness or sidecar.");
  const run = await load(boardPath!, v);
  if (kind === "sidecar") {
    if (run.format !== "mcp") throw new UsageError("A sidecar belongs beside an MCP state.json. For a swarm snapshot use --export quotes or witness.");
    if (v.out !== undefined) throw new UsageError("--export sidecar always writes kasauti.json beside the board. Leave out --out.");
    const target = join(dirname(boardPath!), "kasauti.json");
    await checkTarget(target, run.keep);
    await writeAtomic(target, `${json(toSidecar(run.result, run.sources, { boardId: run.boardId ?? "", stateSha256: sha256(run.boardBytes), assayedAt: new Date().toISOString() }))}\n`);
    if (v.json) out(json({ written: [target] })); else out(`wrote ${clean(target)}`);
    return 0;
  }
  // A passage quoted under an unsupported or unread entry would look like its evidence, so only supported entries get one.
  const usable = run.result.entries.filter((r) => (r.verdict === "grounded" || r.verdict === "weak") && !r.heading_only && r.anchors.length);
  const texts = kind === "witness" ? await rawTexts(run, v.sources) : new Map<string, string>();
  const lineOf = new Map([...texts].map(([name, text]) =>
    [name, text.split(/\r\n|\r|\n/).flatMap((l, i) => segments(lines(l)).map(() => i + 1))] as const));
  const records = usable.map((r) => {
    const [document, segment] = r.anchors[0]!, base = { uid: r.uid, id: r.id, verdict: r.verdict, document };
    if (kind === "quotes") return { ...base, evidence: run.sources[document]![segment]! };
    const line = lineOf.get(document)?.[segment];
    return line === undefined ? { ...base, segment } : { ...base, lines: [line, line] };
  });
  const omitted = run.result.entries.length - records.length;
  if (omitted) err(`${count(omitted, "entry", "entries")} left out: not supported, filed under a bare heading, or no passage found.`);
  if (v.out !== undefined) {
    await checkTarget(v.out, run.keep);
    await writeAtomic(v.out, `${json(records)}\n`);
  }
  if (v.json || v.out === undefined) out(json(records));
  else out(`wrote ${clean(v.out)} (${count(records.length, "record")})`);
  return 0;
}

const STATUS: Record<CitationStatus, string> = {
  exact: "✓ exact", moved: "~ near miss", unverified: "? unverified", wrong: "✕ wrong", missing_file: "✕ missing file", out_of_range: "✕ out of range",
};
const MAX_CITED_BYTES = 50 * 1024 * 1024;

async function runCiteCheck([answerPath]: string[], v: Values) {
  const rootArg = need(v.root, "cite-check needs --root <dir>, the folder the cited paths are relative to.");
  const root = await realpath(rootArg).catch(() => null);
  if (root === null || !statSync(root).isDirectory()) throw new UsageError(`${rootArg} is not a folder. Pass the project folder to --root.`);
  const answer = await readAnswer(answerPath!);
  const inside = (path: string) => {
    const rel = relative(root, path);
    return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
  };
  const citations = checkCitations(answer, (cited) => {
    const wanted = resolve(root, cited);
    const refuse = () => { err(`refused ${cited}: it leaves --root.`); return null; };
    // Tested before touching the disk, so the answer cannot probe for files outside the root.
    if (!inside(wanted)) return refuse();
    let real: string;
    try { real = realpathSync(wanted); } catch { return null; }
    if (!inside(real)) return refuse();
    const info = statSync(real);
    return info.isFile() && info.size <= MAX_CITED_BYTES ? readFileSync(real, "utf8") : null;
  });
  const bad = citations.filter((c) => c.status === "wrong" || c.status === "missing_file" || c.status === "out_of_range").length;
  if (v.json) out(json(citations));
  else {
    for (const c of citations) out(`${STATUS[c.status].padEnd(16)}${clean(c.path)}:${c.line}${c.endLine !== c.line ? `-${c.endLine}` : ""}  ${clean(c.message)}`);
    out(citations.length ? `${count(citations.length, "citation")}, ${n(bad)} wrong` : "No path:line citations found, so nothing was checked.");
  }
  return bad ? 1 : 0;
}

// ---- entry point ----

async function main(argv: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  } catch (error) {
    throw new UsageError(`${(error as Error).message} Run kasauti --help.`);
  }
  const values = parsed.values as Values, [name, ...args] = parsed.positionals;
  if (values.version) { out(VERSION); return 0; }
  if (values.help) { out(HELP); return 0; }
  if (name === undefined) { err("No command given."); process.stderr.write(`${HELP}\n`); return 2; }
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command) throw new UsageError(`Unknown command "${name}". Run kasauti --help.`);
  const stray = (Object.keys(values) as Name[]).find((k) => k !== "json" && !command.options.includes(k));
  if (stray) throw new UsageError(`${name} does not take --${stray}. Run kasauti --help.`);
  if (args.length !== command.args.length) throw new UsageError(`Usage: kasauti ${name} ${command.args.join(" ")}. Run kasauti --help.`);
  return command.run(args, values);
}

// A reader such as `head` may close the pipe early.
process.stdout.on("error", (error: NodeJS.ErrnoException) => { if (error.code !== "EPIPE") throw error; });

// exitCode rather than exit(), so that piped output is flushed. Every failure is one line, never a stack trace.
main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code; },
  (error: unknown) => {
    err(`kasauti: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  },
);
