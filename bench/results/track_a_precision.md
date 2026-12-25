# Precision of the unsupported verdicts (machine check)

Written by `bench/track_a_hygiene/precision.py`. All 80 unsupported observations were checked, not a sample, by searching 36 raw source files with code that shares no extraction with the tool. This is a machine check, not a human label.

## Result

| measure | value |
|---|---|
| observations where at least one flagged value is in no source file | 80/80 = 100.0% (95% interval 95.4% to 100.0%) |
| observations where every flagged value is in no source file | 80/80 = 100.0% (95% interval 95.4% to 100.0%) |
| positive control: distinct literals from grounded observations found in their cited file | 1149/1159 |

The intervals treat the observations as independent. They are not: most come from one reader and sit in a few templated families (see `track_a_summary.md`), so the real uncertainty is wider.

An earlier run of this check reported one fewer observation with every value absent: the word form "three hundred fifty" matched inside "three hundred fifty million". The matcher was fixed and the check re-run; the other result is unchanged.

## Values

| value kind | verdict | count |
|---|---|---|
| Section | absent | 47 |
| document | no_such_file | 3 |
| number | absent | 86 |

A `found` value is a hit anywhere in any source file, including unrelated uses of the same digits; read the `hits` column.

## Observations with a flagged value that was found

| board | index | value | hits |
|---|---|---|---|

## Positive control misses

| board | file | literal |
|---|---|---|
| sanctions | commercial-invoice-draft.docx | 198.765 |
| sanctions | commercial-invoice-draft.docx | 432 |
| sanctions | kyc-crestmoor-trading.docx | 198.765 |
| sanctions | kyc-crestmoor-trading.docx | 432 |
| sanctions | lc-application-transaction-request.docx | 198.765 |
| sanctions | lc-application-transaction-request.docx | 432 |
| sanctions | sentinel-screening-results.docx | 198.765 |
| sanctions | sentinel-screening-results.docx | 432 |
| merger-remedies | so-executive-summary-m11247.docx | 22.10 |
| merger-remedies | so-executive-summary-m11247.docx | 2008, |

The listed literals are pieces of a dotted identifier or a dotted date in the file. The tool reads each piece as a number; this search refuses to match inside a longer digit string.

## What this method cannot see

- Numbering that a word processor generates (list numbers, auto-numbered headings) is not stored as text.
- Text inside images, charts drawn as pictures, or embedded binary objects.
- Values that a reader would compute or infer (a sum, a date plus a term, "half of").
- Written forms outside the variant list, including other languages and dates written as numbers.
- A value that is present but attached to a different subject counts as found; a right value used wrongly is not an error here.
- For a cited document that is not among the files, the check is only that no file has that name. A name such as "A / B" may describe two real files, which a reader might accept as a citation.
