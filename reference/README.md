# Reference implementation

The Python files here are the executable specification of Kasauti. `packages/core` must reproduce
their output exactly; the golden vectors in `golden/` are generated from them. Where
`docs/architecture/system-design.md` and these files disagree, the files win.

Dependencies: Python 3 standard library for `kasauti.py`; the extractor and the example runners need
`python-docx` and `openpyxl`.

## Files

| File | What it does | Run |
|---|---|---|
| `kasauti.py` | The verifier. `assay(board, docs)` gives per-entry verdicts, the taint trace and a summary. Zero model calls. | `python3 reference/kasauti.py <docs.json> <board.json> [out.json]` |
| `extract.py` | Turns a folder of `.docx`, `.xlsx` and `.eml` files into segment lists. | `python3 reference/extract.py <dir> <out.json>` |
| `run_examples.py` | Audits the five example boards and writes one result file per board. | `python3 reference/run_examples.py <irys checkout> <harvey-labs checkout> <out dir>` |
| `quote_audit.py` | Counts how many observations carry an evidence quote, and how many quotes appear in the cited document. | `python3 reference/quote_audit.py <irys checkout> <harvey-labs checkout> <out.json>` |
| `revision_sim.py` | Simulates one-clause source revisions and compares span-level anchors with document-level provenance. | `python3 reference/revision_sim.py <irys checkout> <harvey-labs checkout> <out.json>` |
| `make_golden.py` | Writes the golden vectors in `golden/` from the reference. | `python3 reference/make_golden.py <irys checkout> <harvey-labs checkout> golden` |

To reproduce the published results, run `bash scripts/repro.sh`. It fetches the public inputs into `_work/`,
runs `run_examples.py`, `quote_audit.py` and `revision_sim.py`, and writes to `bench/results/reference/`.
`GOLDEN=1 bash scripts/repro.sh` also runs `make_golden.py`. Use that only after a deliberate change to the
reference, because it rewrites files that are otherwise read-only.

## Changes after import

The reference was imported from the planning package unchanged, then one line of `_fmt` was changed in commit
`80741d2`. The original truncated scaled amounts with `int()`. Because `4.1 * 1e6` is `4099999.9999999995`,
that made "$4.1 million" differ from "$4,100,000". The line now uses `round()`, so both forms give the same
canonical number. No golden value changed.

The second change is `bare_digits`. `numbers()` reads "175 bps" as 175, 1.75 and 1.75%, and the check then asked for every one
of them, so restating a rate of 1.75% in basis points was reported as unsupported. The same happened to "$485 million" when the source
said $485,000,000. Now the bare digits need no source of their own when the scaled value is in a source. The rule applies to
observations only, because flags on other entries never decide a verdict. The defect was found by the `unit_reformat` control of
benchmark Track B, so that control's later result is not held out. No golden value changed.

Two smaller changes came from the unit tests. "2bn" is now read as two billion, as the design says. "Section 6.1" in an observation no longer passes
because the document has a Section 6.14. No golden value changed.

The last change closes a gap in the arithmetic exemption. "Fees of 30 and 70 total 100" passed against a document with none of those numbers,
because each could be computed from the other two. In an observation, the numbers a figure is computed from must now come from a source or be
computed themselves. The gap was found while writing the upstream patch. No golden value changed.

Four more changes followed a security review. No golden value changed.

- A cited name matches part of a file name by whole words only, and "Side Letter No. 7" no longer matches `letter.txt`.
- Taint passes on. A conclusion that rests on a tainted conclusion is tainted too, and names the first unsupported observation in that chain as its cause.
- "Cr", "lac", "lacs", "mn", "tn" and "trillion" are read as scales.
- ".75%" is read as 0.75%.
