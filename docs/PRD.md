# Product Requirements Document — Kasauti v0.1

| | |
|---|---|
| Owner | You (solo) |
| Status | Ready to build |
| Target | Hackathon submission by 31 Dec 2026 (confirm the real deadline on day 1) |
| Licence | MIT |

## 1. Problem

Stateful agents save what they learn and reuse it. The saved state is treated as true.

In the sponsor's stack every verification step runs downstream of the blackboard: it checks that
board facts reach the deliverable. No step checks that board facts came from the documents.

Evidence, from the sponsor's own published flagship example (details in
`01_research/04_findings-evidence.md`):
- 77 observations cite numbers or sections that appear in no source document.
- On a second published board, three observations cite documents that are not in the task at all.
- They carry confidence 0.98–1.0.
- Five conclusions were built on them, including two phantom findings worth $700,000 and $5,875,000.
- The scored deliverable was clean, so the benchmark saw nothing.

**The risk grows with statefulness.** A stateless run throws its scratch work away. A stateful
one answers the next question from it.

## 2. Who it is for

| User | Situation | What they need |
|---|---|---|
| **Maintainer of a stateful agent framework** (first: Irys Stateful Swarms) | Ships boards and claims they are grounded. | A cheap, deterministic check to run in CI and on published artefacts. A number to report. |
| **Developer using blackboard-mcp in Claude Code or Codex** | Lets an agent build memory over days. | To know which remembered facts are safe to reuse, without reading everything again. |
| **Legal or compliance engineer** deploying agents on contracts and regulations | Must sign off on AI work product. | A certificate: which facts are tied to which clause, and which are not. |
| **Researcher or benchmark author** | Evaluates agents by final answers. | A measure of state hygiene that final-answer rubrics miss. |

Not for (in v0.1): end consumers; non-English documents; scanned PDFs without a text layer.

## 3. Goals and non-goals

**Goals**
1. Tell, for every observation on a board, whether its content is supported by the document it cites.
2. Do it with zero model calls, in seconds, offline.
3. Show which conclusions depend on unsupported facts.
4. Stop unsupported and tainted entries from being reused silently.
5. Publish a benchmark that measures state hygiene on the sponsor's public boards.

**Non-goals**
- Detecting that a source has changed. PRs #51 and #52 do that. Kasauti supplies anchors they can use.
- Judging whether an *analysis* is legally correct.
- Replacing human review. Kasauti shrinks what must be reviewed.
- Improving LAB scores. We will not claim that.

## 4. Product principles

1. **Deterministic first.** A strong flag must be reproducible byte for byte and explainable in one line.
2. **Conservative.** A strong flag means the fact is absent from every source. Anything softer goes to a review queue with a different label.
3. **Never edit the user's state.** Kasauti writes its verdicts beside the board, not into it, unless asked.
4. **Works beside everything.** Stock blackboard-mcp, every open fork, and Python swarm boards.
5. **Show the evidence.** Every verdict links to the exact passage, or says plainly that none exists.

## 5. Scope

### P0 — must ship

| ID | Feature | Acceptance |
|---|---|---|
| F1 | **Assay.** Anchor each entry; run hard-fact checks; give a verdict. | Reproduces the reference results on the five boards exactly (see `04_execution/test-plan.md`). 2,400 entries in under 3 s. |
| F2 | **Trace.** Mark derived entries that restate an unsupported value or rest only on unsupported entries. | Finds e863, e865, e804, e806, e823 on the flagship board. |
| F3 | **Certificate.** A JSON and Markdown report: counts, the flagged list, the trace, source excerpts. | One command produces it. A stranger can follow it. |
| F4 | **Interactive report.** A single self-contained HTML file. | Opens offline. Shows flagged entries beside source text. Shows the contamination path. |
| F5 | **CLI.** `kasauti assay`, `kasauti report`, `kasauti gate`. | Exit code 1 from `gate` when unsupported entries exceed a threshold. Usable in CI. |
| F6 | **MCP companion server.** Tools to assay a board, list flagged entries, get a safe context, and write verdicts back as tags. | Works in Claude Code beside stock blackboard-mcp against the same `.blackboard/` store. |
| F7 | **State Hygiene Benchmark, track A.** Run F1–F2 over the sponsor's published boards. | At minimum the five example boards; target every board in the v2.0 release that has a matching task. |
| F8 | **Source extraction.** `.docx`, `.xlsx`, `.eml`, `.txt`, `.md`, text-layer `.pdf`. | Raw-XML cross-check passes on the flagship task. |

### P1 — should ship

| ID | Feature | Acceptance |
|---|---|---|
| F9 | **Seeded-fabrication benchmark (track B).** Inject known fabrications into grounded observations; measure detection. | Recall ≥ 95% on number, date, amount and section-reference fabrications. False-positive rate ≤ 1% on untouched observations. |
| F10 | **Poisoned follow-up eval (track C).** Ask questions that target unsupported state; answer from the board with and without the gate. | Reported honestly whatever the result. |
| F11 | **Absent-content probe.** Manual protocol comparing the Irys app, ChatGPT, Claude and Gemini on documents that reference missing schedules. | Ten traps, scored deterministically. |
| F12 | **Upstream PR.** Optional `grounding` field at write time and a convergence blocker. | Under 400 changed lines. All existing checks pass. |

### P2 — stretch

| ID | Feature |
|---|---|
| F13 | Adapters that export Kasauti anchors as evidence quotes for PR #51 and as witnesses for PR #52. |
| F14 | Citation checker for agent answers that cite `file:line` (the request in Stateful Codex #40). |
| F15 | Contradiction candidates: two observations anchored to the same passage with different values. |
| F16 | India track for F11. |

## 6. Key user flows

**Flow 1 — audit a published board (maintainer, researcher)**
```
kasauti assay examples/<task>/swarm/blackboard_iter_12_final.json \
        --sources path/to/task/documents --report out/
```
Output: verdict counts, the flagged list, an HTML report. Under five seconds.

**Flow 2 — gate in CI (maintainer)**
```
kasauti gate board.json --sources docs/ --max-ungrounded 0
```
Fails the build if any observation is unsupported.

**Flow 3 — inside Claude Code (developer)**
1. The agent has built a board with blackboard-mcp.
2. Before synthesis the agent calls `ks_assay`.
3. The tool returns: 1,824 grounded, 126 weak, 77 unsupported, 5 tainted, with the list.
4. The agent calls `ks_safe_context` to get only grounded entries for the answer, and reports the rest as unverified. Weak entries are excluded by default.

**Flow 4 — read the report (anyone)**
Open the HTML. See the board as a graph. Unsupported nodes are marked. Click one: the claim is
on the left, the nearest source passage on the right, and the reason it failed. Click "trace" to
see which conclusions inherit the problem.

## 7. Verdict vocabulary (user-facing)

| Verdict | Meaning | Action |
|---|---|---|
| **Grounded** | Anchored to a passage; every checked number and reference is in the cited document; no capitalised term that is missing from all sources. | Safe to reuse. |
| **Weak** | Partly anchored, or anchored but containing a capitalised term found in no source. | Treat as unverified. Review if it matters. |
| **Unanchored** | No passage found. No hard fact to check. | Review. |
| **Possibly misattributed** | A number appears only in a different document. | Review; often a wrong citation. |
| **Unsupported** | The observation cites a document that is not among the sources, or states a number or section reference that appears in no source document. | Do not reuse. |
| **Tainted** | A derived entry restating an unsupported value, or resting only on unsupported entries. | Do not reuse. |
| **No document** | The entry cites no known document. | Out of scope for the check. |

In code these are `grounded`, `weak`, `unanchored`, `misattributed?`, `ungrounded`, `tainted`,
`no_document`.

## 8. Success metrics

**Product (by submission)**

| Metric | Target |
|---|---|
| TypeScript port matches the Python reference on the five boards | 100% of verdicts |
| Assay time, 2,400 entries | < 3 s |
| Boards assayed in the public benchmark | ≥ 5 (floor); ≥ 500 (target) |
| Track B recall / false-positive rate | ≥ 95% / ≤ 1% |
| Setup time for a new user | < 2 minutes, one command |

**Traction (by submission)**

| Metric | Floor | Target |
|---|---|---|
| Maintainer has seen the finding | Email sent | Reply or acknowledgement |
| Upstream PR | Opened | Reviewed |
| GitHub stars | 25 | 150 |
| npm installs | 50 | 500 |
| Other entrants engaged | 1 reply | 3 collaborations noted publicly |
| Article views | 500 | 5,000 |

## 9. Risks

See `04_execution/risk-register.md`.

## 10. Open questions

1. Does the v2.0 release include per-task final boards with stable names? (Decides benchmark size.)
2. Does the submission form ask for a video, and how long?
3. Will the maintainer want the finding held until the README is fixed?
