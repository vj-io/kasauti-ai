// Views are plain data so that one definition renders twice: to escaped HTML in renderReport, to DOM nodes in the client.

export type Child = El | string | number | null | false | undefined;
export interface El { tag: string; attrs: Record<string, string | number | boolean | undefined>; children: Child[] }

export type Children = Child | Children[];

export const h = (tag: string, attrs: El["attrs"] = {}, ...children: Children[]): El => ({ tag, attrs, children: (children as any[]).flat(Infinity) });

/**
 * Board and source text is untrusted. Bidi overrides and control characters are shown by code point, so they cannot reorder or hide text.
 * A run of more than 100 characters without a space gets an invisible break: browsers take minutes to lay out a very long one.
 */
export const visible = (s: string): string =>
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, (c) => `[U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}]`)
    .replace(/\S{100}(?=[^\s\p{M}])/gu, "$&\u200b");

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

const VOID = new Set(["input", "br"]);

export function toHtml(node: Child): string {
  if (node === null || node === false || node === undefined) return "";
  if (typeof node !== "object") return escapeHtml(visible(String(node)));
  const attrs = Object.entries(node.attrs)
    .map(([k, v]) => (v === undefined || v === false ? "" : v === true ? ` ${k}` : ` ${k}="${escapeHtml(String(v))}"`)).join("");
  return `<${node.tag}${attrs}>${VOID.has(node.tag) ? "" : `${node.children.map(toHtml).join("")}</${node.tag}>`}`;
}
