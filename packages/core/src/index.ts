// Public API of @kasauti/core. Zero runtime dependencies, no I/O, no clock, no model calls.
export * from "./types.js";
export { assay, VERSION } from "./assay.js";
export { numbers, words, toks, hardNumbers, fold, formatNumber } from "./tokens.js";
export { segments, lines } from "./segments.js";
export { buildCorpus } from "./corpus.js";
export { derivable, resolveDocument, unseenTerms } from "./checks.js";
export { sha256 } from "./util.js";
