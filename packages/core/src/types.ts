// Shared types. See docs/architecture/data-model.md.

export type EntryType = "observation" | "analysis" | "calculation" | "strategy" | "gap";

export type Verdict =
  | "grounded"
  | "weak"
  | "unanchored"
  | "misattributed?"
  | "ungrounded"
  | "tainted"
  | "no_document";

export interface EntrySource {
  document: string | null;
  section: string | null;
  evidence: string;
}

/** Internal entry shape. Adapters map both board formats onto this. */
export interface Entry {
  /** As found on the board. May be shared by several entries. Never use as a key. */
  id: string;
  type: EntryType;
  content: string;
  source: EntrySource | null;
  worker: string;
  iteration: number;
  confidence: number | null;
  status: string;
  supports: string[];
}

export interface Board {
  task: string;
  entries: Entry[];
}

/** Document name -> ordered text segments. */
export type Sources = Record<string, string[]>;

/** [document name, segment index] */
export type SegmentRef = [string, number];

export interface EntryResult {
  /** Position on the board. The only safe key inside one result. */
  index: number;
  /** The board's own ID. Shared by many entries on published boards. */
  id: string;
  /** 16 hex characters, stable across runs and unique within a board. */
  uid: string;
  verdict: Verdict;
  /** covered / mass, rounded to 3 decimals. Display only; decisions use integers. */
  coverage: number;
  anchors: SegmentRef[];
  alternates: SegmentRef[];
  flags: string[];
  /** Canonical number tokens (e.g. "#50000") absent from every source. Sorted. */
  poison: string[];
  /** Indexes of the unsupported observations this entry inherits from. Sorted. */
  tainted_by: number[];
  /** Present when the entry is filed under a line of the contents page. See origin.ts. Never changes the verdict. */
  heading_only?: true;
  /** Present when an entry that is not an observation states a number or section found in no source and not computed from its other numbers. Never changes the verdict. */
  unconfirmed?: true;
  /** Present when the board marks the entry superseded or retracted. The gate and the safe context skip it. */
  inactive?: true;
}

export interface Summary {
  entries: number;
  observations: number;
  source_segments: number;
  observation_verdicts: Record<string, number>;
  observations_grounded_pct: number;
  observations_ungrounded: number;
  tainted_derived_entries: number;
  observations_with_evidence_quote: number;
  entries_sharing_an_id: number;
  unique_ids: number;
  supports_edges: number;
  supports_edges_ambiguous_target: number;
  confidence_ge_0_9: number;
}

export interface SourceInfo {
  name: string;
  sha256: string;
  bytes: number;
  segments: number;
}

export interface AssayResult {
  kasauti_version: string;
  options: { covGrounded: number; covWeak: number; numberWeight: number; maxAnchors: number };
  sources: SourceInfo[];
  summary: Summary;
  entries: EntryResult[];
}

export interface AssayOptions {
  /** Hash and size of each original file. Without it the extracted text is hashed instead. */
  files?: Record<string, { sha256: string; bytes: number }>;
}

export interface GatePolicy {
  maxUngrounded?: number;
  maxTainted?: number;
  minGroundedPct?: number;
  maxUnconfirmed?: number;
  failOnIdCollision?: boolean;
}
