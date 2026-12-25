# Upstream patches

Patches for `dl1683/irys-stateful-swarms`, based on `df4904836f9132288ecc110192798d59ab00f943` (upstream head when they were made). Nothing has been pushed or opened.

## grounding-field.patch

`blackboard-mcp` records whether an observation's numbers are in the document it cites. Description: `PR.md`.

```bash
git clone https://github.com/dl1683/irys-stateful-swarms.git && cd irys-stateful-swarms
git checkout -b grounding-field df4904836f9132288ecc110192798d59ab00f943
git am /path/to/upstream-pr/grounding-field.patch
cd packages/blackboard-mcp && npm ci && npm run build && npm test
```
