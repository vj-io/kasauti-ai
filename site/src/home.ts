// The slab on the home page. Its streaks are the verdicts of the published board, computed when the site was built.
import { mountSlab } from "../../packages/report/src/slab.js";
import { badge, ORDER } from "../../packages/report/src/views.js";
import { h } from "../../packages/report/src/h.js";
import { byId, toDom } from "./dom.js";

type Row = [index: number, verdict: number, id?: string, claim?: string];
const rows: Row[] = JSON.parse(byId("streaks").textContent!);
const claims = new Map(rows.map((r) => [r[0], r]));
const readout = document.querySelector<HTMLElement>("#slab .readout")!;

mountSlab(document.querySelector<HTMLCanvasElement>("#slab canvas")!, rows.map(([index, verdict]) => ({ index, verdict: ORDER[verdict]! })), ({ index, verdict }, open) => {
  const href = `report.html#entry-${index}`, [, , id = "", claim = ""] = claims.get(index)!;
  if (open) { location.href = href; return; }
  readout.replaceChildren(...[badge(verdict), " ", h("a", { href }, `${id} #${index}`.trim()), " ", claim ? h("bdi", {}, claim) : "Open it in the report to read it."].map(toDom));
});
