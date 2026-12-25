# Track B: seeded fabrications

Written by `bench/track_b_seeded/run.py` from the frozen `cases.jsonl`, which was committed before the runner was written.

Base set: 2251 distinct observation texts, from 2294 `grounded` observations with coverage of at least 0.8. Seed 20261225, at most 300 cases per kind; a kind with fewer is one where the base set does not allow more.

## Circularity warning

The mutations change exactly the features the detector reads, so high recall on `number_swap` and the other absent-value kinds is nearly guaranteed. The generator also uses the detector's own tokeniser to make sure a new value is absent. The informative numbers are the controls, `wrong_document` and number-free `invented_item`.

## Recall on fabrications (verdict `ungrounded`)

| kind | recall | verdicts | design target at least 95% |
|---|---|---|---|
| number_swap | 300/300 = 100.0% (95% interval 98.7% to 100.0%) | ungrounded 300 | met |
| amount_scale | 132/132 = 100.0% (95% interval 97.2% to 100.0%) | ungrounded 132 | met |
| date_shift | 270/271 = 99.6% (95% interval 97.9% to 99.9%) | grounded 1, ungrounded 270 | met |
| section_shift | 209/209 = 100.0% (95% interval 98.2% to 100.0%) | ungrounded 209 | met |
| unknown_document | 300/300 = 100.0% (95% interval 98.7% to 100.0%) | ungrounded 300 | met |
| invented_item_numbered | 298/300 = 99.3% (95% interval 97.6% to 99.8%) | unanchored 1, ungrounded 298, weak 1 | none set |

## False positives on controls

Every base observation is `grounded` with no edit, so any other verdict on a control is a false positive.

| control | flagged `ungrounded` | any verdict other than `grounded` | verdicts | design target at most 1% `ungrounded` |
|---|---|---|---|---|
| untouched | 0/300 = 0.0% (95% interval 0.0% to 1.3%) | 0/300 = 0.0% (95% interval 0.0% to 1.3%) | grounded 300 | met |
| unit_reformat | 147/300 = 49.0% (95% interval 43.4% to 54.6%) | 177/300 = 59.0% (95% interval 53.4% to 64.4%) | grounded 123, misattributed? 29, ungrounded 147, weak 1 | not met |
| light_paraphrase | 0/300 = 0.0% (95% interval 0.0% to 1.3%) | 0/300 = 0.0% (95% interval 0.0% to 1.3%) | grounded 300 | met |

`untouched` re-runs a deterministic function on an input already known to be `grounded`, so its zero is a check of the runner, not evidence about the detector.

## What strong flags miss: number-free invented sentences

Falls out of `grounded`: 300/300 = 100.0% (95% interval 98.7% to 100.0%). Flagged `ungrounded`: 0/300 = 0.0% (95% interval 0.0% to 1.3%). Verdicts: unanchored 42, weak 258. The sentence is appended to a supported observation and uses two invented capitalised names; a sentence with no new names was not tested.

## Attribution and names

`wrong_document` (cite another real document of the task). Verdict changed away from `grounded`: 207/300 = 69.0% (95% interval 63.6% to 74.0%). Changed or lower coverage: 269/300 = 89.7% (95% interval 85.7% to 92.6%). Coverage alone is not a verdict a user sees.

| the other document | changed or lower coverage | verdicts |
|---|---|---|
| also contains every number of the entry | 46/65 = 70.8% (95% interval 58.8% to 80.4%) | grounded 52, unanchored 4, weak 9 |
| lacks at least one number | 94/94 = 100.0% (95% interval 96.1% to 100.0%) | misattributed? 94 |
| entry has no number to check | 129/141 = 91.5% (95% interval 85.7% to 95.1%) | grounded 41, unanchored 73, weak 27 |

Verdict changed, by group: all numbers present 13/65; a number missing 94/94; no numbers 100/141.

`name_swap` (an organisation name replaced by an invented one). Falls out of `grounded`: 181/300 = 60.3% (95% interval 54.7% to 65.7%).

| where the name stands | falls out of `grounded` | verdicts |
|---|---|---|
| at least once inside a sentence | 181/181 = 100.0% (95% interval 97.9% to 100.0%) | weak 181 |
| only at the start of a sentence | 0/119 = 0.0% (95% interval 0.0% to 3.1%) | grounded 119 |

## `unit_reformat` by direction

| direction | flagged `ungrounded` | verdicts |
|---|---|---|
| bps_to_percent | 0/3 = 0.0% (95% interval 0.0% to 56.1%) | grounded 3 |
| full_to_million | 21/100 = 21.0% (95% interval 14.2% to 30.0%) | grounded 64, misattributed? 15, ungrounded 21 |
| million_to_full | 0/4 = 0.0% (95% interval 0.0% to 49.0%) | grounded 4 |
| percent_to_bps | 126/193 = 65.3% (95% interval 58.3% to 71.6%) | grounded 52, misattributed? 14, ungrounded 126, weak 1 |

## Cases where the new value is derivable from the entry

1 cases are labelled derivable: date_shift-0102 (grounded). They are included in the recall above.

## Limits

The intervals treat cases as independent; the same base texts recur across kinds and many share a template. These are synthetic edits, not samples of how agents actually invent. The detector was not tuned on these cases.
