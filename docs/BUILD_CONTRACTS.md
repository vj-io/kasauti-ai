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
export interface LoadedSources { sources: Record<string, string[]>; files: Record<string, { sha256: string; bytes: number }>; paths: Record<string, string>; skipped: { name: string; reason: string; unreadable: boolean }[]; warnings: string[] }
```

Document names are paths relative to `dir` with `/` separators, so a flat folder gives plain file names.
Limits per file: 50 MB, 200 MB of decompressed data, 50 million characters of text after expansion, 200,000 segments,
10 million XML tags, and for a PDF 5,000 pages, 100 MB of drawn page content and 500,000 pieces of text.
A spreadsheet number is given as stored, with what the cell shows beside it when that differs: `0.185 (18.5%)`.
File names are given in Unicode form NFC, as boards write them.

What these limits and forms do not cover:
- The PDF check runs before the PDF reader does. It does not see content packed with LZW or ASCII85, encrypted or damaged streams, or a
  stream whose dictionary is longer than 1,000 characters.
- A PDF page with real content near the limit can still take more than 30 seconds.
- The shown form of spreadsheet numbers was compared with LibreOffice, not with Excel. Fractions, exponents and conditional formats stay as stored.
- `reference/extract.py` gives the stored number only, so a formatted cell reads differently there. No golden file has one.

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
