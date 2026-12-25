// The blackboard store as @iqidis/blackboard-mcp lays it out. Shared by the server and the hook.
// Everything read here is untrusted: IDs, links, the board and the sidecar.
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { assay, loadBoard, type Sources } from "@kasauti/core";
import { loadSources } from "@kasauti/extract/node";

/** An error whose message is meant for the agent. */
export class Fail extends Error {}

export const sha256 = (data: Uint8Array | string): string => createHash("sha256").update(data).digest("hex");
export const projectDir = (fallback = process.cwd()): string => realpathSync(process.env["CLAUDE_PROJECT_DIR"] || fallback);

const inside = (root: string, path: string): boolean => {
  const r = relative(root, path);
  return r !== ".." && !r.startsWith(`..${sep}`) && !isAbsolute(r);
};

export function readBoard(root: string, id: string) {
  // No separators and no dots, so an ID cannot leave .blackboard/.
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Fail("Invalid blackboard_id. Pass the ID exactly as bb_list shows it.");
  let store: string, statePath: string, raw: Buffer;
  try {
    store = realpathSync(join(root, ".blackboard"));
    statePath = realpathSync(join(root, ".blackboard", id, "state.json"));
  } catch {
    throw new Fail(`Blackboard not found: ${id}. Call bb_list to see available boards.`);
  }
  if (!inside(root, store) || !inside(store, statePath) || basename(statePath) !== "state.json") {
    throw new Fail(`Blackboard ${id} is a link that leaves .blackboard/ or the project directory. Replace it with a real folder under .blackboard/.`);
  }
  let json: Record<string, unknown>, loaded: ReturnType<typeof loadBoard>;
  try {
    raw = readFileSync(statePath);
    json = JSON.parse(raw.toString("utf8"));
    loaded = loadBoard(json, "mcp");
  } catch {
    throw new Fail(`state.json of blackboard ${id} cannot be read as a board. Retry if a write was in progress, otherwise restore the file.`);
  }
  return { id, dir: dirname(statePath), statePath, hash: sha256(raw), json, board: loaded.board, embedded: loaded.sources };
}
export type StoredBoard = ReturnType<typeof readBoard>;

export interface Sidecar { state_sha256?: unknown; sources_dir?: unknown; entries?: Record<string, { verdict?: unknown }> }

/** Read only a regular file of a sane size: a link to /dev/zero in a cloned project would fill the memory. */
export function readSidecar(dir: string): Sidecar | null {
  try {
    const path = join(dir, "kasauti.json"), info = lstatSync(path);
    if (!info.isFile() || info.size > 64 * 2 ** 20) return null;
    const json: unknown = JSON.parse(readFileSync(path, "utf8"));
    return typeof json === "object" && json !== null ? (json as Sidecar) : null;
  } catch {
    return null;
  }
}

export interface Resolved {
  sources: Sources;
  files?: Record<string, { sha256: string; bytes: number }>;
  /** Project-relative folder, or null for the text stored on the board. */
  dir: string | null;
  /** `unreadable`: a supported file that could not be read, so facts found only in it look unsupported. */
  skipped: { name: string; reason: string; unreadable: boolean }[];
  warnings: string[];
}

/** A folder inside the project, or the document text stored on the board when no folder is given. */
export async function resolveSources(root: string, board: Sources, dir: string | undefined): Promise<Resolved> {
  if (dir === undefined) {
    if (!Object.keys(board).length) throw new Fail("No source text. Pass sources_dir, or register documents with bb_add_document.");
    return { sources: board, dir: null, skipped: [], warnings: [] };
  }
  let real: string;
  try {
    real = realpathSync(resolve(root, dir));
  } catch {
    throw new Fail("sources_dir does not exist. Pass a folder inside the project that holds the source documents.");
  }
  if (!inside(root, real)) throw new Fail("sources_dir is outside the project directory. Copy the documents into the project and pass that folder.");
  if (!statSync(real).isDirectory()) throw new Fail("sources_dir is not a folder. Pass the folder that holds the source documents.");
  const loaded = await loadSources(real);
  return { ...loaded, dir: relative(root, real).split(sep).join("/") || "." };
}

/**
 * Read the board now and assay it now. A sidecar is never used as an answer: it only remembers which
 * folder the last ks_assay used, and that path is validated again.
 */
export async function check(root: string, id: string, sourcesDir?: string) {
  const stored = readBoard(root, id);
  const remembered = readSidecar(stored.dir)?.sources_dir;
  const src = await resolveSources(root, stored.embedded, sourcesDir ?? (typeof remembered === "string" ? remembered : undefined));
  return { ...stored, src, result: assay(stored.board, src.sources, { files: src.files }) };
}

/** Write through a new file in the same folder, so a reader never sees half a file. */
export function writeAtomic(path: string, data: string, mode = 0o644, beforeRename?: () => void) {
  const tmp = join(dirname(path), `.kasauti-${randomUUID()}.tmp`);
  try {
    writeFileSync(tmp, data, { flag: "wx", mode });
    beforeRename?.();
    renameSync(tmp, path);
  } finally {
    rmSync(tmp, { force: true });
  }
}
