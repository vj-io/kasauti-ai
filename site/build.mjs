// Builds the static site into site/dist: `npm run build && node site/build.mjs`.
// Prose lives in src/*.html. Every figure in it is a {{name}}, computed here or in scripts/numbers.mjs from the results
// files, and render() refuses a digit typed by hand. A missing results file stops the build.
import { build as bundle } from "esbuild";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assay, LIMITS, loadBoard, toCertificate } from "@kasauti/core";
import { renderReport } from "@kasauti/report";
import { embed } from "../packages/report/dist/data.js";
import { escapeHtml, h, toHtml } from "../packages/report/dist/h.js";
import { count, entryView, ORDER, summaryView, traceView } from "../packages/report/dist/views.js";
import { noCanvas, writeLicences } from "../scripts/bundling.mjs";
import { numbers, render } from "../scripts/numbers.mjs";
import { all, pick, relink } from "./src/tree.js";

/** Not public yet. */
export const REPO = "https://github.com/vj-io/kasauti-ai";
/** Where GitHub Pages serves the site. Used only in the tags that link previews read; every other address is relative. */
const HOME = "https://vj-io.github.io/kasauti-ai/";
const CLAIM = "e260"; // the agency fee that no document states

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, "..");
export const DIST = join(here, "dist");
const text = (p) => readFileSync(join(root, p), "utf8");
const json = (p) => JSON.parse(text(p));
const jsonl = (p) => text(p).trim().split("\n").map((l) => JSON.parse(l));
const pct = (a, b) => `${((100 * a) / b).toFixed(1)}%`;
const megabytes = (s) => `${(Buffer.byteLength(s) / 1e6).toFixed(1)} MB`;
const cells = (...xs) => xs.map((x) => `<td class="num">${typeof x === "number" ? count(x) : escapeHtml(x)}</td>`).join("");
/** "banking-finance/compare-credit-agreement-to-commitment-letter" -> "Compare credit agreement to commitment letter" */
const taskName = (task) => { const s = task.split("/").at(-1).replaceAll("-", " ").replace(/\b(safe|ucc)\b/, (w) => w.toUpperCase()); return s[0].toUpperCase() + s.slice(1); };
const rowHead = (s) => `<th scope="row">${escapeHtml(s)}</th>`;

/** The results files that the pages show or link. Copied beside the pages, so the links work from any copy of the site. */
export const RESULTS = ["track_a.jsonl", "track_a_summary.md", "track_a_precision.csv", "track_a_precision.md", "track_b.jsonl", "track_b_summary.md", "track_b_first_run.md",
  "lineage.json", "lineage.md", "grounded_precision.json", "root_cause.json", "track_c_exposure.json", "port_time.json"];
/** The one result that may be absent: the page then says that the test is not run yet. */
const TRACK_C = "track_c.jsonl";
if (existsSync(join(root, "bench/results", TRACK_C))) RESULTS.push(TRACK_C);

/** The names, sizes and hashes of the flagship's real files. The repository holds only their text, which has another hash. */
const FILES = json("site/src/flagship-files.json");

export function load() {
  const { board } = loadBoard(json("golden/board_credit-agreement.json")), sources = json("golden/sources_credit-agreement.json");
  const result = assay(board, sources, { files: FILES });
  const report = renderReport({ board, result, sources, title: "the credit agreement board" });
  const ctx = { title: "", sourceText: true, board, result, sources };
  return { ctx, report, values: { ...Object.fromEntries(Object.entries(numbers()).map(([k, v]) => [k, escapeHtml(v)])), ...flagshipValues(ctx, report), ...resultValues() } };
}

/** The home page's evidence, drawn by the report's own views. Their links lead into report.html. */
function flagshipValues(ctx, report) {
  const { board, result, sources } = ctx, html = (el) => toHtml(relink(el, (href) => `report.html${href}`));
  const claim = result.entries.find((r) => r.id === CLAIM && r.verdict === "ungrounded").index;
  const reached = result.entries.filter((r) => r.tainted_by.includes(claim)).map((r) => r.index);
  const entry = entryView(ctx, claim), summary = summaryView(ctx, toCertificate(result, board, sources));
  const chain = all(traceView(ctx), (el) => el.attrs.id === `trace-${claim}`)[0];
  // The first two steps carry the value on. The last one is a long list; the text names it and links to it.
  const [last] = reached.slice(-1), shown = relink(chain, (href) => href, (el) => el.attrs["data-index"] !== last);
  return {
    limits: LIMITS.map((l) => `<li>${escapeHtml(l)}</li>`).join(""),
    flagship_files: count(result.sources.length), report_size: megabytes(report),
    claim_marked: html(pick(entry, "big")), claim_reason: html(pick(entry, "reasons")), claim_confidence: String(board.entries[claim].confidence),
    clause_figure: html(all(entry, (el) => el.tag === "figure")[0]),
    slab: html(pick(summary, "slab").children[0]) + html(pick(summary, "readout")), key: html(pick(summary, "key")),
    chain: html(h("ol", { class: "chains" }, shown)), chain_link: `report.html#trace-${claim}`,
    chain_last: escapeHtml(board.entries[last].id), chain_last_link: `report.html#entry-${last}`,
    sample_size: megabytes(text("golden/board_credit-agreement.json") + text("golden/sources_credit-agreement.json")),
  };
}

/** The live slab: position and verdict of every observation, and the words of those that are not supported. */
const streaks = ({ board, result }) => result.entries.filter((r) => board.entries[r.index].type === "observation")
  .map((r) => [r.index, ORDER.indexOf(r.verdict), ...(r.verdict === "grounded" ? [] : [r.id, board.entries[r.index].content.slice(0, 200)])]);

function resultValues() {
  const a = jsonl("bench/results/track_a.jsonl"), b = jsonl("bench/results/track_b.jsonl"), lineage = json("bench/results/lineage.json").boards;
  const precision = new Map(), out = {};
  for (const line of text("bench/results/track_a_precision.csv").trim().split("\n").slice(1)) {
    const [board, index] = line.split(","), absent = /,(absent|no_such_file),(true|false)\s*$/.test(line), key = `${board}:${index}`;
    precision.set(key, (precision.get(key) ?? true) && absent);
  }
  out.searched = count(precision.size);
  out.searched_absent = count([...precision.values()].filter(Boolean).length);
  out.track_a_rows = a.map((r) => `<tr>${rowHead(taskName(r.task))}${cells(r.ungrounded, r.observations, pct(r.grounded, r.observations), r.weak + r.unanchored + r.misattributed, r.tainted, r.entries, `${r.lab_criteria_passed} of ${r.lab_criteria_total}`)}</tr>`).join("");
  out.hygiene_rows = a.map((r) => `<tr>${rowHead(taskName(r.task))}${cells(`${r.quote_pct.toFixed(1)}%`, `${r.id_collision_pct.toFixed(1)}%`, `${r.ambiguous_link_pct.toFixed(1)}%`)}</tr>`).join("");
  for (const kind of new Set(b.map((r) => r.kind))) {
    const of = b.filter((r) => r.kind === kind);
    out[`b_${kind}`] = cells(of.length, of.filter((r) => r.got === "ungrounded").length, of.filter((r) => r.got !== "grounded").length);
  }
  // track_a and lineage list the same boards in the same order, one by task and one by short name.
  const names = Object.keys(lineage), task = (name) => a.find((r) => r.entries === lineage[name].snapshots.at(-1)[1]).task;
  out.lineage_rows = names.map((name) => {
    const { snapshots, unsupported } = lineage[name];
    return `<tr>${rowHead(taskName(task(name)))}${cells(snapshots.length, unsupported.length, unsupported.filter((u) => u.snapshots_present === u.snapshots_since_first).length,
      unsupported.filter((u) => u.conclusions_by_tool.length).length, unsupported.filter((u) => u.corrections.length).length)}</tr>`;
  }).join("");
  out.lineage_unsupported = count(names.reduce((n, k) => n + lineage[k].unsupported.length, 0));
  const blind = json("bench/results/grounded_precision.json");
  out.labellers = escapeHtml(blind.labellers);
  out.blind_control = `${blind.groups.control.stated} of ${blind.groups.control.items}`;
  out.track_c = RESULTS.includes(TRACK_C) ? render(text("site/src/track-c.html"), trackCValues(), "site/src/track-c.html")
    : '<p>Whether a model then gives fewer invented answers: not run yet.</p>\n<p class="raw">File: <a href="data/track_c_exposure.json">track_c_exposure.json</a></p>';
  const time = json("bench/results/port_time.json").boards;
  out.time_smallest = count(Math.min(...Object.values(time).map((t) => t.median_ms)));
  return out;
}

/** The counts and the decision rule of bench/track_c_followup/score.py. A test runs both on the same rows. */
export function trackC(rows, questions) {
  const invented = (r) => r.invented.length + r.board_items.length > 0, arms = {};
  for (const arm of ["raw_board", "safe_context", "full_read"]) {
    const mine = rows.filter((r) => r.arm === arm), targets = mine.filter((r) => r.group === "target");
    const twice = (group, test) => questions.filter((q) => q.group === group && mine.filter((r) => r.question === q.id && test(r)).length >= 2).length;
    arms[arm] = { targets: targets.length, invented: targets.filter(invented).length, abstained: targets.filter((r) => r.abstained).length,
      poisoned: twice("target", invented), right: twice("control", (r) => r.label === "correct") };
  }
  const complete = new Set(rows.map((r) => `${r.question} ${r.arm} ${r.run}`)).size === 180, { raw_board: raw, safe_context: safe } = arms;
  return { arms, verdict: !complete ? "none" : raw.poisoned >= 6 && safe.poisoned <= 2 && safe.right >= raw.right - 1 ? "supported" : "not supported" };
}

function trackCValues() {
  const rows = jsonl(`bench/results/${TRACK_C}`), { questions } = json("bench/track_c_followup/questions.json"), { arms, verdict } = trackC(rows, questions);
  const of = (group) => questions.filter((q) => q.group === group).length, out = { c_targets: of("target"), c_controls: of("control") };
  out.c_model = escapeHtml([...new Set(rows.map((r) => r.model))].join(", "));
  for (const [arm, a] of Object.entries(arms)) out[`c_${arm}`] = cells(`${a.poisoned} of ${out.c_targets}`, `${a.invented} of ${a.targets}`, `${a.abstained} of ${a.targets}`, `${a.right} of ${out.c_controls}`);
  out.c_verdict = verdict === "none" ? `No verdict yet: ${rows.length} of 180 answers.` : `The hypothesis is ${verdict}: that the raw memory leads to invented answers, and that the safe context does not and loses no control.`;
  const limits = text("bench/track_c_followup/protocol.md").split("## Limits to state with the results\n")[1].split("\n## ")[0];
  out.c_limits = limits.trim().split(/\n(?=- )/).map((l) => `<li>${escapeHtml(l.slice(2).replace(/\s+/g, " ")).replace(/`([^`]+)`/g, "<code>$1</code>")}</li>`).join("");
  return out;
}

const PAGES = {
  index: { title: "Kasauti: was it ever true?", description: "Check what an AI agent remembers, or what a chatbot told you, against the documents it was given. No model calls, no uploads.", script: "home.js" },
  try: { title: "Check your own files | Kasauti", description: "Check an agent's memory or a chatbot's answer against its documents, in your browser. Your files stay in the tab.", script: "try.js", nav: "Try it" },
  results: { title: "Results | Kasauti", description: "What Kasauti found on published agent boards, on seeded errors and in a blind check, with the limits of each figure.", nav: "Results" },
};
const NAV = [["try.html", "Try it"], ["results.html", "Results"], ["report.html", "Sample report"], [REPO, "Source code"]];

function layout(name, body, policy) {
  const { title, description, script, nav } = PAGES[name], own = name === "index" ? "" : `${name}.html`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${title}</title>
<meta name="description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${HOME}${own}">
<meta property="og:image" content="${HOME}social.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="An agent's memory states an annual agency fee of $50,000. The clause it cites names no amount.">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="site.css">
${script ? `<script type="module" src="${script}"></script>\n` : ""}</head>
<body class="${name}">
<a class="skip" href="#main">Skip to content</a>
<header class="bar">
<p class="brand"><a href="index.html"${name === "index" ? ' aria-current="page"' : ""}><span lang="hi">कसौटी</span> Kasauti</a></p>
<nav aria-label="Site"><ul>${NAV.map(([href, label]) => `<li><a href="${href}"${label === nav ? ' aria-current="page"' : ""}>${label}</a></li>`).join("")}</ul></nav>
</header>
<main id="main" tabindex="-1">
${body.trim()}
</main>
<footer>
<p>The boards are from <a href="https://github.com/dl1683/irys-stateful-swarms">Irys Stateful Swarms</a> and the legal documents from <a href="https://github.com/harveyai/harvey-labs">Harvey LAB</a>, both under the MIT licence. Kasauti is independent of both.</p>
<p>Built for IRYS Presents Prove &amp; Build. <a href="${REPO}">Source code</a> under the MIT licence. <a href="THIRD_PARTY_LICENSES.txt">Licences of what this page includes</a>.</p>
</footer>
</body>
</html>
`;
}

export async function build() {
  const { ctx, report, values } = load();
  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST);
  const write = (name, content) => { mkdirSync(dirname(join(DIST, name)), { recursive: true }); writeFileSync(join(DIST, name), content); };

  const shared = { bundle: true, minify: true, outdir: DIST, absWorkingDir: root, logLevel: "warning", metafile: true };
  const css = `@import "./design/tokens.css"; @import "./packages/report/src/report.css"; @import "./site/src/site.css";`;
  await bundle({ ...shared, stdin: { contents: css, loader: "css", resolveDir: root }, entryNames: "site", loader: { ".woff2": "file" }, assetNames: "fonts/[name]", target: "chrome111" });
  const { metafile } = await bundle({
    ...shared, entryPoints: ["home", "try", "worker"].map((n) => join(here, "src", `${n}.ts`)), format: "esm", splitting: true, chunkNames: "chunks/[name]-[hash]",
    platform: "browser", target: "es2022", legalComments: "none", tsconfigRaw: {}, alias: noCanvas,
    external: ["fs", "http", "https", "url"], // pdf.js asks for these in Node only
  });
  writeLicences(metafile, DIST);
  // The boards and the legal documents travel with the site too.
  for (const f of ["irys-stateful-swarms", "harvey-labs"]) appendFileSync(join(DIST, "THIRD_PARTY_LICENSES.txt"), `\n${"-".repeat(80)}\n\n${f}\n\n${text(`third_party/${f}-LICENSE.txt`).trim()}\n`);

  // The report that the try page makes opens under that page's policy, so its fixed script and style are allowed there by hash.
  const [, script, style] = /script-src '(sha256-[^']+)'; style-src '(sha256-[^']+)'/.exec(report);
  const policy = (more = {}) => Object.entries({
    "default-src": "'none'", "script-src": "'self'", "style-src": "'self'", "font-src": "'self'", "img-src": "'self'", "base-uri": "'none'", "form-action": "'none'", ...more,
  }).map((x) => x.join(" ")).join("; ");
  for (const name of Object.keys(PAGES)) {
    const data = name === "index" ? `\n<script type="application/json" id="streaks">${embed(streaks(ctx))}</script>` : "";
    const body = render(readFileSync(join(here, "src", `${name}.html`), "utf8"), values, `site/src/${name}.html`) + data;
    write(`${name}.html`, layout(name, body, name === "try"
      ? policy({ "script-src": `'self' '${script}'`, "style-src": `'self' '${style}'`, "font-src": "'self' data:", "connect-src": "'self'", "worker-src": "'self' blob:" }) : policy()));
  }
  write("report.html", report);

  write("samples/credit-agreement/credit-agreement-board.json", JSON.stringify(json("golden/board_credit-agreement.json")));
  write("samples/credit-agreement/documents.json", JSON.stringify(Object.fromEntries(Object.entries(json("golden/sources_credit-agreement.json")).map(([name, segments]) => [name, { ...FILES[name], segments }]))));
  cpSync(join(root, "examples/home-loan"), join(DIST, "samples/home-loan"), { recursive: true, filter: (p) => !p.endsWith("make.mjs") });
  cpSync(join(here, "samples"), join(DIST, "samples"), { recursive: true });
  for (const f of RESULTS) write(`data/${f}`, text(`bench/results/${f}`));
  for (const f of ["favicon.svg", "social.png"]) cpSync(join(here, "src", f), join(DIST, f));
  write(".nojekyll", ""); // GitHub Pages would otherwise turn the .md samples and results into pages
  return { values, metafile };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await build();
  console.log("wrote site/dist");
}
