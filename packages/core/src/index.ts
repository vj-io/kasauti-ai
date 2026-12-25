// Public API of @kasauti/core. Implement per docs/architecture/system-design.md,
// porting reference/kasauti.py function by function. The golden tests decide.
export * from "./types.js";

import type { AssayResult, Board, Sources } from "./types.js";

export function assay(_board: Board, _sources: Sources): AssayResult {
  throw new Error("Not implemented. Start with Prompt 1 in docs/CLAUDE_CODE_BUILD_PROMPT.md.");
}
