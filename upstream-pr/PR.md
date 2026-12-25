# blackboard-mcp: grounding check at write time, and a convergence blocker

## Problem

The server holds the document text but does not compare an entry with it. An observation can state a figure that is not in the cited document, stay `active` at confidence 1.0, and the board still reports converged.

Reproduction on `df49048`, over stdio:

1. `bb_add_document` with `Section 2.9 Agency Fee. The Borrower shall pay the Agent an annual agency fee as set forth in the Fee Letter.`
2. `bb_add_entries` with the observation `The annual agency fee is $50,000`, citing `doc_1`.
3. `bb_mark_read` on `doc_1` (without it the unread document blocks convergence on its own).
4. `bb_convergence` returns converged, and `bb_synthesis` lists the $50,000 under must-include evidence.

With this change, step 4 is blocked on the unsupported entry, and the figure is listed under "Unverified Findings (Do Not Cite)".

## Changes

- New optional entry field `grounding`: `exact`, `unsupported` or `unchecked`, set by `bb_add_entries`.
  - `unsupported`: an observation states a number of two or more digits that the cited document neither contains nor implies. This wins over an exact quote, since a true quote can sit beside a wrong number.
  - `exact`: `source.evidence` is in the document after whitespace normalisation.
  - `unchecked`: everything else, including entries whose cited document has no text on the board.
- Number matching treats `$94 million` and `$94,000,000` as equal (also `4.1 million` / `4,100,000`, `25 bps` / `0.25%`, and a bare `88` in a table headed in millions). `$94 million` does not match `$94 billion`.
- A number computed from two supported numbers in the same entry (sum, difference, product, quotient, percentage) is not flagged. Numbers that are not in the document cannot be operands.
- `bb_convergence` has a new blocker and an `unsupported_observations` list. Superseding the entry clears it.
- `bb_synthesis` has `unverified_findings`. These entries are left out of `must_include_entries`, as disputed entries already are.
- The default rich output shows the same as the JSON output.

No model calls, no new dependencies. State files without the field load and behave as before.

## Tests

- `npm test` on `df49048`: 50 passed, 0 failed.
- `npm test` with this change: 72 passed, 0 failed (22 new checks in `test_workflow.mjs`).
- The new test file run against the `df49048` sources: 18 of the new checks fail.

## Run over the example boards

I ran the new check over observations in the five final example boards under `examples/` that cite a `.docx` file, with the documents converted by pandoc. Observations citing spreadsheets or emails were not checked.

| Board | Checked | `unsupported` |
|---|---|---|
| compare-credit-agreement-to-commitment-letter | 2023 | 84 |
| compare-merger-remedies | 242 | 4 |
| draft-safe-agreement | 107 | 0 |
| extract-lien-and-debt-information | 357 | 0 |
| extract-transaction-entity-details | 302 | 0 |

Not every flag is an invented fact. The four on merger-remedies are comparisons across decisions: in each, a figure or case number is in another document and not in the cited one. I did not review all 84 on the credit-agreement board by hand.

## Limits

- Numbers only. A wrong name, or an invented sentence without a number, is not caught.
- Only observations are flagged. An entry with no source, or one typed `analysis`, is not.
- The check runs once, when the entry is written. A document added later does not re-check it.
- Written-out numbers are not read: "30 days" against "thirty days" is flagged. European separators (`1.500.000`) are not read either.
- A wrong number that happens to equal a sum, product or ratio of two supported numbers in the entry passes. A total of three numbers that is not in the document is flagged.
- A scaled figure passes when its bare number appears anywhere: "$50 million" is not flagged if the document says "50 days".
- Section and clause numbers count as numbers.
- The HTML export and Mermaid diagram do not show the field.
- `claude-plugin/server` is not rebuilt in this PR, so plugin installs change only after `build.sh`.

## Related open pull requests

I applied each of #49, #51, #52, #53, #56, #57 and #60 to `df49048` and then this patch. It applies over #49, #53 and #60. It does not apply over #51, #52, #56 or #57, so whichever merges second needs a rebase. #51 and #52 check entries again when a source changes; this one checks an entry when it is written.

Built for Prove & Build.
