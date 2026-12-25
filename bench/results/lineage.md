# Lineage of the unsupported observations

Written by `bench/lineage/run.py` from the run snapshots of `dl1683/irys-stateful-swarms` at commit `df4904836f9132288ecc110192798d59ab00f943`.

"Unsupported" is the tool verdict on the final board. Entries are followed by position, because ids are shared; the append-only check compares id, type, content and source at each position in every snapshot.

## Boards

| board | snapshots | append-only violations | unsupported observations | with a conclusion (tool rule) | mentioned by a later non-observation | corrected |
|---|---|---|---|---|---|---|
| credit-agreement | 30 | 0 | 77 | 2 | 5 | 0 |
| safe-agreement | 30 | 0 | 0 | 0 | 0 | 0 |
| sanctions | 30 | 0 | 3 | 0 | 2 | 0 |
| ucc-liens | 30 | 0 | 0 | 0 | 0 | 0 |
| merger-remedies | 30 | 0 | 0 | 0 | 0 | 0 |

"Tool rule": the reference taint relation (the same unsupported number and two shared words, or every support target unsupported). "Mentioned" is a wider string match on a flagged number or unseen name and may be about another subject.

"Corrected" is machine detected: a status other than active in any snapshot, the entry removed or rewritten, or any entry listing its id under `supersedes` or `contradicts`. A correction written only in prose is not detected by this; later mentioning entries that also use negation wording: 0 (listed in `lineage.json`).

## When they appear and how long they last

| board | first snapshot | observations | snapshots survived | still present in 12_final |
|---|---|---|---|---|
| credit-agreement | 1_pre_1 | 76 | 29 of 29 | 76 |
| credit-agreement | 1_post_1 | 1 | 28 of 28 | 1 |
| sanctions | 1_post_1 | 3 | 28 of 28 | 3 |

## Conclusions that repeat them (tool rule)

| board | conclusion index | id | type | first snapshot | repeats observations (index, first snapshot) |
|---|---|---|---|---|---|
| credit-agreement | 2351 | e863 | analysis | 12_post_analysis | 108 (1_pre_1) |
| credit-agreement | 2353 | e865 | analysis | 12_post_analysis | 112 (1_pre_1) |
| credit-agreement | 2363 | e804 | calculation | 12_post_obligations | 108 (1_pre_1) |
| credit-agreement | 2365 | e806 | calculation | 12_post_obligations | 112 (1_pre_1) |
| credit-agreement | 2398 | e823 | analysis | 12_post_obligations | 108 (1_pre_1), 112 (1_pre_1) |

## Stored confidence

Confidence is the one field that changes between snapshots.

| board | confidence when first written | confidence in 12_final | observations |
|---|---|---|---|
| credit-agreement | 1.0 | 0.98 | 2 |
| credit-agreement | 1.0 | 1.0 | 75 |
| sanctions | 0.9 | 0.9 | 1 |
| sanctions | 0.95 | 0.95 | 1 |
| sanctions | 1.0 | 1.0 | 1 |
