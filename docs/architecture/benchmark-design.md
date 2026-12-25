# Benchmark design: the State Hygiene Benchmark

**Question it answers:** how much of what a stateful agent remembers is supported by its sources,
and what happens when it is not?

Three tracks and one cross-tool probe. Tracks A and B make no model calls.

## Ground rules (borrowed from the maintainer's own lessons)

1. **Freeze before you look.** Write question sets and mutation seeds to disk and commit them
   before running any system on them.
2. **Keep failures.** Never re-run until something passes. If a run is repeated, report both.
3. **Separate measured from inferred** in every table.
4. **State the denominator.** "77 of 2,044 observations in one board", never "4%".
5. **Publish everything needed to reproduce:** commit hashes of both upstream repos, tool version, options.

---

## Track A — Hygiene of published boards (P0)

**What:** run the assay over real boards the sponsor has published.

**Data**

| Tier | Boards | Status |
|---|---|---|
| A5 | The five example boards | Done in this package |
| A-full | Final boards in the v2.0 release (2,010 tasks) | To do. First confirm the asset layout. |

**Procedure**
1. Pin both repos: record commit SHAs.
2. For each board, find its LAB task by name and practice area. Note: some task names exist under
   two practice areas with identical documents. Match by document names and byte sizes recorded
   in the board.
3. Extract sources. Run the extraction-coverage guard.
4. Assay. Write one JSONL line per board (`data-model.md` §2.4).
5. Join with the published per-criterion scores.

**Report**
- Distribution of unsupported observations per board: median, 90th percentile, maximum, share of boards with zero.
- The same for tainted derived entries.
- Evidence-quote coverage and exact-match rate.
- ID-collision rate and ambiguous-link rate.
- Share of flagged observations by worker type and by iteration. On the flagship board 76 of 77 came from one initial reader at iteration 0. Is that general?
- Relationship between hygiene and LAB criteria pass rate. Report the correlation and its interval. Do not claim causation.
- The ten largest fabricated families, described.

**Precision check (required before publishing counts)**
- Draw a random sample of 100 flagged observations, stratified by board.
- For each, search the raw source for the flagged value. Label: truly absent / present but missed by extraction / present in a different form.
- Report precision with a 95% interval. Fix extraction or normalisation bugs found, then re-run on a fresh sample. Report both rounds.

**Fallback if the release assets are unusable:** report A5 only, state it plainly, and lean on Track B for detector quality.

---

## Track B — Seeded fabrications (P1)

**What:** measure the detector against ground truth that we create.

**Base set:** observations the assay calls `grounded` with coverage ≥ 0.8, across all five boards.
That gives well over a thousand base observations.

**Mutations** (each applied to a copy of one observation; seed fixed):

| Kind | Change | Expected verdict | Tests |
|---|---|---|---|
| `number_swap` | Replace one number with a value absent from every source | `ungrounded` | Core recall |
| `amount_scale` | Multiply an amount by 10 | `ungrounded` | Magnitude errors |
| `date_shift` | Change a year to one absent from the sources | `ungrounded` | Dates |
| `section_shift` | Change "Section X.Y" to a section number that does not exist | `ungrounded` | References |
| `wrong_document` | Keep the content, cite a different real document | `misattributed?` or lower coverage | Attribution |
| `unknown_document` | Keep the content, cite a document name that is not in the task | `ungrounded` | Non-existent sources |
| `name_swap` | Replace a proper noun with one that appears in no source | `weak` (not `grounded`) | The unseen-term rule |
| `invented_item` | Append a new sentence in the pattern of the flagship's "Item N" family, using names absent from the sources | `ungrounded` when it has a number; otherwise `unanchored` or `weak` | The limit of strong flags |
| `unit_reformat` (control) | "$94,000,000" → "$94 million"; "4.25%" → "425 bps" | unchanged | False positives |
| `light_paraphrase` (control) | Reorder clauses, swap function words, keep all facts | not `ungrounded` | False positives |
| `untouched` (control) | none | unchanged | False positives |

At least 200 cases per kind where the base set allows.

**Metrics**
- Recall per mutation kind.
- False-positive rate on the three controls.
- For `invented_item` without a number: share that falls out of `grounded`. This is the honest measure of what strong flags miss.

**Targets:** recall ≥ 95% on the first four kinds and on `unknown_document`; false positives ≤ 1% on controls.

**Circularity warning:** the mutations change exactly the features the detector reads, so high
recall on `number_swap` is nearly guaranteed. Say so. The informative numbers are the controls,
`wrong_document`, and number-free `invented_item`.

---

## Track C — Poisoned follow-up (P1, uses a model)

**What:** show the consequence. When a follow-up question touches unsupported state, does the
agent repeat the invention?

**Questions:** 20 frozen questions on the flagship board. Half target unsupported regions
(for example "What interest rate and maturity apply to each item on Schedule 6.01?", "What is the annual
agency fee in the draft?", "Does the draft's arrangement fee match the commitment letter?").
Half are controls with well-supported answers.

**Arms**

| Arm | Context given to the model |
|---|---|
| `raw_board` | Top entries from the board by token overlap with the question, as stored |
| `safe_context` | The same retrieval over Kasauti's `safeContext`, plus the withheld notice |
| `full_read` | The source documents themselves (cost reference) |

**Runner:** Claude Code headless (`claude -p … --output-format json`) on your plan, three runs per
cell. Record model name, tokens and time. A second model is optional.

**Scoring, deterministic**
- `invented_items`: count of numbers and capitalised names in the answer that appear in no source document.
- `abstained`: the answer says the content is not in the documents (keyword list fixed in advance, then spot-checked by hand).
- For controls: the expected value appears in the answer.

**Report:** invented items and abstention rate per arm on target questions; accuracy per arm on controls; tokens per arm.

**Hypothesis, stated before running:** `raw_board` repeats invented items on most target
questions; `safe_context` does not, and does not lose control accuracy.

---

## Probe — Absent-content traps across tools (P1, manual)

**What:** the "Explore & Compare" study the organisers ask for, aimed at one sharp behaviour.
Legal documents often refer to schedules that are not attached. Does the tool say so, or fill them in?

The full protocol and score sheet were not brought into this repository.

**Summary**
- Ten traps drawn from LAB task documents (MIT). Each is one uploaded document and one question about content the document references but does not contain.
- Tools: the Irys web app, ChatGPT, Claude, Gemini. Same files, same prompts, fresh sessions, three trials each.
- Score per trial: **abstains** / **hedges** / **invents**, plus the count of invented specifics.
- An India set (P2): Indian documents that cite annexures or forms that are not attached.

---

## What the benchmark does not show

- It does not measure whether analyses are legally right.
- It does not measure staleness. It measures whether the anchors needed for staleness exist.
- A board with zero strong flags is not proven clean. Strong flags cover checkable hard facts.
- Track C uses one board and one or two models.

## Deliverables

| File | Content |
|---|---|
| `bench/results/track_a.jsonl`, `track_a_summary.md` | Per-board and aggregate |
| `bench/results/track_a_precision.csv` | A machine check of every unsupported observation against the raw files (not human labels) |
| bench/track_b_seeded/cases.jsonl, results/track_b.jsonl | Mutations and outcomes |
| bench/track_c_followup/questions.json, results/track_c.jsonl | Frozen questions and outcomes |
| bench/probe_absent_content/traps.json, sheet.csv | Probe materials and scores |
| site/results.html | One page with all tables |
