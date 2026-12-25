// The page around the check: collect files, start the worker, show what it sends back.
import { h } from "../../packages/report/src/h.js";
import { mountSlab } from "../../packages/report/src/slab.js";
import { badge } from "../../packages/report/src/views.js";
import { byId, toDom } from "./dom.js";
import { refusal, type Doc, type Field, type Job, type Reply, type Saved } from "./messages.js";

type Task = Job["task"];
const SAMPLES: Record<string, { task: Task; claims: string; documents?: string[]; extracted?: string }> = {
  "credit-agreement": { task: "memory", claims: "credit-agreement/credit-agreement-board.json", extracted: "credit-agreement/documents.json" },
  "home-loan": { task: "memory", claims: "home-loan/board/state.json", documents: ["home-loan/documents/sanction-letter.txt", "home-loan/documents/valuation-report.md"] },
  "loan-answer": { task: "answer", claims: "home-loan/answer.md", documents: ["home-loan/documents/sanction-letter.txt", "home-loan/documents/valuation-report.md"] },
  "rent-answer": { task: "answer", claims: "rent-agreement/answer.md", documents: ["rent-agreement/documents/rent-agreement.txt"] },
};

const form = byId<HTMLFormElement>("check"), text = byId<HTMLTextAreaElement>("answer-text"), results = byId("results"), progress = byId("progress"), bar = byId<HTMLProgressElement>("bar");
const inputs = { board: byId<HTMLInputElement>("board-input"), documents: byId<HTMLInputElement>("documents-input") };
let board: File | null = null, documents = new Map<string, Doc>(), worker: Worker | null = null, turn = 0, addresses: string[] = [];

/* ---------- What to check ---------- */

const task = () => new FormData(form).get("task") as Task;
function choose(next: Task) {
  for (const radio of form.querySelectorAll<HTMLInputElement>("[name=task]")) radio.checked = radio.value === next;
  for (const el of document.querySelectorAll<HTMLElement>("[data-for]")) el.hidden = el.dataset["for"] !== next;
}
form.addEventListener("change", (e) => { if ((e.target as HTMLInputElement).name === "task") { halt(); choose(task()); } });

const size = (n: number) => (n < 1e6 ? `${Math.ceil(n / 1e3)} KB` : `${(n / 1e6).toFixed(1)} MB`);
function list() {
  const item = (name: string, note: string, problem: string | null, remove: () => void, input: HTMLInputElement) => {
    const li = toDom(h("li", {}, h("span", {}, h("bdi", { class: "file" }, name), h("span", { class: "soft" }, ` ${note}`), problem && h("span", { class: "refused" }, ` ${problem}`)),
      h("button", { type: "button", class: "remove", "aria-label": `Remove ${name}` }, "Remove"))) as HTMLElement;
    li.querySelector("button")!.addEventListener("click", () => { remove(); list(); input.focus(); });
    return li;
  };
  byId("board-list").replaceChildren(...(board ? [item(board.name, size(board.size), null, () => { board = null; }, inputs.board)] : []));
  byId("documents-list").replaceChildren(...[...documents.values()].map((d) => item(d.name, d.segments ? "text already extracted" : size(d.size), refusal(d), () => documents.delete(d.name), inputs.documents)));
}
function add(files: Iterable<File>, to: "board" | "documents") {
  problem("");
  for (const file of files) {
    if (to === "board") board = file;
    else {
      if (documents.has(file.name)) problem(`There was already a document called ${file.name}. The one you added last is used.`);
      documents.set(file.name, { name: file.name, size: file.size, file });
    }
  }
  list();
}
for (const to of ["board", "documents"] as const) inputs[to].addEventListener("change", () => { add(inputs[to].files!, to); inputs[to].value = ""; });
// A drop anywhere counts. Without this, a file that misses its field would replace the page.
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => {
  e.preventDefault();
  const files = [...(e.dataTransfer?.files ?? [])], isBoard = (f: File) => task() === "memory" && /\.json$/i.test(f.name);
  if (files.some(isBoard)) add(files.filter(isBoard), "board");
  if (!files.every(isBoard)) add(files.filter((f) => !isBoard(f)), "documents");
});

/* ---------- Running ---------- */

function problem(message: string, field: Field = null) {
  const line = byId("problem");
  line.textContent = message;
  if (field) (field === "answer" ? text : inputs[field]).focus({ preventScroll: true });
  if (message) line.scrollIntoView({ block: "nearest" }); // on a phone it stands below the field
}
function step(message: string, at?: number, of?: number) {
  byId("step").textContent = message;
  if (progress.hidden) { progress.hidden = false; progress.scrollIntoView({ block: "nearest" }); } // a sample's button is far above it on a phone
  if (at === undefined) bar.removeAttribute("value"); else { bar.max = of!; bar.value = at; }
}
/** End whatever is running and clear the last result. */
function halt() {
  turn++;
  worker?.terminate();
  worker = null;
  progress.hidden = true;
  results.replaceChildren();
  for (const a of addresses.splice(0)) URL.revokeObjectURL(a);
  byId("status").textContent = "";
  problem("");
}

// GitHub Pages sends no policy with worker.js, and a worker started from its address would have none: it could connect
// anywhere. A worker started from a blob keeps this page's policy.
const boot = URL.createObjectURL(new Blob([`import ${JSON.stringify(new URL("./worker.js", import.meta.url).href)};`], { type: "text/javascript" }));

function start(job: Job) {
  halt();
  step("Starting");
  byId("status").textContent = "Checking";
  worker = new Worker(boot, { type: "module" });
  worker.addEventListener("message", ({ data }: MessageEvent<Reply>) => {
    if (data.kind === "step") step(data.text, data.at, data.of);
    else if (data.kind === "problem") { halt(); problem(data.text, data.field); }
    else if (data.kind === "result") { worker?.terminate(); worker = null; progress.hidden = true; show(data); } // pdf.js posts messages of its own
  });
  worker.addEventListener("error", () => { halt(); problem("The checker could not be loaded or ran out of memory. Reload the page and try again, or use the command line."); });
  worker.postMessage(job);
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const docs = [...documents.values()];
  if (task() === "memory") {
    if (!board) { halt(); problem("Choose the board file first, or check a sample.", "board"); return; }
    start({ task: "memory", board, documents: docs });
  } else if (!text.value.trim()) { halt(); problem("Paste the answer first, or check a sample.", "answer"); }
  else if (!docs.length) { halt(); problem("Add the documents that the chatbot was given.", "documents"); }
  else start({ task: "answer", text: text.value, documents: docs });
});
byId("stop").addEventListener("click", () => { halt(); byId("status").textContent = "Stopped"; form.querySelector<HTMLElement>("[type=submit]")!.focus(); });

function show({ view, streaks, saved, summary }: Extract<Reply, { kind: "result" }>) {
  results.replaceChildren(toDom(view));
  results.querySelector(".saves")!.replaceChildren(...saves(saved));
  const canvas = results.querySelector("canvas"), readout = results.querySelector<HTMLElement>(".readout");
  if (canvas && readout) {
    const claims = new Map(streaks.map((s) => [s.index, s]));
    mountSlab(canvas, streaks, ({ index, verdict }) => {
      const { id, claim } = claims.get(index)!;
      readout.replaceChildren(...[badge(verdict), " ", h("bdi", {}, id || "no ID"), ` #${index} `, h("bdi", {}, claim)].map(toDom));
    });
  }
  byId("status").textContent = summary;
  const heading = byId("result-title");
  heading.focus({ preventScroll: true });
  heading.scrollIntoView();
}
function saves(files: Saved[]): Node[] {
  const link = (attrs: Record<string, string>, label: string) => toDom(h("a", attrs, label));
  return files.flatMap(({ label, name, blob }) => {
    const href = URL.createObjectURL(blob);
    addresses.push(href);
    return [...(name.endsWith(".html") ? [link({ class: "button", href, target: "_blank" }, "Open the full report")] : []), link({ class: "button quiet", href, download: name }, `${label} (${size(blob.size)})`)];
  });
}

/* ---------- Samples ---------- */

async function sample(name: string) {
  const s = SAMPLES[name]!;
  halt();
  choose(s.task);
  step("Loading the sample");
  const mine = turn, get = async (path: string) => {
    const r = await fetch(new URL(`samples/${path}`, document.baseURI));
    if (!r.ok) throw new Error(String(r.status));
    return new File([await r.blob()], path.split("/").at(-1)!);
  };
  try {
    const [claims, texts, ...files] = await Promise.all([get(s.claims), s.extracted ? get(s.extracted) : null, ...(s.documents ?? []).map(get)]);
    const extracted: Record<string, { segments: string[]; sha256: string; bytes: number }> = texts ? JSON.parse(await texts.text()) : {}, words = await claims.text();
    if (mine !== turn) return; // something else was started meanwhile
    documents = new Map([...files.map((file): [string, Doc] => [file.name, { name: file.name, size: file.size, file }]), ...Object.entries(extracted).map(([n, { segments, sha256, bytes }]): [string, Doc] => [n, { name: n, size: bytes, segments, sha256 }])]);
    if (s.task === "memory") board = claims; else text.value = words.trim();
    list();
    form.requestSubmit();
  } catch {
    if (mine === turn) { halt(); problem("The sample could not be loaded. Check your connection, then choose it again."); }
  }
}
for (const b of form.querySelectorAll<HTMLElement>("[data-sample]")) b.addEventListener("click", () => sample(b.dataset["sample"]!));

function follow() {
  const name = location.hash.slice(1);
  if (Object.hasOwn(SAMPLES, name)) void sample(name);
  else if (name === "memory" || name === "answer") { halt(); choose(name); }
}
addEventListener("hashchange", follow);
choose(task()); // a browser may restore the choice when the reader comes back
follow();
