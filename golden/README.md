# Golden vectors

Expected outputs and inputs for the TypeScript port in `packages/core`. The tests in
`packages/core/test/golden.test.mjs` compare the port against these files and must match them exactly.

This directory is read-only. If a golden value looks wrong, stop and raise it; do not edit the file or loosen
the comparison. The files are regenerated only by `GOLDEN=1 bash scripts/repro.sh` after a deliberate change
to `reference/`.

Five boards, one per example, each named by its LAB task: `credit-agreement`, `merger-remedies`,
`safe-agreement`, `sanctions` and `ucc-liens`.

| File pattern | Holds | Made from |
|---|---|---|
| `board_<name>.json` | The entries of one board: only the fields the verifier reads | The public `irys-stateful-swarms` example boards (MIT) |
| `sources_<name>.json` | The extracted text segments of the task's source documents | The public `harvey-labs` task documents (MIT) |
| `assay_<name>.json` | The expected `assay` output for that board and its sources | `reference/kasauti.py` run on the two files above |
| `tokens.json` | Tokenisation and number-canonicalisation cases, with expected results | `reference/make_golden.py` |

Upstream sources, commits and copyright lines are in `NOTICE.md` at the repository root. The upstream
LICENSE files are in `third_party/`.
