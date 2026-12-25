// Read a folder of source files. Node only.
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { extractBytes, ExtractError, MAX_FILE_BYTES, SUPPORTED, TOO_LARGE } from "./index.js";

export interface LoadedSources {
  sources: Record<string, string[]>;
  files: Record<string, { sha256: string; bytes: number }>;
  /** Where each source is on disk. Not the folder joined with the name: the disk may spell the name in another Unicode form. */
  paths: Record<string, string>;
  /** `unreadable`: a supported type that could not be read, so facts that cite it would wrongly look unsupported. */
  skipped: { name: string; reason: string; unreadable: boolean }[];
  warnings: string[];
}

/** Files and links under `dir`, as paths with "/". Node's recursive readdir follows links to folders and can loop. */
async function list(dir: string, prefix = "", out: string[] = []): Promise<string[]> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory() && !hidden(name)) await list(join(dir, entry.name), `${name}/`, out);
    else out.push(name);
  }
  return out;
}

/** Names that start with a dot, and the "~$" files that Office keeps beside an open document. */
const hidden = (name: string) => /(^|\/)(\.|~\$)[^/]*$/.test(name);

class LeavesFolder extends ExtractError {}

export async function loadSources(dir: string): Promise<LoadedSources> {
  const out: LoadedSources = { sources: {}, files: {}, paths: {}, skipped: [], warnings: [] };
  let root: string, names: [name: string, onDisk: string][];
  try {
    root = await realpath(dir);
    // macOS may store "ü" as "u" and a separate mark, and boards write one character. So the names given out are in that form (NFC).
    names = (await list(root)).sort().map((n): [string, string] => [n.normalize("NFC"), n]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  } catch (e) {
    throw new ExtractError(dir, `The folder cannot be read (${(e as NodeJS.ErrnoException).code}). Check the path and its permissions.`);
  }
  for (const [name, onDisk] of names) {
    if (hidden(name)) { out.skipped.push({ name, reason: "Hidden and temporary files are not read.", unreadable: false }); continue; }
    const supported = SUPPORTED.some((e) => name.toLowerCase().endsWith(e));
    try {
      const path = await realpath(join(root, onDisk)).catch(() => { throw new ExtractError(name, "The file cannot be opened. Check its permissions, or replace the link with the file."); });
      const inside = relative(root, path);
      if (inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
        throw new LeavesFolder(name, "This is a link to a place outside the folder. Replace it with a copy of the file, or remove it.");
      }
      const info = await stat(path);
      if (info.isDirectory()) { out.skipped.push({ name, reason: "This is a link to a folder. Its files are read under their own names.", unreadable: false }); continue; }
      if (!supported) { out.skipped.push({ name, reason: `This file type is not supported. Supported types: ${SUPPORTED.join(", ")}.`, unreadable: false }); continue; }
      if (!info.isFile()) throw new ExtractError(name, "This is not a regular file. Replace it with a copy of the file.");
      if (info.size > MAX_FILE_BYTES) throw new ExtractError(name, TOO_LARGE);
      if (Object.hasOwn(out.sources, name)) throw new ExtractError(name, "Another file has the same name, written with other Unicode characters, and was read instead. Rename one of them.");
      const data = await readFile(path).catch(() => { throw new ExtractError(name, "The file cannot be opened. Check its permissions."); });
      const file = await extractBytes(name, data);
      out.sources[name] = file.segments;
      out.files[name] = { sha256: file.sha256, bytes: file.bytes };
      out.paths[name] = path;
      out.warnings.push(...file.warnings);
    } catch (e) {
      if (e instanceof LeavesFolder || !(e instanceof ExtractError)) throw e;
      out.skipped.push({ name, reason: e.message, unreadable: supported });
    }
  }
  if (!Object.keys(out.sources).length) {
    const why = out.skipped.filter((s) => s.unreadable).slice(0, 3).map((s) => s.reason).join(" ");
    throw new ExtractError(dir, `No source file could be read. ${why || `Supported types: ${SUPPORTED.join(", ")}.`}`);
  }
  return out;
}
