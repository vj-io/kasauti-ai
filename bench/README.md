# Benchmarks

Python 3, standard library only, no model calls. Run from the repository root. The design is in
`docs/architecture/benchmark-design.md`.

## Track A: published example boards

```bash
python3 -B bench/track_a_hygiene/run.py
python3 -B bench/track_a_hygiene/precision.py <harvey-labs checkout>/tasks
```

`run.py` needs only `golden/`. It stops if its assay differs from `golden/assay_*.json` or its quote counts from
`bench/results/reference-expected/quote_audit.json`. `precision.py` also needs the LAB source files.

Outputs in `bench/results/`: `track_a.jsonl`, `track_a_summary.md`, `track_a_precision.csv`, `track_a_precision.md`,
`track_a_times.json`.

## Track B: seeded fabrications

```bash
python3 -B bench/track_b_seeded/generate.py   # rewrites the frozen cases.jsonl; byte-identical for the same seed
python3 -B bench/track_b_seeded/run.py
```

`cases.jsonl` was committed before `run.py` existed (see `git log bench/track_b_seeded`). If you change
`generate.py` after seeing results, say so next to the results.

Outputs: `track_b.jsonl`, `track_b_summary.md`, `track_b_times.json`.

## Lineage across run snapshots

```bash
git clone https://github.com/dl1683/irys-stateful-swarms <dir>
git -C <dir> checkout df4904836f9132288ecc110192798d59ab00f943
python3 -B bench/lineage/run.py <dir>
```

Outputs: `lineage.json`, `lineage.md`.

All outputs except the `*_times.json` files are deterministic.
