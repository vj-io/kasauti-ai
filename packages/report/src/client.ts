// Runs inside the report. Bundled by build.mjs. Builds DOM with textContent only: everything it shows is untrusted.
import type { Verdict } from "@kasauti/core";
import { unpack, type Context } from "./data.js";
import { h, visible, type Child } from "./h.js";
import { mountSlab } from "./slab.js";
import { badge, count, entryRow, entryView } from "./views.js";

function toDom(node: Child): Node {
  if (node === null || node === false || node === undefined) return document.createTextNode("");
  if (typeof node !== "object") return document.createTextNode(visible(String(node)));
  const el = document.createElement(node.tag);
  for (const [k, v] of Object.entries(node.attrs)) if (v !== undefined && v !== false) el.setAttribute(k, v === true ? "" : String(v));
  el.append(...node.children.map(toDom));
  return el;
}

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function start(ctx: Context) {
  const { board, result } = ctx, views = ["summary", "flagged", "trace", "entries", "entry"];

  /* Slab */
  const readout = document.querySelector<HTMLElement>("#slab .readout")!;
  mountSlab(document.querySelector("#slab canvas")!, result.entries.filter((r) => board.entries[r.index]!.type === "observation"), ({ index, verdict }, open) => {
    if (open) { go(`#entry-${index}`); return; }
    const e = board.entries[index]!;
    readout.replaceChildren(...[badge(verdict), " ", h("a", { href: `#entry-${index}` }, h("bdi", {}, e.id || "no ID"), ` #${index}`), " ", h("bdi", {}, e.content.slice(0, 200))].map(toDom));
  });

  /* Flagged: filter the rows that are already in the page */
  const rows = [...document.querySelectorAll<HTMLElement>("#flagged .row")].map((el) => {
    const index = Number(el.id.slice("entry-".length));
    return { el, index, verdict: result.entries[index]!.verdict as string };
  });
  const words = new Map<number, string>();
  const text = (i: number) => {
    if (!words.has(i)) { const e = board.entries[i]!; words.set(i, visible(`${e.id} #${i} ${e.content} ${e.source?.document ?? ""} ${e.source?.section ?? ""}`).toLowerCase()); }
    return words.get(i)!;
  };
  const matches = (i: number, f: URLSearchParams) =>
    (!f.get("verdict") || result.entries[i]!.verdict === f.get("verdict")) && (!f.get("type") || board.entries[i]!.type === f.get("type")) && text(i).includes((f.get("q") ?? "").trim().toLowerCase());
  const report = (id: string, shown: number, total: number) => {
    const status = document.querySelector(`#${id}-filters .status`);
    if (status) status.textContent = shown === total ? `${count(total)} entries` : `${count(shown)} of ${count(total)} entries`;
    document.querySelector<HTMLElement>(`#${id} .empty`)!.hidden = shown > 0 || total === 0;
  };
  const filter: Record<string, (f: URLSearchParams) => void> = {
    flagged(f) {
      let shown = 0;
      for (const { el, index } of rows) if (!(el.hidden = !matches(index, f))) shown++;
      report("flagged", shown, rows.length);
    },
    entries(f) {
      list = result.entries.map((r) => r.index).filter((i) => matches(i, f));
      box.replaceChildren();
      drawn.clear();
      report("entries", list.length, result.entries.length);
      drawWindow();
    },
  };

  /* All entries: only the rows near the viewport exist. All rows have one height, measured, so it follows the text size. */
  const box = document.querySelector<HTMLElement>("#entries .window")!, drawn = new Map<number, HTMLElement>();
  let list: number[] = [], printing = false;
  function drawWindow() {
    if (byId("entries").hidden) return;
    const row = parseFloat(getComputedStyle(box).getPropertyValue("--row")) * parseFloat(getComputedStyle(document.documentElement).fontSize);
    box.style.height = printing ? "auto" : `${list.length * row}px`;
    const top = -box.getBoundingClientRect().top;
    const from = printing ? 0 : Math.max(0, Math.floor(top / row) - 8), to = printing ? list.length : Math.min(list.length, Math.ceil((top + innerHeight) / row) + 8);
    // The focused row and the two beside it stay, wherever the page is scrolled to, so that Tab always has a next row.
    const held = Number(document.activeElement?.closest<HTMLElement>("#entries .window li")?.dataset["at"] ?? NaN);
    for (const [at, el] of drawn) if ((at < from || at >= to) && !(Math.abs(at - held) <= 1)) { el.remove(); drawn.delete(at); }
    const later = [...box.children] as HTMLElement[];
    const wanted = Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
    for (const at of [held - 1, held + 1, ...wanted].sort((a, b) => a - b)) {
      if (!(at >= 0 && at < list.length) || drawn.has(at)) continue;
      const el = toDom(entryRow(ctx, list[at]!, at, list.length)) as HTMLElement;
      el.dataset["at"] = String(at);
      drawn.set(at, el);
      box.insertBefore(el, later.find((x) => Number(x.dataset["at"]) > at) ?? null); // keep reading and Tab order
    }
    for (const [at, el] of drawn) el.style.top = `${at * row}px`;
  }
  addEventListener("scroll", drawWindow, { passive: true });
  box.addEventListener("focusin", drawWindow);
  addEventListener("resize", drawWindow);
  for (const [event, on] of [["beforeprint", true], ["afterprint", false]] as const) addEventListener(event, () => { printing = on; drawWindow(); });

  /* Filters live in the address, so that a filtered list can be linked to and the back button returns to it */
  const query = (view: string) => new URLSearchParams(location.hash.startsWith(`${view}?`) ? location.hash.slice(view.length + 1) : "");
  for (const id of ["flagged", "entries"]) {
    const form = document.getElementById(`${id}-filters`) as HTMLFormElement | null;
    form?.addEventListener("submit", (e) => e.preventDefault());
    form?.addEventListener("input", () => {
      const f = new URLSearchParams([...new FormData(form)].flatMap(([k, v]) => (v ? [[k, String(v)]] : [])));
      history.replaceState(null, "", `#${id}${f.size ? `?${f}` : ""}`);
      filter[id]!(f);
    });
  }

  /* Views */
  const go = (hash: string) => { remember(); location.hash = hash; };
  /** Before leaving a view, keep its place in the history entry, for the way back. */
  const remember = (from?: string) => history.replaceState({ y: scrollY, from }, "");
  addEventListener("click", (e) => {
    const a = (e.target as Element).closest?.("a[href^='#']");
    if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey) remember(a.getAttribute("href")!);
  }, true);
  history.scrollRestoration = "manual";

  function route(first: boolean) {
    const hash = location.hash || "#summary", entry = /^#entry-(\d{1,9})$/.exec(hash), chain = /^#trace-(\d{1,9})$/.exec(hash);
    const view = entry ? "entry" : chain ? "trace" : /^#(summary|flagged|trace|entries)(?:\?|$)/.exec(hash)?.[1] ?? (first ? "summary" : null);
    if (!view) return; // a link inside the page, such as "Skip to content"
    if (entry) byId("entry").replaceChildren(toDom(entryView(ctx, Number(entry[1]))));
    for (const v of views) byId(v).hidden = v !== view;
    for (const a of document.querySelectorAll("nav a")) {
      if (a.getAttribute("href") === `#${view}`) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    }
    const place = history.state as { y?: number; from?: string } | null;
    const f = query(`#${view}`), form = document.getElementById(`${view}-filters`) as HTMLFormElement | null;
    if (form) for (const field of form.elements) if (field instanceof HTMLSelectElement || field instanceof HTMLInputElement) field.value = f.get(field.name) ?? "";
    filter[view]?.(f);
    const title = byId(view).querySelector<HTMLElement>("h1")!;
    document.title = `${view === "summary" ? "" : `${title.textContent!.trim()} | `}${visible(ctx.title)} | Kasauti`;
    scrollTo(0, place?.y ?? 0);
    if (view === "entries") drawWindow();
    if (first && !chain) return;
    const back = place?.from ? byId(view).querySelector<HTMLElement>(`a[href="${CSS.escape(place.from)}"]`) : null;
    const target = back ?? (chain ? document.getElementById(hash.slice(1))?.querySelector<HTMLElement>("a") : null) ?? title;
    target.focus({ preventScroll: place?.y !== undefined });
    back?.scrollIntoView({ block: "nearest" }); // rows above it may have a different height now
    if (chain && place?.y === undefined) document.getElementById(hash.slice(1))?.scrollIntoView();
  }
  addEventListener("hashchange", () => route(false));
  document.documentElement.classList.add("ready");
  route(true);
}

try {
  start(unpack(JSON.parse(byId("data").textContent!)));
} catch (error) {
  // The summary, the flagged list and the trace are plain HTML. Show them all rather than half a page.
  document.documentElement.classList.add("ready");
  for (const el of document.querySelectorAll<HTMLElement>(".view")) el.hidden = el.classList.contains("needs-js");
  console.error("The interactive views could not start. The page below still holds the whole certificate.", error);
}
