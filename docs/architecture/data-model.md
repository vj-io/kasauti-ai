# Data model

JSON Schema files are in `schemas/`. This page explains them.

## 1. Inputs

### 1.1 Board (two source formats, one internal type)

**Python swarm snapshot** (upstream snapshot files named `blackboard_iter_*.json`, not in this repository):

```jsonc
{
  "task_instruction": "…",
  "documents": [{ "id": "doc_3f2d80a3", "name": "commitment-letter.docx", "size_bytes": 63844, … }],
  "entries": [{
    "id": "e260",
    "type": "observation",                    // observation | analysis | calculation | strategy | gap
    "content": "…",
    "source": { "document": "draft-credit-agreement.docx", "section": "…", "evidence": "" },
    "created_by": { "worker_id": "…", "description": "…", "iteration": 0 },
    "confidence": 1.0,
    "status": "active",
    "supports": ["e35"], "contradicts": [], "supersedes": [], "addresses_signals": []
  }],
  "signals": [ … ], "iteration": 12, "total_tokens_used": 1737800
}
```

**blackboard-mcp state** (`.blackboard/<id>/state.json`):

```jsonc
{
  "id": "a1b2c3d4", "task": "…", "iteration": 3,
  "documents": [{ "id": "doc_1", "name": "…", "text": "…", "sections": [], … }],
  "entries": [{
    "id": "e12", "type": "observation", "label": "…", "content": "…",
    "source": { "document": "doc_1", "section": "…", "evidence": "…" },
    "confidence": 0.8, "status": "active", "created_by": "agent", "iteration": 2,
    "supports_entries": [], "contradicts_entries": [], "supersedes_entries": [], "addresses_signals": []
  }]
}
```

Differences the adapter must absorb:

| Field | Swarm snapshot | MCP state |
|---|---|---|
| Link field names | `supports`, `contradicts`, `supersedes` | `supports_entries`, … |
| `created_by` | object | string |
| `source.document` | file name | document ID (`doc_1`); resolve to the name |
| Document text | not included | included in `documents[].text` |
| Iteration | inside `created_by` | on the entry |

**Internal `Board`:**

```ts
interface Board {
  task: string;
  documents: { id: string; name: string; text?: string }[];
  entries: Entry[];
}
interface Entry {
  id: string;                       // as found; may collide
  type: "observation" | "analysis" | "calculation" | "strategy" | "gap";
  content: string;
  source: { document: string | null; section: string | null; evidence: string } | null;
  worker: string; iteration: number;
  confidence: number | null; status: string;
  supports: string[]; contradicts: string[]; supersedes: string[];
}
```

### 1.2 Sources

```ts
type Sources = Record<string /* document name */, string[] /* ordered segments */>;
```

For MCP boards, sources come from `documents[].text` unless `--sources` is given. For swarm
snapshots `--sources` is required.

## 2. Outputs

### 2.1 AssayResult (`schemas/assay-result.schema.json`)

```jsonc
{
  "kasauti_version": "0.1.0",
  "options": { "covGrounded": 0.6, "covWeak": 0.4, "numberWeight": 3 },
  "sources": [{ "name": "draft-credit-agreement.docx", "sha256": "…", "bytes": 137442, "segments": 1476 }],
  "summary": {
    "entries": 2400, "observations": 2044, "source_segments": 2343,
    "observation_verdicts": { "grounded": 1824, "weak": 126, "ungrounded": 77, "unanchored": 11, "misattributed?": 6 },
    "observations_grounded_pct": 89.2,
    "observations_ungrounded": 77,
    "tainted_derived_entries": 5,
    "observations_with_evidence_quote": 52,
    "entries_sharing_an_id": 1939, "unique_ids": 1197,
    "supports_edges": 253, "supports_edges_ambiguous_target": 220,
    "confidence_ge_0_9": 2387
  },
  "entries": [{
    "index": 112, "id": "e260", "uid": "9f1c…",
    "verdict": "ungrounded",
    "coverage": 0.531,
    "anchors": [["draft-credit-agreement.docx", 509], ["draft-credit-agreement.docx", 286]],
    "alternates": [],
    "flags": ["number_absent_from_all_sources:50000"],
    "poison": ["#50000"],
    "tainted_by": []
  }]
}
```

The `summary` block and the `e260` entry above are the real reference output for the flagship
board. Use them as a fixture. Segment 509 of the draft is the true clause ("…an annual
administrative agent fee as set forth in the Fee Letter."), so the report can show the claim and
the real text side by side.

Two optional marks sit beside the verdict and do not change it. The summary counts stay equal to the reference.

| Field | Meaning |
|---|---|
| `heading_only: true` | The observation is filed under a contents-page line of its document, so its text may never have been read (ADR-11). Kept out of the safe context. |
| `unconfirmed: true` | The entry is not an observation, and it states a number or section that is in no source and cannot be computed from its other numbers. The verdict stays, because it may be worked out over several entries. Kept out of the safe context. The gate reports it as a note, or fails on it with `maxUnconfirmed`. |
| `inactive: true` | The entry was superseded or retracted. The gate ignores it (ADR-12). |

Flag strings:

| Flag | Meaning |
|---|---|
| `unknown_document:<name>` | The entry names a document that cannot be matched to any source file |
| `number_absent_from_all_sources:<n,…>` | Number in no source, and not derivable |
| `term_absent_from_all_sources:<Word,…>` | Capitalised word found in no source. Caps the verdict at `weak`. |
| `number_only_in_other_doc:<n,…>` | Number absent from the cited document but present elsewhere |
| `nonexistent_ref:<Kind N>` | Section-style reference found in no source |
| `ref_in_other_doc:<Kind N>` | Reference found only in a different document |

### 2.2 Sidecar (`.blackboard/<id>/kasauti.json`, `schemas/sidecar.schema.json`)

```jsonc
{
  "board_id": "a1b2c3d4",
  "assayed_at": "2026-12-27T10:00:00Z",
  "state_sha256": "…",                    // hash of state.json at assay time
  "sources": [{ "name": "…", "sha256": "…", "segments": [{ "i": 0, "sha256_16": "…" }] }],
  "entries": { "<uid>": { "id": "e12", "verdict": "grounded", "coverage": 0.93,
                          "anchors": [{ "doc": "…", "i": 41, "sha256_16": "…" }] } }
}
```

- `state_sha256` lets a reader see that the board has moved on since the assay.
- Segment hashes let other tools detect a changed source without re-reading it. This is the
  hand-off point to PRs #51 and #52.

### 2.3 Certificate

Markdown and HTML renderings of an `AssayResult` plus source excerpts. Section order is fixed
in `system-design.md` §10.

### 2.4 Benchmark records

`bench/results/track_a.jsonl` — one line per board:

```jsonc
{ "task": "banking-finance/compare-credit-agreement-to-commitment-letter",
  "lab_criteria_passed": 40, "lab_criteria_total": 40,
  "entries": 2400, "observations": 2044,
  "grounded": 1824, "weak": 126, "ungrounded": 77, "unanchored": 11, "misattributed": 6,
  "tainted": 5, "quote_pct": 2.5, "id_collision_pct": 80.8, "seconds": 1.49 }
```

`bench/results/track_b.jsonl` — one line per seeded case:

```jsonc
{ "board": "safe-agreement", "case_id": "num-0042", "kind": "number_swap",
  "entry_index": 71, "original": "…$2,000,000…", "mutated": "…$2,350,000…",
  "expected": "ungrounded", "got": "ungrounded", "correct": true }
```

`track_c.jsonl` in `bench/track_c_followup/results/`, one line per follow-up question, arm and run. The answers are in `bench/track_c_followup/raw/`:

```jsonc
{ "question": "A2", "group": "target", "kind": "absent", "arm": "raw_board", "run": 1, "model": "…", "models_reported": ["…"], "seconds": 8.4,
  "input_tokens": 0, "output_tokens": 0, "invented": [], "board_items": ["50000"], "abstained": false, "label": "invents" }
```

## 3. Golden vectors (`golden/`)

Written by the Python reference; read by the TypeScript tests.

| File | Content |
|---|---|
| `tokens.json` | `[{ "text": "...", "numbers": [...], "words": [...] }]`, at least 60 cases |
| `anchor_<board>.json` | For every entry: anchors, alternates, coverage (3 decimals) |
| `assay_<board>.json` | Full `AssayResult` |
| `sources_<board>.json` | The extracted segments, so the port can be tested without the extractor |

Generating `sources_*.json` requires the LAB documents. They are MIT-licensed, but keep the
golden files small: commit hashes and segment text only for the five example tasks.

## 4. Schema files

| File | Describes |
|---|---|
| `schemas/assay-result.schema.json` | §2.1 |
| `schemas/sidecar.schema.json` | §2.2 |
| `schemas/gate-policy.schema.json` | The gate policy object |
