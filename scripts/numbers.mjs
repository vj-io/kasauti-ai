// Every figure the README, the site and the articles state, computed from results files.
//
//   node scripts/numbers.mjs                     list the figures
//   node scripts/numbers.mjs --write             docs/templates/*.md -> their targets
//   node scripts/numbers.mjs --check             fail when a target is out of date
//   node scripts/numbers.mjs --render <in> <out> one template from anywhere
//
// A template writes {{name}} for a figure and {{run <arguments>}} on its own line for the output of the built command line.
// A digit typed in the prose of a template is an error unless its line of
// <!-- typed: ... --> names it (clause numbers, dates and the like).
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const json = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const jsonl = (p) => readFileSync(join(ROOT, p), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const n = (x) => x.toLocaleString("en-US");
const pct = (a, b) => `${((100 * a) / b).toFixed(1)}%`;

/** The counts and the decision rule of bench/track_c_followup/score.py. A test of the site runs both on the same rows. */
export function trackC(rows, questions) {
  const invented = (r) => r.invented.length + r.board_items.length > 0, arms = {};
  for (const arm of ["raw_board", "safe_context", "full_read"]) {
    const mine = rows.filter((r) => r.arm === arm), targets = mine.filter((r) => r.group === "target");
    const twice = (group, test) => questions.filter((q) => q.group === group && mine.filter((r) => r.question === q.id && test(r)).length >= 2).length;
    arms[arm] = { targets: targets.length, invented: targets.filter(invented).length, abstained: targets.filter((r) => r.abstained).length,
      poisoned: twice("target", invented), right: twice("control", (r) => r.label === "correct"), tokens: sum(mine.map((r) => r.input_tokens ?? 0)) };
  }
  const complete = new Set(rows.map((r) => `${r.question} ${r.arm} ${r.run}`)).size === 180, { raw_board: raw, safe_context: safe } = arms;
  return { arms, verdict: !complete ? "none" : raw.poisoned >= 6 && safe.poisoned <= 2 && safe.right >= raw.right - 1 ? "supported" : "not supported" };
}

export function numbers() {
  const a = jsonl("bench/results/track_a.jsonl"), b = jsonl("bench/results/track_b.jsonl");
  const flagship = a.find((r) => r.task.includes("credit-agreement")), total = (k) => sum(a.map((r) => r[k]));
  const board = json("golden/board_credit-agreement.json").entries, result = json("golden/assay_credit-agreement.json");
  const bad = board.filter((e, i) => e.type === "observation" && result.entries[i].verdict === "ungrounded");
  const is = (re) => bad.filter((e) => re.test(e.content)).length;
  const exceptions = is(/\bException \d+/), items = is(/\bItem \d+/);
  const root = json("bench/results/root_cause.json"), blind = json("bench/results/grounded_precision.json").groups;
  const lineage = json("bench/results/lineage.json").boards["credit-agreement"];
  const time = json("bench/results/port_time.json"), asked = json("bench/results/track_c_exposure.json");
  const targets = Object.values(asked.targets_holding_a_board_item);
  const kind = (k) => b.filter((r) => r.kind === k), hit = (k) => kind(k).filter((r) => r.got === "ungrounded").length;
  const absent = ["number_swap", "amount_scale", "date_shift", "section_shift", "unknown_document"];
  const controls = ["untouched", "unit_reformat", "light_paraphrase"];
  const before = readFileSync(join(ROOT, "bench/results/track_b_first_run.md"), "utf8").match(/^\| unit_reformat \| (\d+)\/(\d+)/m);
  const revision = json("bench/results/reference-expected/revision_sim.json").targeted_margin_revision;

  const followup = "bench/track_c_followup/", { questions: asks } = json(followup + "questions.json"), answers = jsonl(followup + "results/track_c.jsonl");
  const { arms: { raw_board: raw, safe_context: safe, full_read: full }, verdict } = trackC(answers, asks), hand = json(followup + "results/hand_check.json");
  if (hand.raw_board.flagged_by_script !== raw.invented || hand.safe_context.flagged_by_script !== safe.invented) throw new Error("numbers.mjs: hand_check.json is about other answers. Read them again.");

  if (full.right !== 10 || full.invented || raw.right !== safe.right) throw new Error("numbers.mjs: the README and the site say that reading every document got every control right and stated nothing invented, and that the other two got the same number right.");

  const out = {
    boards: a.length, entries: total("entries"), observations: total("observations"), unsupported: total("ungrounded"),
    boards_with_unsupported: a.filter((r) => r.ungrounded).length,
    grounded_pct: pct(total("grounded"), total("observations")),
    quotes_pct: pct(total("quotes"), total("observations")), quotes_exact_pct: pct(sum(a.map((r) => r.quote_status.exact)), total("observations")),

    flagship_entries: flagship.entries, flagship_observations: flagship.observations, flagship_unsupported: flagship.ungrounded,
    flagship_tainted: flagship.tainted, flagship_weak: flagship.weak, flagship_grounded: flagship.grounded,
    flagship_lab: `${flagship.lab_criteria_passed} of ${flagship.lab_criteria_total}`,
    flagship_segments: result.summary.source_segments, flagship_sharing_id: result.summary.entries_sharing_an_id,
    exceptions, items, other_unsupported: bad.length - exceptions - items,
    full_confidence: bad.filter((e) => e.confidence === 1).length, lowest_confidence: Math.min(...bad.map((e) => e.confidence)),

    reader_sections: root.sections_sent, reader_sections_bare: root.sections_sent_with_heading_only,
    bare_observations: root.observations.heading_only.total, bare_unsupported: root.observations.heading_only.ungrounded,
    text_observations: root.observations.with_text.total, text_unsupported: root.observations.with_text.ungrounded ?? 0,
    findings_requested: root.findings_requested_by_prompt,

    blind_text: `${blind.with_text.stated} of ${blind.with_text.items}`, blind_text_pct: `${blind.with_text.stated_pct}%`,
    blind_bare: `${blind.heading_only.stated} of ${blind.heading_only.items}`, blind_bare_pct: `${blind.heading_only.stated_pct}%`,
    blind_text_interval: blind.with_text.interval_95.map((x) => `${x}%`).join(" to "), blind_bare_interval: blind.heading_only.interval_95.map((x) => `${x}%`).join(" to "),
    blind_items: sum(Object.values(blind).map((g) => g.items)),

    claim: board[112].content, clause: json("golden/sources_credit-agreement.json")["draft-credit-agreement.docx"][509],

    snapshots: lineage.snapshots.length, corrected: lineage.unsupported.filter((u) => u.corrections.length).length,

    seeded_cases: b.length, absent_cases: sum(absent.map((k) => kind(k).length)), absent_caught: sum(absent.map(hit)),
    absent_recall: pct(sum(absent.map(hit)), sum(absent.map((k) => kind(k).length))),
    control_cases: sum(controls.map((k) => kind(k).length)), control_flagged: sum(controls.map(hit)),
    units_before: `${before[1]} of ${before[2]}`, units_after: `${hit("unit_reformat")} of ${kind("unit_reformat").length}`,
    prose_cases: kind("invented_item_numberfree").length, prose_ungrounded: hit("invented_item_numberfree"), prose_not_supported: kind("invented_item_numberfree").filter((r) => r.got !== "grounded").length,
    wrong_document: `${kind("wrong_document").filter((r) => r.got !== "grounded").length} of ${kind("wrong_document").length}`,

    questions: targets.length, exposed_raw: targets.filter((t) => t.raw_board).length, exposed_safe: targets.filter((t) => t.safe_context).length,
    worst_raw: Math.max(...targets.map((t) => t.raw_board)), context_entries: Number(asked.what.match(/of (\d+)/)[1]),

    c_answers: answers.length, c_model: [...new Set(answers.map((r) => r.model))].join(", "), c_verdict: verdict,
    c_targets: asks.filter((q) => q.group === "target").length, c_controls: asks.filter((q) => q.group === "control").length,
    c_raw_poisoned: raw.poisoned, c_safe_poisoned: safe.poisoned, c_full_poisoned: full.poisoned, c_raw_right: raw.right, c_safe_right: safe.right, c_full_right: full.right,
    c_per_arm: raw.targets, c_raw_invented: raw.invented, c_safe_flagged: safe.invented, c_safe_invented: hand.safe_context.state_an_invented_item, c_full_invented: full.invented,
    c_answerable: sum(answers.map((r) => r.arm === "raw_board" && r.kind === "differs" ? 1 : 0)),
    ...Object.fromEntries([["raw", "raw_board"], ["safe", "safe_context"], ["full", "full_read"]].map(([k, arm]) => [`c_${k}_complete`, answers.filter((r) => r.arm === arm && r.kind === "differs" && r.label === "correct").length])),
    c_full_over_safe: Math.round(full.tokens / safe.tokens), c_safe_over_raw: (safe.tokens / raw.tokens).toFixed(1),

    seconds: (time.boards["credit-agreement"].median_ms / 1000).toFixed(1), time_runs: time.runs, time_cpu: time.cpu,
    revision_document: revision.document_level, revision_span: revision.span_level,
  };
  for (const [k, v] of Object.entries(out)) {
    if (v === undefined || v === null || Number.isNaN(v) || /undefined|NaN/.test(String(v))) throw new Error(`numbers.mjs: no value for ${k}`);
    out[k] = typeof v === "number" ? n(v) : v;
  }
  return out;
}

/** Fill a template. Throws on an unknown name and on a digit typed in the prose. */
export function render(text, values, name) {
  const typed = new Set([...text.matchAll(/<!-- typed: (.*?) -->\n?/gs)].flatMap((m) => m[1].split(/\s+/)));
  const body = text.replace(/<!-- typed: .*? -->\n?/gs, "");
  const prose = body.replace(/^```[\s\S]*?^```/gm, "").replace(/`[^`\n]*`/g, "").replace(/\]\([^)]*\)/g, "]").replace(/https?:\S+/g, "")
    .replace(/<[^>]+>/g, "").replace(/\{\{\w+\}\}/g, "").replace(/^\s*\d+\. /gm, "");
  const loose = [...prose.matchAll(/[\d][\d,.]*/g)].map((m) => m[0].replace(/[.,]+$/, "")).filter((t) => !typed.has(t));
  if (loose.length) throw new Error(`${name}: figures typed by hand: ${[...new Set(loose)].join(" ")}. Use a {{name}} from scripts/numbers.mjs, or list a clause number or date in <!-- typed: ... -->.`);
  return body.replace(/^\{\{run (.*)\}\}$/gm, (_, args) => {
    const r = spawnSync(process.execPath, [join(ROOT, "packages/cli/dist/index.js"), ...args.split(" ")], { cwd: ROOT, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });
    if (r.status === 2 || !r.stdout) throw new Error(`${name}: kasauti ${args} failed: ${r.stderr}`);
    return r.stdout.trimEnd();
  }).replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (!(k in values)) throw new Error(`${name}: {{${k}}} is not a figure in scripts/numbers.mjs`);
    return values[k];
  });
}

const TARGETS = { "README.md": "README.md" };

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [mode, from, to] = process.argv.slice(2), values = numbers();
  if (mode === "--render") writeFileSync(to, render(readFileSync(from, "utf8"), values, basename(from)));
  else if (mode === "--write" || mode === "--check") {
    let stale = 0;
    for (const [src, dst] of Object.entries(TARGETS)) {
      const text = render(readFileSync(join(ROOT, "docs/templates", src), "utf8"), values, src), path = join(ROOT, dst);
      if (mode === "--write") writeFileSync(path, text);
      else if (readFileSync(path, "utf8") !== text) { stale++; console.error(`${dst} is out of date. Edit docs/templates/${src}, then run: node scripts/numbers.mjs --write`); }
    }
    if (mode === "--check") console.log(`${Object.keys(TARGETS).length - stale} of ${Object.keys(TARGETS).length} documents match their results files`);
    process.exitCode = stale ? 1 : 0;
  } else console.log(values);
}
