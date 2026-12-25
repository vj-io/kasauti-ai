// The whole check, off the page's thread: read the files, compare, and prepare what the page shows and saves.
// Mirrors the command line's `assay` and `check`, so both give the same result for the same files.
import { assay, checkAnswer, gate, LIMITS, loadBoard, meaningOf, numbers, toCertificate, toks, toMarkdown, VERDICTS, type AnswerCheck, type CheckedSentence, type Sources, type Verdict } from "@kasauti/core";
import { extractBytes, MAX_FILE_BYTES } from "@kasauti/extract";
import { renderReport } from "@kasauti/report";
import type { Context } from "../../packages/report/src/data.js";
import { h, type Children, type El } from "../../packages/report/src/h.js";
import { annotate, type Facts } from "../../packages/report/src/marks.js";
import { badge, count, entryView, summaryView } from "../../packages/report/src/views.js";
import { refusal, type Doc, type Field, type Job, type Reply, type Saved } from "./messages.js";
import { all, pick, relink } from "./tree.js";

const ROWS = 10;        // entries shown for each verdict. The report holds all of them.
const SENTENCES = 500;  // sentences shown in each part of an answer. The saved result holds all of them.

class Problem extends Error { constructor(public field: Field, message: string) { super(message); } }

const say = (reply: Reply) => postMessage(reply);
const some = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
const plain = (el: El): El => relink(el, () => null);

/* ---------- Reading ---------- */

interface Read { sources: Sources; files: Record<string, { sha256: string; bytes: number }>; unread: string[]; warnings: string[] }

async function read(documents: Doc[]): Promise<Read> {
  const sources: [string, string[]][] = [], files: [string, { sha256: string; bytes: number }][] = [], unread: string[] = [], warnings: string[] = [];
  for (const [at, d] of [...documents].sort((a, b) => (a.name < b.name ? -1 : 1)).entries()) {
    say({ kind: "step", text: `Reading ${d.name}`, at, of: documents.length });
    if (d.segments) { sources.push([d.name, d.segments]); files.push([d.name, { sha256: d.sha256, bytes: d.size }]); continue; }
    const refused = refusal(d);
    if (refused) { unread.push(`${d.name}: ${refused}`); continue; }
    try {
      const file = await extractBytes(d.name, new Uint8Array(await d.file.arrayBuffer()));
      sources.push([file.name, file.segments]);
      files.push([file.name, { sha256: file.sha256, bytes: file.bytes }]);
      warnings.push(...file.warnings);
    } catch (e) {
      // Extraction errors name the file. Any other means that the browser could not hand over its bytes.
      unread.push((e as Error).name === "ExtractError" ? (e as Error).message : `${d.name}: The browser cannot open this file. Check that it still exists, then add it again.`);
    }
  }
  if (documents.length && !sources.length) throw new Problem("documents", `No document could be read, so nothing was checked.\n${unread.slice(0, 5).join("\n")}`);
  return { sources: Object.fromEntries(sources), files: Object.fromEntries(files), unread, warnings };
}

/** In front of the results, because a fact found only in an unread file looks unsupported. */
const caution = (unread: string[], warnings: string[]): El | null => (unread.length + warnings.length ? h("div", { class: "caution" },
  unread.length > 0 && h("p", {}, h("strong", {}, `${some(unread.length, "file")} could not be read.`), " Facts found only there look unsupported below."),
  h("ul", {}, [...unread, ...warnings].map((w) => h("li", { dir: "auto" }, w)))) : null);

const compare = (which: Children, claim: El, notes: Children, beside: Children, supported = false): El =>
  h("li", { class: `compare${supported ? " supported" : ""}` }, h("div", {}, h("p", { class: "which" }, which), claim, notes), h("div", {}, beside));

const limits = (): El => h("section", { "aria-labelledby": "limits" }, h("h3", { id: "limits" }, "Limits of this check"), h("ul", { class: "plain" }, LIMITS.map((l) => h("li", {}, l))));
const title = (lines: Children): El => h("h2", { class: "headline", id: "result-title", tabindex: -1 }, lines);

/* ---------- An agent's memory ---------- */

async function memory({ board: file, documents }: Extract<Job, { task: "memory" }>) {
  say({ kind: "step", text: `Reading ${file.name}` });
  if (file.size > MAX_FILE_BYTES) throw new Problem("board", "The board is larger than 50 MB. Check it with the command line instead.");
  let json: unknown;
  try { json = JSON.parse(await file.text()); } catch { throw new Problem("board", `${file.name} is not valid JSON. Export or save it again.`); }
  let loaded: ReturnType<typeof loadBoard>;
  try { loaded = loadBoard(json); } catch (e) { throw new Problem("board", (e as Error).message); }
  const { board } = loaded, given = await read(documents), sources = documents.length ? given.sources : loaded.sources;
  const names = Object.keys(sources).length;
  if (!names) throw new Problem("documents", loaded.format === "mcp" ? "This board stores no document text. Add the documents that the agent read." : "A swarm snapshot holds no document text. Add the documents that the agent read.");

  say({ kind: "step", text: `Comparing ${some(board.entries.length, "entry", "entries")} with ${some(names, "document")}` });
  const result = assay(board, sources, documents.length ? { files: given.files } : {});
  say({ kind: "step", text: "Writing the report" });
  const assayedAt = new Date().toISOString(), ctx: Context = { title: file.name, sourceText: true, board, result, sources };
  const certificate = toCertificate(result, board, sources, { assayedAt }), summary = summaryView(ctx, certificate);

  const reached = (i: number) => result.entries.filter((r) => r.tainted_by.includes(i)).length;
  const row = (index: number): El => {
    const view = plain(entryView(ctx, index)), r = result.entries[index]!, part = (name: string) => all(view, (el) => el.attrs["class"] === name)[0];
    const which = pick(view, "entry-title").children, claim = pick(view, "big"), went = reached(index);
    return compare(which, { ...claim, attrs: { ...claim.attrs, class: "stone tile claim" } },
      [part("note"), r.unconfirmed && !r.tainted_by.length && h("p", {}, meaningOf(r)), part("reasons"), went > 0 && h("p", {}, h("strong", {}, `${some(went, "conclusion")} ${went === 1 ? "repeats it or rests" : "repeat it or rest"} on it.`))],
      r.tainted_by.length
        ? [h("p", { class: "which" }, "Rests on"), r.tainted_by.slice(0, 3).map((i) => h("div", { class: "stone tile" }, h("p", {}, pick(plain(entryView(ctx, i)), "entry-title").children), h("p", { class: "claim", dir: "auto" }, board.entries[i]!.content.slice(0, 600))))]
        : all(view, (el) => el.tag === "figure")[0] ?? h("p", { class: "paper tile" }, "No passage shares enough words with this entry to compare."));
  };
  const groups = [...new Set(certificate.flagged.map((f) => f.verdict))].map((verdict: Verdict) => {
    // What was built on comes first.
    const members = certificate.flagged.filter((f) => f.verdict === verdict).map((f) => f.index).sort((a, b) => reached(b) - reached(a) || a - b);
    return h("section", {}, h("h3", {}, badge(verdict), ` ${count(members.length)}`), h("p", { class: "note" }, VERDICTS[verdict].meaning),
      h("ol", {}, members.slice(0, ROWS).map(row)), members.length > ROWS && h("p", { class: "rest" }, `${count(members.length - ROWS)} more are in the full report.`));
  });
  const checked = gate(result), nothing = checked.violations.filter((v) => v.rule === "nothing_to_check").map((v) => v.message);
  const headline = pick(summary, "headline").children;
  const html = renderReport({ board, result, sources, title: file.name, assayedAt });
  const saved: Saved[] = [
    { label: "Save the report", name: "kasauti-report.html", blob: new Blob([html], { type: "text/html" }) },
    { label: "Save the certificate as Markdown", name: "kasauti-certificate.md", blob: new Blob([toMarkdown(certificate).split("\n").map(clean).join("\n")], { type: "text/markdown" }) },
    // With every entry's result in it, so that `kasauti verify` can compare it with a fresh run.
    { label: "Save the certificate as JSON", name: "kasauti-certificate.json", blob: new Blob([JSON.stringify({ ...certificate, entries: result.entries }, null, 2)], { type: "application/json" }) },
  ];
  say({
    kind: "result", summary: words(headline), saved,
    view: h("section", { "aria-labelledby": "result-title" },
      title(headline), caution(given.unread, [...nothing, ...given.warnings]),
      h("p", { class: "lead" }, `Compared ${some(result.summary.entries, "entry", "entries")} in ${file.name} with ${some(names, "document")}. No model was asked.`), checked.notes.map((n) => h("p", { class: "lead note" }, n)),
      h("div", { class: "saves" }), plain(pick(summary, "slab")), plain(pick(summary, "key")), groups,
      h("section", { "aria-labelledby": "checked" }, h("h3", { id: "checked" }, "What was checked"), plain(pick(summary, "files"))), limits()),
    streaks: result.entries.filter((r) => board.entries[r.index]!.type === "observation").map((r) => ({ index: r.index, verdict: r.verdict, id: r.id, claim: board.entries[r.index]!.content.slice(0, 200) })),
  });
}

/** The command line's rule for text that a terminal may print: no control characters, and none that hide or reorder text. */
const clean = (line: string) => line.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, " ");
const words = (el: Children): string => (Array.isArray(el) ? el.map(words).join("") : typeof el === "object" && el ? words(el.children) : typeof el === "string" ? el : "");

/* ---------- An AI answer ---------- */

const marked = (text: string, facts: Facts): Children => annotate(text, facts).map((s) => (s.mark ? [h("mark", { class: `m-${s.mark}` }, s.text), s.mark === "missing" && [" ", h("span", { class: "tag" }, "in no source")]] : s.text));

function headline({ sentences, counts }: AnswerCheck): string[] {
  const bad = counts["ungrounded"] ?? 0, checked = sentences.length - (counts["context"] ?? 0), open = checked - bad - (counts["grounded"] ?? 0);
  if (!checked) return ["Nothing in this answer could be checked.", "No sentence holds a number, a reference or enough words to compare."];
  // "Could not be confirmed" is all that a weak sentence allows: it may well state a figure that no document has.
  if (bad) return [`${count(bad)} of ${some(checked, "sentence")} ${bad === 1 ? "states" : "state"} something that is in none of the documents.`, ...(open ? [`${count(open)} more could not be confirmed.`] : [])];
  return open ? [`${count(open)} of ${some(checked, "sentence")} could not be confirmed from the documents.`, `Check ${open === 1 ? "it" : "them"} yourself.`] : ["Every sentence that can be checked is supported by a passage."];
}

async function answer({ text, documents }: Extract<Job, { task: "answer" }>) {
  const { sources, unread, warnings } = await read(documents);
  say({ kind: "step", text: `Comparing the answer with ${some(Object.keys(sources).length, "document")}` });
  const checked = checkAnswer(text, sources), lines = headline(checked);
  // Core's reasons name the figures that are in no document. Marking anything else would contradict them.
  const missing = (s: CheckedSentence) => new Set(s.reasons.filter((r) => /not appear in any source document|not exist in any source/.test(r)).flatMap((r) => [...numbers(r)]));
  const row = (s: CheckedSentence): El => {
    if (s.verdict === "context") return h("li", { class: "compare" }, h("div", {}, h("p", { class: "which soft" }, "Nothing to check"), h("p", { class: "stone tile claim", dir: "auto" }, s.text)));
    // Several passages may support a sentence together. Otherwise only the closest one helps.
    const found = new Set(s.passages.flatMap((p) => [...toks(p.text)])), passages = s.verdict === "grounded" ? s.passages : s.passages.slice(0, 1);
    return compare(badge(s.verdict), h("p", { class: "stone tile claim", dir: "auto" }, marked(s.text, { found, ...(s.verdict === "ungrounded" ? { missing: missing(s) } : {}) })),
      h("ul", { class: "reasons" }, (s.reasons.length || s.verdict === "grounded" ? s.reasons : [VERDICTS[s.verdict].meaning]).map((r) => h("li", { dir: "auto" }, r))),
      passages.length ? passages.map((p) => h("figure", { class: "paper" }, h("figcaption", {}, h("bdi", { class: "file" }, p.document), `, segment ${p.segment}`), h("blockquote", { class: "quote", dir: "auto" }, marked(p.text, { found: toks(s.text) }))))
        : h("p", { class: "paper tile" }, "No passage shares enough words with this sentence to compare."), s.verdict === "grounded");
  };
  const group = (name: Children, list: CheckedSentence[]) => list.length > 0 && h("section", {}, h("h3", {}, name, ` ${count(list.length)}`), h("ol", {}, list.slice(0, SENTENCES).map(row)),
    list.length > SENTENCES && h("p", { class: "rest" }, `${count(list.length - SENTENCES)} more are in the saved result.`));
  say({
    kind: "result", summary: lines.join(" "), streaks: [], saved: [{ label: "Save the result as JSON", name: "kasauti-answer.json", blob: new Blob([JSON.stringify(checked, null, 2)], { type: "application/json" }) }],
    view: h("section", { "aria-labelledby": "result-title" },
      title(lines.map((l, i) => [i ? " " : "", h("span", {}, l)])), caution(unread, warnings),
      h("p", { class: "lead" }, `Compared with ${some(Object.keys(sources).length, "document")}. Each sentence stands beside the passages that match it best. No model was asked.`), h("div", { class: "saves" }),
      group(badge("ungrounded"), checked.sentences.filter((s) => s.verdict === "ungrounded")), group(checked.counts["ungrounded"] ? "Other sentences" : "Sentences", checked.sentences.filter((s) => s.verdict !== "ungrounded")), limits()),
  });
}

addEventListener("message", ({ data }: MessageEvent<Job>) => {
  (data.task === "memory" ? memory(data) : answer(data)).catch((e: Error) =>
    say({ kind: "problem", field: e instanceof Problem ? e.field : null, text: e instanceof Problem ? e.message : `The check stopped: ${e.message}. Try the command line instead.` }));
}, { once: true }); // pdf.js listens on this worker too
