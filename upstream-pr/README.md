# Upstream patches

Patches for `dl1683/irys-stateful-swarms`, each based on `df4904836f9132288ecc110192798d59ab00f943` (upstream head when they were made). The first was opened as [dl1683/irys-stateful-swarms#62](https://github.com/dl1683/irys-stateful-swarms/pull/62) and closed on 31 December 2026, when the maintainer retired the code it changed; the copy here is its first version. A follow-up, [dl1683/irys-stateful-swarms#74](https://github.com/dl1683/irys-stateful-swarms/pull/74), was closed because it was specific to Word files. A fix for a flaw in the new engine, [dl1683/irys-stateful-swarms#75](https://github.com/dl1683/irys-stateful-swarms/pull/75), was merged on 31 December 2026. The second has not been opened. The two are independent and apply together.

## Sent first: skip-heading-only-sections.patch

It addresses a likely cause of unsupported findings, where the other patch detects some of them afterwards. It is also the smaller of the two, adds no field and changes no interface, and merges without a conflict with the one open PR that edits the same file (#49), where `grounding-field.patch` does not apply over four (#51, #52, #56, #57). Its effect on scores has not been measured.

## skip-heading-only-sections.patch

The first reading no longer sends a contents-page line to a reader. Description: `PR-skip-heading-only-sections.md`. Needs Python 3.12 or 3.13.

```bash
git clone https://github.com/dl1683/irys-stateful-swarms.git && cd irys-stateful-swarms
git checkout -b skip-heading-only-sections df4904836f9132288ecc110192798d59ab00f943
git am /path/to/upstream-pr/skip-heading-only-sections.patch
python3.12 -m venv .venv && .venv/bin/pip install -e . 'mcp<2' && .venv/bin/python -m pytest -q
```

## grounding-field.patch

`blackboard-mcp` records whether an observation's numbers are in the document it cites. Description: `PR.md`.

```bash
git clone https://github.com/dl1683/irys-stateful-swarms.git && cd irys-stateful-swarms
git checkout -b grounding-field df4904836f9132288ecc110192798d59ab00f943
git am /path/to/upstream-pr/grounding-field.patch
cd packages/blackboard-mcp && npm ci && npm run build && npm test
```
