// Prints the three contexts for every question as JSON. Uses the built @kasauti/core, so safe_context is the product's.
import { readFileSync } from "node:fs";
import { assay, loadBoard, safeContext, toks } from "../../packages/core/dist/index.js";

const K = 40; // entries retrieved, the same for both board arms
const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const { board: boardPath, sources: sourcesPath, questions } = read("questions.json");
const sources = read(`../../${sourcesPath}`);
const { board } = loadBoard(read(`../../${boardPath}`));
const result = assay(board, sources);

const line = (e) => `- [${e.id}] (${e.type}${e.source?.document ? `; cites ${e.source.document}${e.source.section ? `, ${e.source.section}` : ""}` : ""}) ${e.content}`;
const full = Object.entries(sources).map(([name, segs]) => `## ${name}\n${segs.join("\n")}`).join("\n\n");

const out = {};
for (const { id, question } of questions) {
  const wanted = toks(question);
  const raw = board.entries
    .map((e, index) => ({ e, index, score: [...toks(e.content)].filter((t) => wanted.has(t)).length }))
    .filter(({ e }) => e.status !== "retracted" && e.status !== "superseded")
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, K);
  const safe = safeContext(board, result, sources, { query: question, maxEntries: K });
  // Counts only: withheld.examples would put the unsupported text back into the context.
  const { examples, total, ...counts } = safe.withheld;
  out[id] = {
    raw_board: { context: `Blackboard entries:\n${raw.map(({ e }) => line(e)).join("\n")}`, indexes: raw.map((r) => r.index) },
    safe_context: {
      context: `Blackboard entries that the source documents support, each with its source passages:\n${safe.entries
        .map((s) => `${line(board.entries[s.index])}\n${s.passages.map((p) => `    ${p.document} #${p.segment}: ${p.text}`).join("\n")}`).join("\n")}\n\n` +
        `Withheld: ${total} entries are not shown because the source documents do not support them or they could not be checked (${Object.entries(counts).map(([v, n]) => `${v}: ${n}`).join(", ")}).`,
      indexes: safe.entries.map((s) => s.index),
    },
    full_read: { context: `Source documents:\n\n${full}`, indexes: [] },
  };
}
console.log(JSON.stringify({ ungrounded: result.summary.observations_ungrounded, verdicts: result.entries.map((r) => r.verdict), questions: out }));
