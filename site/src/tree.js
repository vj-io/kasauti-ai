// The report's views are plain data ({ tag, attrs, children }). These take parts of them for the site's own pages.

const isElement = (x) => typeof x === "object" && x !== null;

/** @param {import("../../packages/report/src/h.js").Child} el @param {(el: import("../../packages/report/src/h.js").El) => boolean} test @returns {import("../../packages/report/src/h.js").El[]} */
export const all = (el, test) => (isElement(el) ? [...(test(el) ? [el] : []), ...el.children.flatMap((c) => all(c, test))] : []);

/** The first element with this class. A view that lost it stops the build or the check, not a reader. @param {import("../../packages/report/src/h.js").Child} el @param {string} name */
export function pick(el, name) {
  const [found] = all(el, (x) => String(x.attrs.class ?? "").split(" ").includes(name));
  if (!found) throw new Error(`The report has no part called "${name}" any more. Update site/src/tree.js callers.`);
  return found;
}

/**
 * A copy with every in-page link sent through `to`. A link that becomes null turns into plain text. `keep` drops elements.
 * @param {any} el @param {(href: string) => string | null} to @param {(el: import("../../packages/report/src/h.js").El) => boolean} [keep] @returns {any}
 */
export function relink(el, to, keep = () => true) {
  if (!isElement(el)) return el;
  const children = el.children.filter((c) => !isElement(c) || keep(c)).map((c) => relink(c, to, keep));
  const href = String(el.attrs.href ?? "");
  if (!href.startsWith("#")) return { ...el, children };
  const next = to(href);
  return next === null ? { tag: "span", attrs: {}, children } : { ...el, attrs: { ...el.attrs, href: next }, children };
}
