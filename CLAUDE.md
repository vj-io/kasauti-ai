# Kasauti — rules for Claude Code

Kasauti checks whether the facts on an agent's blackboard are supported by the source documents
they cite. It uses no model calls.

## Read before coding
1. `docs/architecture/system-design.md` — the algorithms
2. `docs/architecture/data-model.md` — types and file formats
3. `docs/architecture/mcp-and-cli-contracts.md` — public contracts
4. `reference/kasauti.py` — the executable specification

## Non-negotiable rules
1. **The reference is the specification.** `packages/core` must reproduce `reference/kasauti.py`
   exactly. The golden tests in `packages/core/test/golden.test.mjs` decide.
2. **`golden/` and `reference/` are read-only.** If a golden value looks wrong, stop and ask.
   Never loosen a comparison to make a test pass.
3. **Core is pure.** No runtime dependencies. No network. No model calls. No clock, random or
   locale input.
4. **Deterministic.** Sort before iterating anything that affects output. All weights and
   threshold tests use integers. Same input, byte-identical output.
5. **Never write to a user's `state.json`.** Kasauti writes `kasauti.json` beside it. The single
   exception is `ks_tag` with explicit confirmation.
6. **Strong flags must be explainable in one line.** `ungrounded` means the observation cites a
   document that is not among the sources, or states a number or section reference that occurs in
   no source and is not derivable from the entry's other numbers. An unseen capitalised term only
   demotes to `weak`.
7. **Every number in the README, site or article is read from a results file.** Never type one.
8. **Honest limits.** When output mentions coverage or precision, include the limits text.

## Commands
```bash
npm install
npm run build            # tsc -b
npm test                 # node --test across packages
bash scripts/repro.sh    # fetch public data into _work/ and rerun the Python reference
```

## Layout
```
packages/core      verification logic (zero dependencies)
packages/extract   source files -> segments
packages/cli       kasauti assay | gate | report | anchors
packages/mcp       kasauti-mcp (stdio)
packages/report    single-file HTML report
reference/         Python reference (read-only)
golden/            golden vectors (read-only)
bench/             benchmark tracks A, B, C and the probe
site/              static site
```

## Style
- TypeScript strict. ES modules. Node 18+.
- Tests: `node:test`, `.mjs` files, same style as upstream `blackboard-mcp/test`.
- Error messages say what to do next.
- User-facing text is plain and specific. No superlatives.

## When stuck
Print the same intermediate value from the reference and from the port, for the first entry that
differs. Report both. Do not guess.
