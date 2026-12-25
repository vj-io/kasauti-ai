// Builds DOM from the report's plain-data views. Text only: everything these pages show may come from a file.
import { visible, type Child } from "../../packages/report/src/h.js";

export const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const SVG = new Set(["svg", "path"]);
export function toDom(node: Child): Node {
  if (node === null || node === false || node === undefined) return document.createTextNode("");
  if (typeof node !== "object") return document.createTextNode(visible(String(node)));
  const el = SVG.has(node.tag) ? document.createElementNS("http://www.w3.org/2000/svg", node.tag) : document.createElement(node.tag);
  for (const [k, v] of Object.entries(node.attrs)) if (v !== undefined && v !== false) el.setAttribute(k, v === true ? "" : String(v));
  el.append(...node.children.map(toDom));
  return el;
}
