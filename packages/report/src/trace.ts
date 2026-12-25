// The path from an unsupported observation to each conclusion. Core says which conclusions it reached;
// the steps between them come from the board's own support links.
import type { Context } from "./data.js";

export interface Step { index: number; parent: number; children: Step[] }

const MAX_DEPTH = 8; // deeper steps are listed beside their parent, so a long chain stays readable on a phone

/** One tree per unsupported observation that reached a conclusion, in board order. */
export function chains({ board, result }: Context): Step[] {
  const reached = new Map<number, number[]>();
  for (const r of result.entries) for (const root of r.tainted_by) {
    if (!reached.has(root)) reached.set(root, []);
    reached.get(root)!.push(r.index);
  }
  return [...reached].sort(([a], [b]) => a - b).map(([root, members]) => {
    const top: Step = { index: root, parent: -1, children: [] };
    const placed = new Map<number, { step: Step; depth: number; under: Step }>();
    const latest = new Map<string, number>(); // ID -> latest tainted entry so far. IDs repeat, and links may form a cycle.
    for (const index of members) {
      const e = board.entries[index]!;
      const parent = Math.max(-1, ...e.supports.map((id) => latest.get(id) ?? -1));
      const at = placed.get(parent), step: Step = { index, parent: at ? parent : root, children: [] };
      const under = !at ? top : at.depth < MAX_DEPTH ? at.step : at.under;
      under.children.push(step);
      placed.set(index, { step, under, depth: !at ? 1 : Math.min(at.depth + 1, MAX_DEPTH) });
      latest.set(e.id, index);
    }
    return top;
  });
}
