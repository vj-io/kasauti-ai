// Every view of the report as data. index.ts renders the static ones to HTML; the client renders the rest to DOM.
import { FLAGGED_VERDICTS, flaggedEntry, numbers, toks, meaningOf, VERDICTS, type Certificate, type FlaggedEntry, type Verdict } from "@kasauti/core";
import type { Context } from "./data.js";
import { h, type Children, type El } from "./h.js";
import { annotate, disputed, type Facts, type Mark, type Span } from "./marks.js";
import { chains, type Step } from "./trace.js";

export const count = (x: number): string => x.toLocaleString("en-US");
const some = (n: number, one: string, many = `${one}s`): string => `${count(n)} ${n === 1 ? one : many}`;
export const ORDER: Verdict[] = ["grounded", "weak", "unanchored", "misattributed?", "ungrounded", "no_document", "tainted"];

/** Entry and position together: many entries share one ID. */
const name = (id: string, index: number): El => h("span", { class: "id" }, h("bdi", {}, id || "no ID"), `\u00a0#${index}`);
const link = (ctx: Context, index: number): El => h("a", { href: `#entry-${index}` }, name(ctx.board.entries[index]!.id, index));
const links = (ctx: Context, list: number[], max = 12): Children => [
  list.slice(0, max).map((i, at) => [at ? ", " : "", link(ctx, i)]), list.length > max && ` and ${count(list.length - max)} more`,
];

export const verdictClass = (v: Verdict): string => `v-${v.replace("?", "")}`;
export const badge = (v: Verdict): El => h("span", { class: `badge ${verdictClass(v)}` }, h("span", { class: "sign", "aria-hidden": "true" }, VERDICTS[v].mark), " ", h("span", { class: "word" }, VERDICTS[v].label));

const TAG: Partial<Record<Mark, string>> = { missing: "in no source", elsewhere: "in another document", unseen: "in no source" };
const marked = (spans: Span[]): Children => spans.map((s) => {
  const tag = s.mark && TAG[s.mark];
  return !s.mark ? s.text : [h("mark", { class: `m-${s.mark}` }, s.text), tag ? [" ", h("span", { class: "tag" }, tag)] : null];
});

const LIST_LIMIT = 2000; // characters of one claim in a list. The entry itself shows all of it.
const clip = (text: string, max = LIST_LIMIT): string => (text.length > max ? `${text.slice(0, max)}…` : text);

/* ---------- Summary ---------- */

function headline(ctx: Context): string[] {
  const s = ctx.result.summary, roots = new Set(ctx.result.entries.flatMap((r) => r.tainted_by)).size;
  if (!s.observations) return ["This board holds no observations, so nothing was checked."];
  const unread = s.observations - (s.observation_verdicts["grounded"] ?? 0) - s.observations_ungrounded;
  if (!s.observations_ungrounded) return [`None of ${some(s.observations, "remembered fact")} is unsupported.`, unread ? `${count(unread)} could not be confirmed either.` : "Each one is supported by the document it cites."];
  return [
    `${count(s.observations_ungrounded)} of ${some(s.observations, "remembered fact")} ${s.observations_ungrounded === 1 ? "has" : "have"} no support in the sources.`,
    s.tainted_derived_entries ? `${count(roots)} of them reached ${some(s.tainted_derived_entries, "conclusion")}.` : "None of them was traced to a conclusion.",
  ];
}

/** The streak shapes of the slab, drawn once each as its key. Keep in step with slab.ts. */
const SHAPES: Partial<Record<Verdict, El[]>> = {
  grounded: [h("path", { d: "M9 6 7 38", "stroke-width": 4 })],
  weak: [h("path", { d: "M8.6 13 7.4 31", "stroke-width": 2 })],
  unanchored: [h("path", { d: "M9 6 8.6 13M7.4 31 7 38", "stroke-width": 2 })],
  "misattributed?": [h("path", { d: "M9 6 8.2 18M7.8 26 7 38", "stroke-width": 4 })],
  ungrounded: [h("path", { d: "M9 7v.1M6 14v.1M9 21v.1M6.5 28v.1M8 35v.1", "stroke-width": 3 }), h("path", { d: "M8 43v5", "stroke-width": 4 })],
  no_document: [h("path", { d: "M8 22v.1", "stroke-width": 4 })],
};

function key(ctx: Context): El {
  return h("ul", { class: "key" }, ORDER.filter((v) => v !== "tainted").map((v) => {
    const n = ctx.result.summary.observation_verdicts[v] ?? 0;
    return h("li", { class: verdictClass(v) },
      h("svg", { class: "chip", viewBox: "0 0 16 50", width: 24, height: 75, "aria-hidden": "true" }, SHAPES[v]),
      h("div", {},
        h("p", { class: "key-count" }, h("strong", {}, count(n)), " ", n ? h("a", { href: `#entries?verdict=${encodeURIComponent(v)}&type=observation` }, badge(v)) : badge(v)),
        h("p", { class: "note" }, VERDICTS[v].meaning)));
  }));
}

function countsByType(ctx: Context): El {
  const types = new Map<string, Map<Verdict, number>>();
  for (const r of ctx.result.entries) {
    const type = ctx.board.entries[r.index]!.type || "no type";
    if (!types.has(type)) types.set(type, new Map());
    const row = types.get(type)!;
    row.set(r.verdict, (row.get(r.verdict) ?? 0) + 1);
  }
  const used = ORDER.filter((v) => [...types.values()].some((row) => row.has(v)));
  return h("div", { class: "scroll", tabindex: 0, role: "region", "aria-labelledby": "by-type" },
    h("table", {},
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Entry type"), used.map((v) => h("th", { scope: "col", class: "num" }, badge(v))))),
      h("tbody", {}, [...types].map(([type, row]) => h("tr", {}, h("th", { scope: "row" }, clip(type, 80)), used.map((v) => h("td", { class: "num" }, count(row.get(v) ?? 0))))))));
}

export function summaryView(ctx: Context, cert: Certificate): El {
  const s = cert.summary, tainted = cert.trace;
  return h("section", { id: "summary", class: "view", "aria-labelledby": "summary-title" },
    h("h1", { id: "summary-title", class: "headline", tabindex: -1 }, headline(ctx).map((line, i) => [i ? " " : "", h("span", {}, line)])),
    h("p", { class: "lead" },
      `Kasauti compared ${some(s.entries, "entry", "entries")} on the board with ${some(cert.sources.length, "source file")}, word by word and value by value. No model was asked.`,
      tainted.length > 0 && [" The conclusions to reread are ", links(ctx, tainted.map((t) => t.index), 6), "."]),
    h("div", { class: "slab stone needs-js", id: "slab" },
      h("canvas", {
        role: "img",
        "aria-label": `${some(s.observations, "observation")} in board order: ${ORDER.filter((v) => s.observation_verdicts[v]).map((v) => `${count(s.observation_verdicts[v]!)} ${VERDICTS[v].label.toLowerCase()}`).join(", ")}. The list of all entries holds the same facts as text.`,
      }),
      h("p", { class: "readout" }, "Each streak is one remembered fact, in board order, left to right and down. Choose a streak to read it.")),
    key(ctx),
    tainted.length > 0 && h("section", { "aria-labelledby": "reached" },
      h("h2", { id: "reached" }, "Conclusions that rest on unsupported facts"),
      h("ul", { class: "reached" }, tainted.slice(0, 20).map((t) => h("li", { class: "stone" },
        h("p", {}, link(ctx, t.index), h("span", { class: "soft" }, ` ${ctx.board.entries[t.index]!.type}`)),
        h("p", { class: "claim clamp", dir: "auto" }, clip(t.content)),
        h("p", { class: "soft" }, "Rests on ", t.from.slice(0, 6).map((f, i) => [i ? ", " : "", h("a", { href: `#trace-${f.index}` }, name(f.id, f.index))]))))),
      h("p", {}, h("a", { href: "#trace" }, "Follow each one step by step"), ".")),
    h("section", { "aria-labelledby": "checked" },
      h("h2", { id: "checked" }, "What was checked"),
      h("p", { class: "task" }, h("span", { class: "soft" }, "Task on the board: "), h("bdi", {}, clip(cert.task, 1200) || "none recorded")),
      h("ul", { class: "files" }, cert.sources.map((f) => h("li", { class: "paper" },
        h("p", {}, h("bdi", { class: "file" }, f.name)), h("p", { class: "note" }, `${some(f.segments, "segment")}, ${some(f.bytes, "byte")}`),
        h("p", { class: "note hash" }, `SHA-256 ${f.sha256}`))))),
    h("section", { "aria-labelledby": "by-type" }, h("h2", { id: "by-type" }, "Verdicts by entry type"), countsByType(ctx)),
    h("div", { class: "pair" },
      h("section", { "aria-labelledby": "hygiene" }, h("h2", { id: "hygiene" }, "How the board was kept"), h("ul", {}, cert.hygiene.map((line) => h("li", {}, line)))),
      h("section", { "aria-labelledby": "limits" }, h("h2", { id: "limits" }, "Limits of this check"), h("ul", {}, cert.limits.map((line) => h("li", {}, line))))));
}

/* ---------- Flagged ---------- */

const filters = (id: string, verdicts: [Verdict, number][], total: number, types: string[] = []): El =>
  h("form", { class: "filters needs-js", role: "search", id: `${id}-filters` },
    h("label", {}, "Verdict", h("select", { name: "verdict" }, h("option", { value: "" }, `All (${count(total)})`),
      verdicts.map(([v, n]) => h("option", { value: v }, `${VERDICTS[v].mark} ${VERDICTS[v].label} (${count(n)})`)))),
    types.length > 0 && h("label", {}, "Entry type", h("select", { name: "type" }, h("option", { value: "" }, "All"), types.map((t) => h("option", { value: t }, clip(t, 40))))),
    h("label", { class: "grow" }, "Search", h("input", { type: "search", name: "q", autocomplete: "off", spellcheck: "false", placeholder: "Words, a value, an ID or #position" })),
    h("p", { class: "status", role: "status" }));

const citation = (document: string | null, section: string | null): Children =>
  document ? ["Cites ", h("bdi", { class: "file" }, document), section && [", ", h("bdi", {}, clip(section.replace(/\s+/g, " "), 160))]] : "Names no document";

const flaggedRow = (ctx: Context, f: FlaggedEntry): El =>
  h("li", { id: `entry-${f.index}`, class: "row" },
    h("a", { class: "stone claim-link", href: `#entry-${f.index}` }, name(f.id, f.index), h("span", { class: "claim clamp", dir: "auto" }, marked(annotate(clip(f.content), disputed(ctx.result.entries[f.index]!))))),
    h("div", { class: "notes" }, h("p", {}, badge(f.verdict)), f.reasons.map((r) => h("p", { dir: "auto" }, clip(r, 600))), h("p", { class: "note" }, citation(f.document, f.section))));

export function flaggedView(ctx: Context, cert: Certificate): El {
  const by = FLAGGED_VERDICTS.map((v): [Verdict, number] => [v, cert.flagged.filter((f) => f.verdict === v).length]);
  return h("section", { id: "flagged", class: "view", "aria-labelledby": "flagged-title" },
    h("h1", { id: "flagged-title", tabindex: -1 }, "Flagged entries"),
    h("p", { class: "lead" }, cert.flagged.length
      ? "Each dark panel holds what the board remembers. The note with it says why it was flagged. Most serious first."
      : "Nothing on this board was flagged. Read the limits in the summary before you rely on that."),
    cert.flagged.length > 0 && filters("flagged", by.filter(([, n]) => n), cert.flagged.length),
    h("ol", { class: "rows" }, cert.flagged.map((f) => flaggedRow(ctx, f))),
    h("p", { class: "empty", hidden: true }, "No flagged entry matches. Shorten the search or choose another verdict."));
}

/* ---------- Trace ---------- */

const MAX_STEPS = 400; // steps drawn in total. One bad value on a huge board can reach every conclusion many times over.

/** Why a step follows the one before it, in the board's own terms. */
function why(ctx: Context, root: number, step: Step): Children {
  const e = ctx.board.entries[step.index]!, parent = ctx.board.entries[step.parent]!, r = ctx.result.entries[root]!;
  const repeats = [...new Set(annotate(e.content, { missing: new Set(r.poison) }).filter((s) => s.mark).map((s) => s.text))];
  const sharing = ctx.board.entries.reduce((n, x) => n + (x.id === parent.id ? 1 : 0), 0);
  const cites = e.supports.includes(parent.id);
  return [
    repeats.length > 0 && ["Repeats ", h("strong", {}, repeats.slice(0, 4).join(", ")), " from ", name(ctx.board.entries[root]!.id, root), ". "],
    cites && ["The board lists ", h("bdi", {}, parent.id), " as its support", sharing > 1 && `, an ID that ${count(sharing)} entries share`, "."],
  ];
}

function stepTile(ctx: Context, index: number, facts: Facts): El {
  const e = ctx.board.entries[index]!, v = ctx.result.entries[index]!.verdict;
  return h("div", { class: "stone tile" },
    h("p", { class: "tile-head" }, badge(v), " ", link(ctx, index), h("span", { class: "soft" }, ` ${e.type}`)),
    h("p", { class: "claim", dir: "auto" }, marked(annotate(clip(e.content), facts))));
}

export function traceView(ctx: Context): El {
  const trees = chains(ctx);
  let left = MAX_STEPS;
  const steps = (root: number, list: Step[]): El | null => {
    const drawn = list.filter(() => left-- > 0);
    return drawn.length ? h("ol", { class: "steps" }, drawn.map((step) => h("li", { "data-index": step.index },
      h("p", { class: "why" }, why(ctx, root, step)),
      stepTile(ctx, step.index, { missing: new Set(ctx.result.entries[root]!.poison) }),
      steps(root, step.children)))) : null;
  };
  const all = trees.map((tree) => h("li", { id: `trace-${tree.index}`, class: "chain", "data-index": tree.index },
    stepTile(ctx, tree.index, disputed(ctx.result.entries[tree.index]!)), steps(tree.index, tree.children)));
  return h("section", { id: "trace", class: "view", "aria-labelledby": "trace-title" },
    h("h1", { id: "trace-title", tabindex: -1 }, "Trace"),
    h("p", { class: "lead" }, trees.length
      ? "Each chain starts at a fact no source supports and follows it into the conclusions that repeat it or rest on it."
      : "No conclusion repeats an unsupported fact or rests only on one."),
    h("ol", { class: "chains" }, all),
    left < 0 && h("p", { class: "empty" }, `Only the first ${count(MAX_STEPS)} steps are drawn. Open any tainted entry to see every observation it rests on.`));
}

/* ---------- All entries ---------- */

export function entriesView(ctx: Context): El {
  const n = new Map<Verdict, number>();
  for (const r of ctx.result.entries) n.set(r.verdict, (n.get(r.verdict) ?? 0) + 1);
  return h("section", { id: "entries", class: "view needs-js", "aria-labelledby": "entries-title" },
    h("h1", { id: "entries-title", tabindex: -1 }, "All entries"),
    filters("entries", ORDER.filter((v) => n.has(v)).map((v) => [v, n.get(v)!]), ctx.result.entries.length, [...new Set(ctx.board.entries.map((e) => e.type as string))].filter(Boolean).sort()),
    h("ol", { class: "window stone" }),
    h("p", { class: "empty", hidden: true }, "No entry matches. Shorten the search or choose another verdict or type."));
}

export function entryRow(ctx: Context, index: number, position: number, total: number): El {
  const e = ctx.board.entries[index]!, r = ctx.result.entries[index]!;
  return h("li", { "aria-posinset": position + 1, "aria-setsize": total },
    h("a", { href: `#entry-${index}` }, h("span", { class: "line" }, badge(r.verdict), " ", name(e.id, index), " ", h("span", { class: "soft" }, e.type, r.heading_only && ", filed under a contents line without text", r.unconfirmed && r.verdict !== "tainted" && ", states a fact found in no source", r.inactive && ", no longer active")), h("span", { class: "claim", dir: "auto" }, clip(e.content, 300))));
}

/* ---------- One entry ---------- */

export function entryView(ctx: Context, index: number): El {
  const { board, result, sources } = ctx, r = result.entries[index], e = board.entries[index];
  if (!r || !e) return h("div", {}, h("h1", { tabindex: -1 }, `No entry #${index}`), h("p", { class: "lead" }, `This board has ${some(result.entries.length, "entry", "entries")}. Find one in `, h("a", { href: "#entries" }, "all entries"), "."));
  const f = flaggedEntry(board, result, sources, r, ctx.sourceText);
  const facts = disputed(r), found = new Set(f.nearest.flatMap((p) => [...toks(p.text)]));
  for (const root of r.tainted_by) for (const t of result.entries[root]!.poison) facts.missing!.add(t);
  const spans = annotate(e.content, { ...facts, found });
  const absent = (text: string) => { // disputed values of the claim that this passage does not hold
    const here = numbers(text), lower = text.toLowerCase();
    return [...new Set(spans.filter((s) => (s.mark === "missing" || s.mark === "elsewhere") && ![...numbers(s.text)].some((t) => here.has(t)) && !lower.includes(s.text.toLowerCase())).map((s) => s.text))];
  };
  const conclusions = result.entries.filter((x) => x.tainted_by.includes(index)).map((x) => x.index);
  const sameId = board.entries.flatMap((x, i) => (x.id === e.id && i !== index ? [i] : []));
  const resolved = !!f.document && !r.flags.some((x) => x.startsWith("unknown_document:"));
  const mine = toks(e.content);
  // Everything core says about this entry beyond the meaning of its verdict, which already stands under the title.
  const notes = f.reasons.filter((x) => x !== meaningOf(r));
  return h("div", {},
    h("h1", { tabindex: -1, class: "entry-title" }, badge(r.verdict), " ", name(e.id, index)),
    h("p", { class: "lead" }, meaningOf(r)),
    h("div", { class: `beside${r.verdict === "grounded" ? " supported" : ""}` },
      h("section", { class: "memory", "aria-labelledby": "memory-title" },
        h("h2", { id: "memory-title" }, "What the board remembers"),
        h("blockquote", { class: `stone claim big${e.content.length > 280 ? " long" : ""}`, dir: "auto" }, marked(spans)),
        h("p", { class: "note" }, citation(f.document, f.section)),
        notes.length > 0 && h("ul", { class: "reasons" }, notes.map((x) => h("li", { dir: "auto" }, x)))),
      h("section", { class: "documents", "aria-labelledby": "documents-title" },
        h("h2", { id: "documents-title" }, resolved ? "Nearest passages in the cited document" : "Nearest passages in any source"),
        !r.anchors.length && h("p", { class: "paper empty" }, "No passage shares enough words with this entry to compare."),
        r.anchors.length > 0 && !ctx.sourceText && h("div", { class: "paper" },
          h("p", {}, "This report was made without source text. Open the files at:"), h("ul", {}, r.anchors.map(([d, i]) => h("li", {}, h("bdi", { class: "file" }, d), `, segment ${i}`)))),
        f.nearest.map((p) => {
          const gone = absent(p.text);
          return h("figure", { class: "paper" },
            h("figcaption", {}, h("bdi", { class: "file" }, p.document), `, segment ${p.segment}`),
            h("blockquote", { class: "quote", dir: "auto" }, marked(annotate(p.text, { found: mine }))),
            gone.length > 0 && h("p", { class: "gone" }, h("span", { "aria-hidden": "true" }, "✕ "), "Missing here: ", h("strong", {}, gone.slice(0, 8).join(", "))));
        }),
        f.nearest.length > 0 && h("p", { class: "note" }, "Underlined words occur in both the entry and the passage.")),
      h("div", { class: "more" },
        f.board_already_had.length > 0 && h("section", { "aria-labelledby": "had" },
          h("h2", { id: "had" }, "What the board already had right"),
          h("p", { class: "note" }, "Supported observations about the same passage."),
          f.board_already_had.map((b) => h("div", { class: "stone tile" }, h("p", {}, badge("grounded"), " ", link(ctx, b.index)), h("p", { class: "claim", dir: "auto" }, clip(b.content))))),
        r.tainted_by.length > 0 && h("section", { "aria-labelledby": "rests" },
          h("h2", { id: "rests" }, "What it rests on"),
          r.tainted_by.slice(0, 20).map((i) => h("div", { class: "stone tile" }, h("p", {}, badge("ungrounded"), " ", link(ctx, i)), h("p", { class: "claim", dir: "auto" }, clip(board.entries[i]!.content)), h("p", {}, h("a", { href: `#trace-${i}` }, "Show the whole chain"))))),
        conclusions.length > 0 && h("section", { "aria-labelledby": "went" },
          h("h2", { id: "went" }, "Where it went"),
          h("p", {}, `${some(conclusions.length, "conclusion")} ${conclusions.length === 1 ? "repeats" : "repeat"} it or ${conclusions.length === 1 ? "rests" : "rest"} on it: `, links(ctx, conclusions), ". ", h("a", { href: `#trace-${index}` }, "Show the whole chain"), ".")))),
    h("section", { "aria-labelledby": "record" },
      h("h2", { id: "record" }, "The entry as recorded"),
      h("dl", { class: "record" }, ([
        ["ID", [h("bdi", {}, e.id || "none"), sameId.length ? [", also used by ", links(ctx, sameId)] : ", used by this entry only"]],
        ["Position", `#${index}`],
        ["Type", e.type], ["Status", e.status],
        ["Written by", [h("bdi", {}, e.worker || "not recorded"), `, iteration ${e.iteration}`]],
        ["Stated confidence", e.confidence === null ? "none" : String(e.confidence)],
        ["Measured coverage", `${r.coverage} of its weighted words and values`],
        ["Listed support", e.supports.length ? e.supports.slice(0, 40).map((id, i) => [i ? "; " : "", h("bdi", {}, id), supported(ctx, id)]) : "none"],
        ["Evidence quote", e.source?.evidence || (ctx.sourceText ? "none recorded" : "left out with the source text")],
        ["Fingerprint", r.uid],
      ] as [string, Children][]).map(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]))));
}

/** The entries a support link may mean. */
function supported(ctx: Context, id: string): Children {
  const hits = ctx.board.entries.flatMap((x, i) => (x.id === id ? [i] : []));
  if (!hits.length) return " (not on this board)";
  return [" (", hits.slice(0, 8).map((i, at) => [at ? ", " : "", h("a", { href: `#entry-${i}` }, `#${i}`)]), hits.length > 8 && ` and ${count(hits.length - 8)} more`, ")"];
}
