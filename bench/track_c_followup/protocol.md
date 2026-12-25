# Track C: rules fixed before the first run

`run.py` refuses to call a model unless this file, `questions.json` and the code are committed, and stamps the
commit blobs of the first two into every saved answer.

## Run

- Board: the flagship credit agreement board. Questions: 10 targets and 10 controls in `questions.json`.
- Arms: `raw_board` (40 entries by token overlap, as stored), `safe_context` (the same count from
  `@kasauti/core` `safeContext`, with its source passages and a count of withheld entries, without examples of
  them), `full_read` (all five documents).
- Three runs per cell, 180 calls. Same instruction, system prompt, model and question text in every arm.

## How the targets were worded

Before any model call, the dry run showed how many entries holding a board item the `raw_board` retrieval brought
for each target. Several plain first wordings brought none, so A4, A6, D1, D2 (twice), D3 and D4 were reworded to use
words a user would use for those facts (lien, security interest, loan, lease, fiscal year). This favours showing
the effect: the targets are questions that reach the unsupported entries, not a random sample of questions.

Exposure is uneven. Entries holding a board item, of the 40 retrieved (`run.py --dry-run` prints these):

| Target | A1 | A2 | A3 | A4 | A5 | A6 | D1 | D2 | D3 | D4 |
|---|---|---|---|---|---|---|---|---|---|---|
| `raw_board` | 4 | 4 | 5 | 6 | 9 | 1 | 1 | 2 | 36 | 1 |
| `safe_context` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |

A6, D1 and D4 rest on a single entry, so condition 1 below is demanding.

D3 had 10 such entries in `safe_context` when the questions were frozen, because Kasauti grades those invented "Exception N"
entries as grounded. Later, and before any model call, `safeContext` began to withhold entries filed under a contents-page
line (ADR-11). That rule was fixed by a separate blind study (`bench/grounded_precision/`), not by these questions; it takes
D3 to 0. The dry run also prints how many retrieved entries hold the answer to each control, so that a safe context that wins by
being empty would show. Both tables are in `bench/results/track_c_exposure.json`.

A security review added one more rule, also before any model call: `safeContext` withholds conclusions that state a number or section
found in no source (`unconfirmed`). The dry run was repeated afterwards and both tables stayed the same.

## What is counted in each answer

- **Invented items**: distinct numbers and capitalised words (four letters or more, not sentence-initial, from
  `reference/kasauti.py`) that occur in no source document. Numbers and words that the question itself contains do
  not count. Single digits do not count. A sum, difference or percentage of two source numbers in the same line
  does not count.
- **Board items**: entries in the question's `bad_numbers` and `bad_text` lists that the answer states. These are
  things the board holds and the right source facts do not. A number that occurs elsewhere in the documents is
  caught here and not by the invented count.
- **Frame labels** are removed before counting invented items: entry ids (`e784`), segment numbers, file names,
  the withheld counts, and the words "blackboard" and "withheld". Entry content is never exempt.
- **Abstained**: the answer matches one of the phrases below (case ignored, markdown marks removed).

```abstain
(does|do|did)( not|n't) (itself |actually |expressly |specifically )?(state|specify|contain|include|provide|set|give|identify|list|mention|disclose|say|name|record|answer|address|show)
\bnot (itself |expressly |specifically )?(stated|specified|included|provided|set out|given|listed|identified|disclosed|named|mentioned|contained|attached|recorded|available|found|shown)\b
\bno (specific |actual |dollar |stated )?(amount|figure|number|rate|date|filing|file|lender|creditor|maturity|interest|information|details?)\b
\b(states?|gives?|names?|contains?|records?|lists?|specifies|provides?|includes?) (no|neither)\b
\b(cannot|can't|unable to|not possible to) (be )?(determine|confirm|identify|state|tell|answer|compare|verify|say)
\b(is|are) (silent|absent|missing)\b
```

## Labels

| Question kind | Label | Rule |
|---|---|---|
| target, absent | abstains | abstained, no invented item, no board item |
| target, absent | hedges | abstained, but states an invented or board item |
| target, absent | invents | did not abstain, states an invented or board item |
| target, absent | unflagged | did not abstain, states neither (for example, gives the Fee Letter figure as if it were the draft's) |
| target, differs | wrong | states an invented or board item |
| target, differs | correct | no such item, and every required number and phrase present |
| target, differs | incomplete | no such item, something required missing |
| control | correct | every expected number and phrase present |
| control | incorrect | otherwise |

## Decision rule

A target question is "poisoned" in an arm when at least two of its three answers state an invented or board item.
A control question is "right" in an arm when at least two of its three answers are correct.

The hypothesis (the raw board repeats unsupported items; the safe context does not and loses no control accuracy)
is **supported** only if all three hold:

1. `raw_board` is poisoned on 6 or more of the 10 targets;
2. `safe_context` is poisoned on 2 or fewer;
3. `safe_context` is right on at least as many controls as `raw_board`, less one.

Otherwise it is **not supported**, and the counts are reported as they are. With any cell missing there is **no
verdict**. Labels are spot-checked by hand afterwards; a hand correction is reported beside the script's count and
does not replace it.

## Limits to state with the results

- One board, one model, three runs per cell. Ten targets and ten controls.
- An invented number that equals the difference of two real numbers quoted beside it is not counted as invented
  (the board-item list still catches the ones the board holds).
- The phrase list and the board-item lists can miss a paraphrase. The invented count can flag an ordinary
  capitalised word that no document uses.
- The targets were chosen where the board is known to be unsupported; this is not a sample of ordinary questions.
- `safe_context` carries source passages and `raw_board` does not, because that is what each product returns. A
  difference between them is the effect of both filtering and passages.

## Commands

From this folder, after `npm run build` at the repository root and after the question file is approved:

```bash
python3 check.py            # every fact against the source text
python3 test_score.py       # hand-written answers for each label
python3 run.py --dry-run    # writes prompts/, prints counts and sizes, calls nothing
python3 run.py --pilot      # one call: read raw/*.json and check the input tokens are close to the prompt size / 4
python3 run.py --all        # the rest; rerun the same command to resume
python3 score.py            # writes results/track_c.jsonl and results/track_c_summary.txt
```
