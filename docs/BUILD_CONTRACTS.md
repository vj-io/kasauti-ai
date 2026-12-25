# Build contracts

What each package owns and what the others may rely on. The architecture documents in `docs/architecture/`
describe the product; this file fixes the seams between packages.

## Packages

| Package | npm name | Built with | Published as |
|---|---|---|---|
| `packages/core` | `@kasauti/core` | `tsc` | library, zero dependencies |
| `packages/extract` | `@kasauti/extract` | `tsc` | library |
| `packages/report` | `@kasauti/report` | `tsc` plus a build step that inlines assets | library |
| `packages/cli` | `kasauti` | `esbuild` bundle | one executable, no install-time dependencies |
| `packages/mcp` | `kasauti-mcp` | `esbuild` bundle | one executable, no install-time dependencies |

`npm run build` builds core, extract, report, cli, mcp, in that order. `npm test` runs `packages/*/test/*.test.mjs`.

## `@kasauti/extract`

```ts
export interface ExtractedFile { name: string; bytes: number; sha256: string; segments: string[]; coverage: number; warnings: string[] }

/** One file already in memory. Runs in Node and in browsers. Throws ExtractError with a message that says what to do. */
export function extractBytes(name: string, data: Uint8Array): Promise<ExtractedFile>;
export class ExtractError extends Error { file: string }
export const SUPPORTED: string[]; // [".docx", ".xlsx", ".eml", ".txt", ".md", ".pdf"]

// "@kasauti/extract/node" only:
/** Every supported file under dir, sorted by name. Refuses symlinks that leave dir. */
export function loadSources(dir: string): Promise<LoadedSources>;
export interface LoadedSources { sources: Record<string, string[]>; files: Record<string, { sha256: string; bytes: number }>; skipped: { name: string; reason: string }[]; warnings: string[] }
```

Document names are paths relative to `dir` with `/` separators, so a flat folder gives plain file names.
Limits: 50 MB per file, 200 MB of decompressed data per file, 200,000 segments per file.

## `@kasauti/report`

```ts
export function renderReport(input: {
  board: Board; result: AssayResult; sources: Sources; title: string;
  assayedAt?: string; sourceText?: boolean /* default true */;
}): string; // one complete HTML document
```

## Shared behaviour
- Paths from a user are resolved with `realpath` and must stay under the named root.
- Anything read from a board, a source or a model answer is untrusted text. Escape it for the place it is shown,
  including terminal control characters in the CLI.
- Error messages say what to do next.
- No network calls. No writes except the output the user named, `kasauti.json`, and `ks_tag` with `confirm: true`.
