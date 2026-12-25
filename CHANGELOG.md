# Changelog

## 0.1.0

- `@kasauti/core`: the verifier. Anchors entries to source segments, runs the hard-fact checks, gives each
  entry a verdict, and traces taint to derived entries. No runtime dependencies.
- `@kasauti/extract`: `extractBytes` for one file in memory, `loadSources` for a folder in Node, and the list of
  supported formats (`.docx`, `.xlsx`, `.eml`, `.txt`, `.md`, `.pdf` with a text layer).
- `@kasauti/report`: `renderReport`, which writes one self-contained HTML report.
- `kasauti` (CLI): `assay`, `gate`, `check`, `report`, `verify`, `lineage`, `anchors` and `cite-check` commands, shipped as one
  bundled executable.
- `kasauti-mcp`: a stdio MCP server with tools to assay a board, list flagged entries, return safe context and
  write verdicts back as tags. Shipped as one bundled executable.
- Claude Code plugin: the server above and a hook that checks entries as they are written.
- GitHub Action: `action.yml` fails a job when a board holds unsupported facts.
- Website with a checker that runs in the browser. Files do not leave the page.
- Limits on what one source file may expand to. They are listed in `docs/BUILD_CONTRACTS.md`.
