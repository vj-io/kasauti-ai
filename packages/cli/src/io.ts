// Reading untrusted files, printing untrusted text, and writing only where it is safe to.
import { mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type { Stats } from "node:fs";

/** An error the user can act on. Anything that ends the run early is one of these or is reported like one. */
export class UsageError extends Error {}

// C0, DEL and C1 (terminal escapes), line separators, and the characters that reorder or hide text.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

/** Make untrusted text safe to print on one line of a terminal or a CI log. GitHub reads "##[" as a command anywhere in a line. */
export const clean = (s: unknown): string => String(s).replace(UNSAFE, " ").replaceAll("##[", "## [");

/** JSON.stringify escapes C0 only. Escape the rest too; the parsed value is unchanged. */
export const json = (value: unknown): string =>
  JSON.stringify(value, null, 2).replace(/[\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`).replaceAll("##[", "##\\u005b");

const statOrNull = (path: string): Promise<Stats | null> => stat(path).catch(() => null);
const same = (a: Stats, b: Stats) => a.dev === b.dev && a.ino === b.ino;

export async function readBytes(path: string): Promise<Buffer> {
  const info = await statOrNull(path);
  if (!info) throw new UsageError(`Cannot find ${path}. Check the path.`);
  // A device or pipe would block or never end.
  if (!info.isFile()) throw new UsageError(`${path} is not a file. Pass a file.`);
  return readFile(path);
}

export function parseJson(path: string, bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString("utf8").replace(/^\ufeff/, ""));
  } catch {
    // The parser's message quotes the input, so it is not passed on.
    throw new UsageError(`${path} is not valid JSON. Export or save it again.`);
  }
}

export const readJson = async (path: string): Promise<unknown> => parseJson(path, await readBytes(path));

export async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

/** Files that no output may replace, and a folder that no output may be written into. */
export interface Protected { files: string[]; sourcesDir?: string }

/**
 * Refuse a target that is one of the protected files (compared by inode, so links and letter case do not
 * get around it) or that lies in the sources folder, where the next run would read it as a source.
 */
export async function checkTarget(target: string, keep: Protected): Promise<void> {
  const existing = await statOrNull(target);
  if (existing) {
    if (!existing.isFile()) throw new UsageError(`${target} is not a file. Choose another output path.`);
    for (const file of keep.files) {
      const info = await statOrNull(file);
      if (info && same(info, existing)) throw new UsageError(`${target} is the board or a source file. Choose another output path.`);
    }
  }
  const root = keep.sourcesDir === undefined ? null : await statOrNull(keep.sourcesDir);
  if (!root) return;
  let dir = dirname(resolve(target));
  while (!(await statOrNull(dir))) dir = dirname(dir);
  for (dir = await realpath(dir); ; dir = dirname(dir)) {
    if (same(await stat(dir), root)) throw new UsageError(`${target} is inside the sources folder, so a later run would read it as a source. Choose another output path.`);
    if (dir === dirname(dir)) return;
  }
}

/** Write through a temporary file in the same folder, so a reader never sees half a file. */
export async function writeAtomic(target: string, content: string): Promise<void> {
  const temp = join(dirname(target), `.${basename(target)}.${process.pid}.tmp`);
  try {
    await mkdir(dirname(target), { recursive: true });
    await writeFile(temp, content, { flag: "wx" });
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {});
    throw new UsageError(`Cannot write ${target} (${(error as NodeJS.ErrnoException).code ?? "error"}). Choose a folder you can write to.`);
  }
}
