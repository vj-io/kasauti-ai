// One self-contained HTML report. See docs/BUILD_CONTRACTS.md.
import { toCertificate, type AssayResult, type Board, type Sources } from "@kasauti/core";
import { CSS, CSS_HASH, JS, JS_HASH } from "./assets.generated.js";
import { embed, pack, type Context } from "./data.js";
import { escapeHtml, h, toHtml, visible } from "./h.js";
import { count, entriesView, flaggedView, summaryView, traceView } from "./views.js";

export interface ReportInput { board: Board; result: AssayResult; sources: Sources; title: string; assayedAt?: string; sourceText?: boolean }

/** Pure: no clock, no file access, so it also runs in a browser. */
export function renderReport({ board, result, sources, title, assayedAt, sourceText = true }: ReportInput): string {
  const ctx: Context = { title, sourceText, board, result, sources };
  const cert = toCertificate(result, board, sources, { sourceText, assayedAt });
  const nav: [string, string, number | null][] = [["summary", "Summary", null], ["flagged", "Flagged", cert.flagged.length], ["trace", "Trace", cert.trace.length], ["entries", "All entries", cert.summary.entries]];
  const body = [
    h("a", { class: "skip", href: "#main" }, "Skip to content"),
    h("header", { class: "bar" },
      h("p", { class: "brand" }, h("span", { lang: "hi" }, "कसौटी"), " Kasauti", h("span", { class: "subject" }, " on ", h("bdi", {}, title))),
      h("nav", { "aria-label": "Report" }, h("ul", {}, nav.map(([id, label, n]) => h("li", { class: id === "entries" ? "needs-js" : undefined },
        h("a", { href: `#${id}` }, label, n !== null && h("span", { class: "n" }, ` ${count(n)}`))))))),
    h("main", { id: "main", tabindex: -1 }, summaryView(ctx, cert), flaggedView(ctx, cert), traceView(ctx), entriesView(ctx), h("section", { id: "entry", class: "view needs-js", "aria-label": "One entry" })),
    h("footer", {}, h("p", {}, `Kasauti ${cert.kasauti_version}. No model calls.${cert.assayed_at ? ` Assayed ${cert.assayed_at}.` : ""} Supported from ${cert.options.covGrounded} coverage, weak from ${cert.options.covWeak}; a value counts ${cert.options.numberWeight} times a word.`),
      h("p", {}, "This file is complete. It loads nothing and sends nothing.")),
  ].map(toHtml).join("\n");
  // Style and script are fixed at build time, so their hashes are too. Nothing else may run, load or connect.
  const policy = `default-src 'none'; script-src 'sha256-${JS_HASH}'; style-src 'sha256-${CSS_HASH}'; font-src data:; base-uri 'none'; form-action 'none'`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(visible(title))} | Kasauti</title>
<style>${CSS}</style>
</head>
<body>
${body}
<script type="application/json" id="data">${embed(pack(ctx))}</script>
<script>${JS}</script>
</body>
</html>
`;
}
