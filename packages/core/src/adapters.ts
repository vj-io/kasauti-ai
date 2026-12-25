// Board adapters: two published formats, one internal type. Input is untrusted JSON.
import { lines, segments } from "./segments.js";
import type { Board, Entry, EntryType, Sources } from "./types.js";

export type BoardFormat = "swarm" | "mcp";
export interface LoadedBoard {
  board: Board;
  format: BoardFormat;
  /** The board's own ID (MCP boards only). */
  boardId: string | null;
  /** Document text stored on the board (MCP boards only). Empty when none was registered. */
  sources: Sources;
}

type Json = Record<string, unknown>;
/** Types whose content is worked out from other entries. Anything else, also a misspelt type, gets the strict checks of an observation. */
const DERIVED = new Set<string>(["analysis", "calculation", "strategy", "gap"]);
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

function entriesOf(json: unknown): Json[] {
  if (!isObject(json) || !Array.isArray(json["entries"])) {
    throw new Error('This file has no "entries" array. Pass a blackboard snapshot (blackboard_iter_*.json) or .blackboard/<id>/state.json.');
  }
  return json["entries"].map((e, i) => {
    if (!isObject(e)) throw new Error(`Entry ${i} is not an object. The board file looks damaged; export it again.`);
    return e;
  });
}

function toEntry(e: Json, name: (cited: string) => string): Entry {
  const source = isObject(e["source"]) ? e["source"] : null;
  const by = e["created_by"];
  const supports = strings(e["supports"]);
  const cited = source ? str(source["document"]) : "";
  return {
    id: str(e["id"]),
    type: DERIVED.has(str(e["type"])) ? (e["type"] as EntryType) : "observation",
    content: str(e["content"]),
    source: source && { document: cited ? name(cited).normalize("NFC") : null, section: str(source["section"]) || null, evidence: str(source["evidence"]) },
    worker: isObject(by) ? str(by["worker_id"]) : str(by),
    iteration: Number(str(isObject(by) ? by["iteration"] : e["iteration"])) || 0,
    confidence: typeof e["confidence"] === "number" ? e["confidence"] : null,
    status: str(e["status"]) || "active",
    supports: supports.length ? supports : strings(e["supports_entries"]),
  };
}

/** A snapshot written by the Python swarm: blackboard_iter_*.json. */
export function fromSwarmSnapshot(json: unknown): Board {
  const entries = entriesOf(json).map((e) => toEntry(e, (cited) => cited));
  return { task: str((json as Json)["task_instruction"]) || str((json as Json)["task"]), entries };
}

/** Unique display name for each registered document. Two documents may share a file name. */
function documentNames(json: Json): { id: string; name: string; text: string }[] {
  const docs = (Array.isArray(json["documents"]) ? json["documents"] : []).filter(isObject);
  const used = new Map<string, number>();
  for (const d of docs) used.set(str(d["name"]), (used.get(str(d["name"])) ?? 0) + 1);
  const taken = new Set<string>();
  return docs.map((d) => {
    const id = str(d["id"]), own = str(d["name"]).normalize("NFC") || id, base = (used.get(str(d["name"])) ?? 0) > 1 ? `${own} (${id})` : own;
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base} #${n}`;
    taken.add(name);
    return { id, name, text: str(d["text"]) };
  });
}

/** State written by @iqidis/blackboard-mcp: .blackboard/<id>/state.json. Document IDs become names. */
export function fromMcpState(json: unknown): Board {
  const entries = entriesOf(json);
  const byId = new Map(documentNames(json as Json).map((d) => [d.id, d.name]));
  return { task: str((json as Json)["task"]), entries: entries.map((e) => toEntry(e, (cited) => byId.get(cited) ?? cited)) };
}

/** Segments of the document text stored on an MCP board. */
export function mcpSources(json: unknown): Sources {
  if (!isObject(json)) return {};
  return Object.fromEntries(documentNames(json).filter((d) => d.text.trim()).map((d) => [d.name, segments(lines(d.text))]));
}

/** Load either format. "auto" recognises an MCP state by its document text or its link field names. */
export function loadBoard(json: unknown, format: BoardFormat | "auto" = "auto"): LoadedBoard {
  const entries = entriesOf(json), root = json as Json;
  const docs = Array.isArray(root["documents"]) ? root["documents"].filter(isObject) : [];
  const looksMcp = docs.some((d) => "text" in d || "read_status" in d) || entries.some((e) => "supports_entries" in e) || "created_at" in root;
  const chosen = format === "auto" ? (looksMcp && !("task_instruction" in root) ? "mcp" : "swarm") : format;
  return chosen === "mcp"
    ? { board: fromMcpState(json), format: "mcp", boardId: str(root["id"]) || null, sources: mcpSources(json) }
    : { board: fromSwarmSnapshot(json), format: "swarm", boardId: null, sources: {} };
}
