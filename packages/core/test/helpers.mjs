// Shared builders for the unit tests.
export * from "../dist/index.js";
export { checkEntry } from "../dist/checks.js";
export { anchor } from "../dist/anchor.js";
export { roundHalfEven, compareCodePoints, utf8 } from "../dist/util.js";

export const entry = (content, over = {}) => ({
  id: "e1", type: "observation", content, source: { document: "a.txt", section: null, evidence: "" },
  worker: "w", iteration: 0, confidence: null, status: "active", supports: [], ...over,
});
export const cites = (document) => ({ source: { document, section: null, evidence: "" } });
export const board = (...entries) => ({ task: "t", entries });
