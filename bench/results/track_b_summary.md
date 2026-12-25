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
| invented_item_numbered | 299/300 = 99.7% (95% interval 98.1% to 99.9%) | ungrounded 299, weak 1 | none set |

## False positives on controls

Every base observation is `grounded` with no edit, so any other verdict on a control is a false positive.

| control | flagged `ungrounded` | any verdict other than `grounded` | verdicts | design target at most 1% `ungrounded` |
|---|---|---|---|---|
| untouched | 0/300 = 0.0% (95% interval 0.0% to 1.3%) | 0/300 = 0.0% (95% interval 0.0% to 1.3%) | grounded 300 | met |
| unit_reformat | 0/300 = 0.0% (95% interval 0.0% to 1.3%) | 34/300 = 11.3% (95% interval 8.2% to 15.4%) | grounded 266, weak 34 | met |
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
| full_to_million | 0/100 = 0.0% (95% interval 0.0% to 3.7%) | grounded 82, weak 18 |
| million_to_full | 0/4 = 0.0% (95% interval 0.0% to 49.0%) | grounded 4 |
| percent_to_bps | 0/193 = 0.0% (95% interval 0.0% to 2.0%) | grounded 177, weak 16 |

## The unit rule was changed after the first run

In the first run (`track_b_first_run.md`) the `unit_reformat` control missed its target: the reference read "425 bps" as 425, 4.25 and 4.25%, and asked for all three. `bare_digits` in `reference/kasauti.py` fixes that. The fix follows from what the notation means and was not fitted to cases, but it was made after seeing them, so the `unit_reformat` line is a regression check and not a held-out result. A later change stopped invented numbers from vouching for each other in the arithmetic exemption; it moved one case of `invented_item_numbered`. The cases are the same frozen file. Cases of this kind that still carry a number flag: 0.

## How much of `light_paraphrase` could fail

In 69 of 300 cases the edit changes only words the tokeniser drops, so the token set is identical and the verdict cannot move. The zero above is evidence only from the other 231 cases, and most of those add a short lead-in rather than reorder clauses.

## Cases per kind

Bases are drawn in seeded order until the cap; "without the mutation" counts those drawn that could not take it.

| kind | cases | bases drawn | without the mutation | what a base needs |
|---|---|---|---|---|
| amount_scale | 132 | 2251 | 2119 | entry has a currency amount or a magnitude word, and ten times it is absent |
| date_shift | 271 | 2251 | 1980 | entry has a year outside an identifier |
| invented_item_numbered | 300 | 300 | 0 | any base |
| invented_item_numberfree | 300 | 300 | 0 | any base |
| light_paraphrase | 300 | 300 | 0 | any base |
| name_swap | 300 | 1417 | 1117 | entry has an organisation name |
| number_swap | 300 | 681 | 381 | entry has a number that is not a year or a label |
| section_shift | 209 | 2251 | 2042 | entry cites a numbered section, article or schedule |
| unit_reformat | 300 | 1986 | 1686 | entry has an amount or rate that can be rewritten |
| unknown_document | 300 | 300 | 0 | any base |
| untouched | 300 | 300 | 0 | any base |
| wrong_document | 300 | 300 | 0 | any base |

## Cases where the new value is derivable from the entry

The generator labels this only for `number_swap`, `amount_scale` and `date_shift`: 1 labelled (date_shift-0102, got `grounded`). They are included in the recall above. `invented_item_numbered` checked absence but not derivability; see the misses below.

## Every recall miss

| case | verdict | new numbers in no source but derivable (exempt) | new numbers present in the cited document |
|---|---|---|---|
| date_shift-0102 | grounded | 1995 | none |
| invented_item_numbered-0288 | weak | 187000, 2034 | 11, 2.4 |

A number is exempt when some sum, difference, product or ratio of two other numbers in the entry, both in a source, is within tolerance of it (`_derivable` in `reference/kasauti.py`). With several numbers in an entry, an invented amount or year can pass this way.

## Limits

The intervals treat cases as independent; the same base texts recur across kinds and many share a template. These are synthetic edits, not samples of how agents actually invent. The detector was not tuned on these cases.
