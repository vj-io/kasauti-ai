// The kasauti.json sidecar: verdicts and anchors beside a board, for other tools to read.
import type { AssayResult, Sources } from "./types.js";
import { sha256 } from "./util.js";

export function toSidecar(result: AssayResult, sources: Sources, meta: { boardId: string; stateSha256: string; assayedAt: string }) {
  const hash = (doc: string, i: number) => sha256(`${doc}\n${sources[doc]![i]!.replace(/\s+/g, " ").trim()}`).slice(0, 16);
  return {
    board_id: meta.boardId,
    kasauti_version: result.kasauti_version,
    assayed_at: meta.assayedAt,
    state_sha256: meta.stateSha256,
    sources: result.sources.map((s) => ({ name: s.name, sha256: s.sha256, segments: sources[s.name]!.map((_, i) => ({ i, sha256_16: hash(s.name, i) })) })),
    entries: Object.fromEntries(result.entries.map((r) => [r.uid, {
      id: r.id, verdict: r.verdict, coverage: r.coverage, flags: r.flags, ...(r.heading_only && { heading_only: true }), ...(r.unconfirmed && { unconfirmed: true }),
      anchors: r.anchors.map(([doc, i]) => ({ doc, i, sha256_16: hash(doc, i) })),
    }])),
  };
}
