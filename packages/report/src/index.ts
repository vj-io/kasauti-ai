// One self-contained HTML report. See docs/BUILD_CONTRACTS.md.
import type { AssayResult, Board, Sources } from "@kasauti/core";

export interface ReportInput { board: Board; result: AssayResult; sources: Sources; title: string; assayedAt?: string; sourceText?: boolean }

export function renderReport(_input: ReportInput): string {
  throw new Error("Not implemented.");
}
