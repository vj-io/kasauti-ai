# CLI and MCP contracts

## 1. CLI

Binary name: `kasauti`. All commands are offline and make no model calls.

### `kasauti assay <board> [options]`

| Option | Default | Meaning |
|---|---|---|
| `--sources <dir>` | — | Directory of source files. Required for swarm snapshots. Optional for MCP state (falls back to embedded document text). |
| `--out <file>` | stdout summary only | Write the full `AssayResult` JSON |
| `--report <dir>` | — | Also write `certificate.md` and `report.html` |
| `--no-source-text` | off | Leave source excerpts out of reports |
| `--format swarm\|mcp\|auto` | `auto` | Board format |
| `--verbose` | off | Stage timings |

Exit code: 0 on success regardless of findings. Use `gate` for pass/fail.

Sample output:

```
Kasauti 0.1.0 — assay
board      blackboard_iter_12_final.json  (2,400 entries, 2,044 observations)
sources    5 documents, 2,343 segments
time       1.5 s, 0 model calls

observations
  grounded          1,824   89.2%
  weak                126
  unanchored           11
  misattributed?        6
  UNSUPPORTED          77   ← a cited document, number or section reference found in no source
derived entries
  TAINTED               5   ← restate an unsupported value

hygiene
  evidence quotes     52 / 2,044 observations
  shared IDs       1,939 / 2,400 entries
  ambiguous links    220 / 253
  bare headings    1,200 / 2,044 observations   ← filed under a contents-page line; the text may not have been read

report: out/report.html
```

### `kasauti gate <board> [options]`

Same inputs as `assay`, plus:

| Option | Default |
|---|---|
| `--max-ungrounded <n>` | 0 |
| `--max-tainted <n>` | 0 |
| `--max-unconfirmed <n>` | no limit, reported as a note |
| `--min-grounded-pct <p>` | none |
| `--fail-on-id-collision` | off |
| `--policy <file>` | — (JSON matching `gate-policy.schema.json`) |

Exit code: 0 pass, 1 fail, 2 usage or input error. Prints one line per violated rule.

### `kasauti report <assay.json> <board> --sources <dir> --out <dir>`

Render a certificate and HTML report from an existing result. The result is recomputed first; on any difference nothing is written and the exit code is 1.

### `kasauti anchors <board> --sources <dir> --export <quotes|witness|sidecar>`

(P2) Export anchors:
- `sidecar` — write `kasauti.json` beside an MCP board.
- `quotes` — emit, per entry, the anchored passage as an evidence quote (input for PR #51's matcher).
- `witness` — emit, per entry, document name and line range (input for PR #52's `bb_witness`).

### `kasauti cite-check <answer.md> --root <dir>`

(P2) Find `path:line` citations in a text and test each against the file tree: exact, near miss
(within ±10 lines, located by content), or wrong. Answers the request in Stateful Codex #40.

## 2. MCP server

Package: `kasauti-mcp`. Transport: stdio. It reads the same `.blackboard/` directory as
`@iqidis/blackboard-mcp` (honouring `CLAUDE_PROJECT_DIR`, then the working directory) and writes
only `kasauti.json` sidecars.

Server instructions (shown to the agent):

> Kasauti verifies blackboard entries against their source documents with no model calls.
> Call `ks_assay` after you finish recording findings and before you synthesise an answer.
> Build answers from `ks_safe_context`. Report anything listed under `withheld` as unverified.
> Never delete flagged entries yourself; let the user decide.

### Tools

#### `ks_assay`

| Input | Type | Notes |
|---|---|---|
| `blackboard_id` | string | Required |
| `sources_dir` | string, optional | If absent, use document text stored on the board |
| `write_sidecar` | boolean, default true | |

Returns:

```jsonc
{
  "summary": { /* AssayResult.summary */ },
  "flagged": [ { "id": "e260", "uid": "…", "verdict": "ungrounded",
                 "flags": ["number_absent_from_all_sources:50000"],
                 "content": "…", "nearest_source": { "document": "…", "segment": 509, "text": "…" } } ],
  "flagged_truncated": false,
  "next_steps": ["Call ks_safe_context before synthesis.", "Review 77 unsupported observations."]
}
```

Cap `flagged` at 50 items and set `flagged_truncated`.

#### `ks_flagged`

Paged list of flagged entries.
Inputs: `blackboard_id`, `verdict` (optional filter), `offset`, `limit` (max 100).

#### `ks_explain`

Inputs: `blackboard_id`, `entry` (id or uid).
Returns the entry, its verdict, each flag in plain words, its anchors with source text, and, for
a tainted entry, the observations that tainted it. If an ID is shared, return every entry with
that ID and say so.

#### `ks_safe_context`

Inputs: `blackboard_id`, `query` (optional), `max_entries` (default 60), `include_weak` (default **false**).
Returns grounded entries (and weak ones only when asked), ranked by token overlap with `query` when given,
each with its anchored passage. Entries filed under a contents-page line (`heading_only`, see ADR-11) and retired entries (`inactive`) are withheld. Also returns:

```jsonc
"withheld": { "ungrounded": 77, "tainted": 5, "weak": 126, "unanchored": 11, "misattributed?": 6, "heading_only": …, "examples": [ … up to 5 … ] }
```

#### `ks_gate`

Inputs: `blackboard_id`, policy fields. Returns `{ "pass": false, "violations": [ … ] }`.

#### `ks_tag` (opt-in)

Inputs: `blackboard_id`, `confirm: true`.
Appends a `kasauti:<verdict>` tag to each entry in `state.json`. This is the only tool that
modifies the board. It must refuse without `confirm: true`. It must write atomically (temp file,
then rename) and must not run if `state.json` changed since the assay.

### Errors

Return a normal tool result with `"error": "<message>"` and `isError: true`. Messages must say
what to do next. Examples:
- `Blackboard not found: a1b2c3d4. Call bb_list to see available boards.`
- `No source text. Pass sources_dir, or register documents with bb_add_document.`
- `sources_dir is outside the project directory.`

## 3. Library API

```ts
import { assay, gate, safeContext, toCertificate } from "@kasauti/core";
import { fromSwarmSnapshot, fromMcpState } from "@kasauti/core/adapters";

const board   = fromSwarmSnapshot(JSON.parse(text));
const result  = assay(board, sources);            // sources: Record<string, string[]>
const verdict = gate(result, { maxUngrounded: 0 });
```

All functions are synchronous and pure.

## 4. Proposed upstream change (small PR)

Goal: let blackboard-mcp record grounding at write time, without adding Kasauti as a dependency.

| Change | Detail |
|---|---|
| New optional entry field | `grounding?: "exact" \| "unsupported" \| "unchecked"` |
| In `bb_add_entries` | If the cited document's text is on the board: `exact` when `source.evidence` occurs verbatim after whitespace normalisation; `unsupported` when a number of two or more digits in an **observation** occurs nowhere in that document; else `unchecked`. No anchoring in the PR. |
| In `bb_convergence` | Add a blocker listing `unsupported` observations |
| In `bb_synthesis` | Add a short "unverified findings" section |
| Tests | New checks in the existing stdio test style; existing 50 stay green |
| Size | Target under 400 changed lines. Built as `upstream-pr/grounding-field.patch`: four source files and one test file |

Keep the PR deliberately small. The maintainer has 14 open PRs, several above 3,000 lines.

## 5. Compatibility

| Environment | Requirement |
|---|---|
| Node | ≥ 18 |
| blackboard-mcp | 0.2.x state format |
| Forks (#51, #52, #56) | Extra fields are ignored by the adapter |
| Python swarm snapshots | Any `blackboard_iter_*.json` or `blackboard_final.json` with `entries` |
| OS | macOS, Linux, Windows (CRLF-safe) |
