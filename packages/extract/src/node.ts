// Read a folder of source files. Node only.
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { extractBytes, ExtractError, SUPPORTED } from "./index.js";

export interface LoadedSources {
  sources: Record<string, string[]>;
  files: Record<string, { sha256: string; bytes: number }>;
  skipped: { name: string; reason: string }[];
  warnings: string[];
}

export async function loadSources(dir: string): Promise<LoadedSources> {
  const root = await realpath(dir);
  const out: LoadedSources = { sources: {}, files: {}, skipped: [], warnings: [] };
  const names = (await readdir(root, { recursive: true })).map((n) => n.split(sep).join("/")).sort();
  for (const name of names) {
    const path = await realpath(join(root, name)).catch(() => null);
    if (path === null || relative(root, path).startsWith("..")) { out.skipped.push({ name, reason: "It is a link that leaves the folder." }); continue; }
    if (!(await stat(path)).isFile()) continue;
    if (!SUPPORTED.some((e) => name.toLowerCase().endsWith(e))) { out.skipped.push({ name, reason: "This file type is not supported." }); continue; }
    const file = await extractBytes(name, await readFile(path));
    out.sources[name] = file.segments;
    out.files[name] = { sha256: file.sha256, bytes: file.bytes };
    out.warnings.push(...file.warnings);
  }
  if (!Object.keys(out.sources).length) throw new ExtractError(dir, `No readable source files. Supported types: ${SUPPORTED.join(", ")}.`);
  return out;
}
