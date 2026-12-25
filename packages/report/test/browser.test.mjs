// The report in a real browser, from file://. Needs the Chromium that matches the installed Playwright.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright";
import { assay } from "@kasauti/core";
import { renderReport } from "../dist/index.js";
import { flagship, flagshipHtml, hostile, input } from "./fixtures.mjs";

const browser = await chromium.launch().catch((error) => {
  // Skipping in CI would look like a pass, so there it is a failure.
  if (process.env.CI) throw error;
  return null;
});
const skip = browser ? false : "Chromium is not installed. Run `npx playwright install chromium`, or set PLAYWRIGHT_BROWSERS_PATH.";
const dir = mkdtempSync(join(tmpdir(), "kasauti-report-"));
const file = (name, html) => { const path = join(dir, `${name}.html`); writeFileSync(path, html); return pathToFileURL(path).href; };
let url, bad;
before(() => { url = file("flagship", flagshipHtml); bad = file("hostile", renderReport(hostile())); });
after(async () => { await browser?.close(); rmSync(dir, { recursive: true }); });

/** Open a view in its own context, with every page error and policy violation collected. */
async function open(t, href, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", ...options });
  t.after(() => context.close());
  const page = await context.newPage(), problems = [], requests = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") problems.push(m.text()); });
  page.on("dialog", (d) => { problems.push(`dialog: ${d.message()}`); d.dismiss(); });
  page.on("request", (r) => requests.push(r.url()));
  await page.goto(href);
  if (options.javaScriptEnabled !== false) await page.locator("html.ready").waitFor();
  return { page, problems, requests };
}
/** Change the view inside one page, and wait until it has been drawn. */
async function show(page, hash) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  const id = /^#entry-/.test(hash) ? "entry" : /^#(\w+)/.exec(hash)[1];
  await page.locator(`#${id}:not([hidden])`).waitFor();
  if (id === "entry") await page.locator(`#entry h1 .id`, { hasText: hash.replace("#entry-", "#") }).waitFor();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}
const VIEWS = ["#summary", "#flagged", "#trace", "#entries", "#entry-112", "#entry-2365", "#entry-7"];

test("it loads from a file, requests nothing else and cannot connect", { skip }, async (t) => {
  let hits = 0;
  const server = createServer((_, res) => { hits++; res.end("x"); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const { page, problems, requests } = await open(t, url);
  for (const view of VIEWS) await show(page, view);
  assert.deepEqual(problems, [], "no error and no policy violation");
  assert.deepEqual(requests.filter((r) => !r.startsWith("data:")), [url]);
  assert.deepEqual(await page.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, "")).sort().filter((f, i, a) => a.indexOf(f) === i)),
    ["Anek Devanagari", "Anek Latin", "STIX Two Text"], "the inlined fonts are in use");
  // The control: the same page, told to connect, load and run something, is stopped by its own policy.
  const blocked = await page.evaluate(async (port) => {
    const seen = [];
    document.addEventListener("securitypolicyviolation", (e) => seen.push(e.effectiveDirective));
    await fetch(`http://127.0.0.1:${port}/`).catch(() => {});
    const image = new Image();
    image.src = `http://127.0.0.1:${port}/x.png`;
    const script = document.createElement("script");
    script.textContent = "window.pwned = 1";
    document.body.append(image, script);
    await new Promise((r) => setTimeout(r, 300));
    return { seen, pwned: window.pwned };
  }, server.address().port);
  assert.deepEqual(blocked.seen.sort(), ["connect-src", "img-src", "script-src-elem"]);
  assert.equal(blocked.pwned, undefined);
  assert.equal(hits, 0, "the server was never reached");
});

test("hostile content stays inert in every view", { skip }, async (t) => {
  const { page, problems } = await open(t, bad, { viewport: { width: 320, height: 700 } });
  for (const view of ["#summary", "#flagged", "#trace", "#entries", ...hostile().board.entries.map((_, i) => `#entry-${i}`)]) {
    await show(page, view);
    const state = await page.evaluate(() => ({
      pwned: window.pwned, images: document.images.length, scripts: document.scripts.length,
      over: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth,
      raw: /[\u202a-\u202e\u2066-\u2069\u0000]/.test(document.body.innerText),
    }));
    assert.deepEqual(state, { pwned: undefined, images: 0, scripts: 2, over: 0, raw: false }, view);
  }
  assert.deepEqual(problems, []);
  await show(page, "#entry-0");
  assert.match(await page.locator("#entry .big").innerText(), /<\/script><img src=x onerror=/, "the text is shown as written");
  await show(page, "#entry-1");
  assert.match(await page.locator("#entry .big").innerText(), /\[U\+202E\].*\[U\+0000\]/s);
  await show(page, "#entry-2");
  assert.equal((await page.locator("#entry .big").innerText()).match(/W/g).length, 100_000, "a long claim is shown in full");
  await show(page, "#entry-4");
  assert.match(await page.locator("#entry .documents").innerText(), /__proto__/);
});

test("a very long word does not freeze the page", { skip }, async (t) => {
  const words = { Latin: "W", Devanagari: "क", digits: "5," };
  const board = { task: "", entries: Object.values(words).map((w) => ({ id: w.repeat(3000), type: "observation", content: w.repeat(100_000 / w.length), source: { document: "a.txt", section: null, evidence: w.repeat(50_000) }, worker: w.repeat(3000), iteration: 0, confidence: 1, status: "active", supports: [] })) };
  const sources = { "a.txt": Object.values(words).map((w) => w.repeat(50_000)) };
  const { page } = await open(t, file("long", renderReport({ board, sources, result: assay(board, sources), title: "long" })), { viewport: { width: 320, height: 700 } });
  for (const [i, name] of Object.keys(words).entries()) {
    const begun = Date.now();
    await show(page, `#entry-${i}`);
    t.diagnostic(`${name}: ${Date.now() - begun} ms`);
    assert.ok(Date.now() - begun < 15_000); // minutes without the two rules this guards; generous for a busy machine
  }
});

test("both chains can be read end to end, by position and not only by ID", { skip }, async (t) => {
  const { page } = await open(t, `${url}#trace`);
  for (const [root, ...steps] of [[112, 2353, 2365, 2398], [108, 2351, 2363, 2398]]) {
    let at = page.locator(`#trace-${root}`);
    const values = root === 112 ? /\$50,000|\$50k/ : /\$250,000|\$250k/;
    for (const step of [root, ...steps]) {
      if (step !== root) at = at.locator(`> .steps > li[data-index="${step}"]`);
      const tile = at.locator("> .tile");
      assert.equal(await tile.count(), 1, `#${step} follows in chain #${root}`);
      await tile.scrollIntoViewIfNeeded();
      assert.ok(await tile.isVisible());
      assert.match(await tile.locator(".tile-head a").innerText(), new RegExp(`${flagship.board.entries[step].id}\\s#${step}$`));
      assert.match(await tile.locator("mark.m-missing").first().innerText(), values);
    }
  }
  assert.match(await page.locator('#trace-112 li[data-index="2365"] > .why').innerText(), /lists e865 as its support, an ID that 2 entries share/);
});

test("the keyboard alone goes from the summary to a trace, and back", { skip }, async (t) => {
  const { page } = await open(t, url);
  const focus = () => page.evaluate(() => { const a = document.activeElement; const o = getComputedStyle(a); return { href: a.getAttribute("href"), text: a.textContent, ring: o.outlineStyle !== "none" && parseFloat(o.outlineWidth) >= 2 }; });
  const tabTo = async (href) => {
    for (let i = 0; i < 60; i++) { await page.keyboard.press("Tab"); const f = await focus(); assert.ok(f.ring, `focus is visible on ${f.text}`); if (f.href === href) return; }
    assert.fail(`Tab never reached ${href}`);
  };
  await page.keyboard.press("Tab");
  assert.equal((await focus()).text, "Skip to content");
  await tabTo("#flagged");
  await page.keyboard.press("Enter");
  await page.locator("#flagged:not([hidden])").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.id), "flagged-title", "focus moves to the new view");
  await tabTo("#entry-112");
  await page.keyboard.press("Enter");
  await page.locator("#entry:not([hidden])").waitFor();
  await tabTo("#trace-112");
  await page.keyboard.press("Enter");
  await page.locator("#trace:not([hidden])").waitFor();
  assert.equal((await focus()).href, "#entry-112", "focus is on the first link of that chain");
  const box = await page.locator("#trace-112 > .tile").boundingBox();
  assert.ok(box.y >= -1 && box.y < 900, `the chain is on screen (${box.y})`);
  await page.goBack();
  await page.goBack();
  await page.locator("#flagged:not([hidden])").waitFor();
  assert.equal((await focus()).href, "#entry-112", "back returns to the row that was opened");
});

test("filters live in the address, and back restores filter and place", { skip }, async (t) => {
  const { page } = await open(t, `${url}#flagged`);
  await page.locator("#flagged select[name=verdict]").selectOption("ungrounded");
  assert.equal(await page.locator("#flagged .status").innerText(), `${flagship.result.summary.observations_ungrounded} of 134 entries`);
  await page.locator("#flagged input[name=q]").fill("sale and leaseback");
  const shown = await page.locator("#flagged .row:visible").count();
  assert.ok(shown > 5 && shown < 77, `${shown} rows`);
  assert.match(page.url(), /#flagged\?verdict=ungrounded&q=sale\+and\+leaseback$/);
  const last = page.locator("#flagged .row:visible a").last();
  await last.scrollIntoViewIfNeeded();
  assert.ok((await page.evaluate(() => scrollY)) > 300);
  const opened = await last.getAttribute("href");
  await last.click();
  await page.locator("#entry:not([hidden])").waitFor();
  assert.equal(await page.evaluate(() => scrollY), 0);
  await page.goBack();
  await page.locator("#flagged:not([hidden])").waitFor();
  assert.equal(await page.locator("#flagged .row:visible").count(), shown);
  const place = await page.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return { href: document.activeElement.getAttribute("href"), seen: r.top >= -1 && r.bottom <= innerHeight + 1 }; });
  assert.deepEqual(place, { href: opened, seen: true }, "the row that was opened is on screen and has focus");
  await page.locator("#flagged input[name=q]").fill("no such words");
  assert.ok(await page.locator("#flagged .empty").isVisible());
});

test("all entries: few rows exist at a time, and every entry can be reached", { skip }, async (t) => {
  const { page } = await open(t, `${url}#entries`);
  const rows = page.locator("#entries .window li"), total = flagship.result.entries.length, seen = new Set();
  let most = 0;
  for (let y = 0, end = 1; y < end; y += 800) {
    const step = await page.evaluate(async (top) => {
      scrollTo(0, top);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return { end: document.documentElement.scrollHeight, rows: [...document.querySelectorAll("#entries .window li")].map((li) => [li.querySelector("a").getAttribute("href"), li.getAttribute("aria-posinset")]) };
    }, y);
    end = step.end;
    most = Math.max(most, step.rows.length);
    for (const [href] of step.rows) seen.add(href);
  }
  assert.equal(seen.size, total);
  assert.ok(most < 60, `${most} rows at most`);
  // The row after the focused one exists at once, so a fast Tab cannot fall off the end between two frames.
  await page.evaluate(() => scrollTo(0, 0));
  await page.locator('#entries a[href="#entry-0"]').waitFor();
  assert.equal(await page.evaluate(() => {
    let row = document.querySelector('#entries a[href="#entry-0"]').parentElement;
    for (let i = 0; i < 50 && row; i++) { row.firstElementChild.focus(); row = row.nextElementSibling; }
    return row?.firstElementChild.getAttribute("href");
  }), "#entry-50");
  // Tab walks past the rows that existed at first.
  await page.evaluate(() => scrollTo(0, 0));
  await page.locator('#entries a[href="#entry-0"]').focus();
  for (let i = 0; i < 50; i++) await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("href")), "#entry-50");
  await page.locator("#entries select[name=verdict]").selectOption("tainted");
  assert.equal(await rows.count(), 5);
  await page.locator("#entries select[name=type]").selectOption("calculation");
  assert.equal(await rows.count(), 2);
});

test("the acid test runs once, and not under reduced motion", { skip }, async (t) => {
  const state = (page) => page.locator("#slab canvas").getAttribute("data-state");
  const { page } = await open(t, url, { reducedMotion: "no-preference" });
  await page.locator("#slab canvas[data-state=testing]").waitFor();
  await page.locator("#slab canvas[data-state=settled]").waitFor();
  await show(page, "#trace");
  await show(page, "#summary");
  assert.equal(await state(page), "settled", "coming back does not run it again");
  const calm = await open(t, url);
  await calm.page.evaluate(() => { window.states = []; new MutationObserver(() => window.states.push(document.querySelector("#slab canvas").dataset.state)).observe(document.querySelector("#slab canvas"), { attributes: true }); });
  await calm.page.locator("#slab canvas[data-state=settled]").waitFor();
  assert.ok(!(await calm.page.evaluate(() => window.states)).includes("testing"));
});

test("a streak can be read and opened, and the slab has a text equivalent", { skip }, async (t) => {
  const { page } = await open(t, url);
  const canvas = page.locator("#slab canvas");
  await page.locator("#slab canvas[data-state=settled]").waitFor();
  assert.match(await canvas.getAttribute("aria-label"), /^2,044 observations in board order: 1,824 supported, .*77 unsupported/);
  await canvas.hover({ position: { x: 20, y: 30 } });
  const first = await page.locator("#slab .readout a").getAttribute("href");
  assert.equal(first, `#entry-${flagship.board.entries.findIndex((e) => e.type === "observation") + 1}`.replace(/\d+$/, (n) => first.match(/\d+/)[0]));
  assert.equal(flagship.board.entries[Number(first.match(/\d+/)[0])].type, "observation");
  await canvas.click({ position: { x: 20, y: 30 } });
  await page.locator("#entry:not([hidden])").waitFor();
  assert.ok(page.url().endsWith(first));
});

test("nothing overflows sideways at 320, 768 and 1440 px, or at 200% text", { skip }, async (t) => {
  const { page } = await open(t, url);
  const over = () => page.evaluate(() => {
    const root = document.documentElement, width = root.clientWidth;
    const out = [...document.querySelectorAll("main *, header *, footer *")].filter((el) => el.getClientRects().length && !el.closest(".scroll, svg") && getComputedStyle(el).position !== "absolute" && el.getBoundingClientRect().right > width + 1);
    return { page: Math.max(root.scrollWidth, document.body.scrollWidth) - width, elements: out.slice(0, 3).map((el) => `${el.tagName}.${el.className} ${el.textContent.slice(0, 40)}`) };
  });
  let checked = 0;
  for (const [width, text] of [[320, 100], [768, 100], [1440, 100], [320, 200], [1440, 200]]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}%`; }, text);
    for (const view of VIEWS) { await show(page, view); checked++; assert.deepEqual(await over(), { page: 0, elements: [] }, `${view} at ${width} px, ${text}% text`); }
  }
  assert.equal(checked, 35);
  await page.evaluate(() => { const wide = document.createElement("p"); wide.style.width = "3000px"; wide.textContent = "wide"; document.querySelector("#entry").append(wide); });
  assert.ok((await over()).page > 0, "the control overflows");
});

/** Contrast of every visible text node against the nearest opaque background. */
const contrast = () => {
  const pen = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  const rgba = (css) => { pen.clearRect(0, 0, 1, 1); pen.fillStyle = "#000"; pen.fillStyle = css; pen.fillRect(0, 0, 1, 1); return [...pen.getImageData(0, 0, 1, 1).data]; };
  const light = ([r, g, b]) => [r, g, b].map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const seen = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    if (!n.data.trim() || !el.getClientRects().length || el.closest("script, style, option")) continue;
    let back = el;
    while (back && rgba(getComputedStyle(back).backgroundColor)[3] < 255) back = back.parentElement;
    const style = getComputedStyle(el), a = light(rgba(style.color)), b = light(rgba(getComputedStyle(back ?? document.documentElement).backgroundColor));
    const size = parseFloat(style.fontSize), large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    seen.push({ text: n.data.trim().slice(0, 40), ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), need: large ? 3 : 4.5 });
  }
  return { checked: seen.length, low: seen.filter((s) => s.ratio < s.need).slice(0, 5) };
};

test("text has enough contrast on every surface, light, dark and in print", { skip }, async (t) => {
  for (const [colorScheme, media] of [["light", "screen"], ["dark", "screen"], ["dark", "print"]]) {
    const { page } = await open(t, url, { colorScheme });
    await page.emulateMedia({ media });
    let checked = 0;
    for (const view of VIEWS) {
      await show(page, view);
      const result = await page.evaluate(contrast);
      assert.deepEqual(result.low, [], `${view}, ${colorScheme} ${media}`);
      checked += result.checked;
    }
    t.diagnostic(`${colorScheme} ${media}: ${checked} pieces of text`);
    assert.ok(checked > 1000);
    await page.evaluate(() => { document.querySelector("#entry h1").style.color = getComputedStyle(document.documentElement).backgroundColor; });
    assert.ok((await page.evaluate(contrast)).low.length > 0, "the control is caught");
  }
});

test("controls are at least 44 px high", { skip }, async (t) => {
  const { page } = await open(t, url, { viewport: { width: 390, height: 844 } });
  let checked = 0;
  for (const view of ["#flagged", "#entries"]) {
    await show(page, view);
    for (const box of await page.locator("nav a:visible, select:visible, input:visible, .claim-link:visible, .window a").evaluateAll((all) => all.map((el) => { const r = el.getBoundingClientRect(); return { h: r.height, w: r.width, text: el.textContent.slice(0, 30) }; }))) {
      checked++;
      assert.ok(box.h >= 44 && box.w >= 44, JSON.stringify(box));
    }
  }
  assert.ok(checked > 100, `${checked} controls`);
});

test("without JavaScript the certificate is still there, and its links work", { skip }, async (t) => {
  const { page } = await open(t, url, { javaScriptEnabled: false });
  for (const text of ["77 of 2,044 remembered facts", "Limits of this check", "The arrangement fee is"]) assert.ok(await page.getByText(text).first().isVisible(), text);
  assert.equal(await page.locator("#flagged .row:visible").count(), 134);
  assert.equal(await page.locator("form:visible, #entries:visible, canvas:visible").count(), 0, "no control that does nothing");
  const dead = await page.locator("a:visible").evaluateAll((all) => all.map((a) => a.getAttribute("href")).filter((h) => !h.startsWith("#entries") && !document.getElementById(h.slice(1))));
  assert.deepEqual(dead, []);
  await page.locator('#trace a[href="#entry-2365"]').first().click();
  assert.ok(await page.locator("li#entry-2365").evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= -1 && r.top < innerHeight; }), "a link leads to the flagged row");
});

test("printed on A4, every view fits the width of the paper", { skip }, async (t) => {
  const { page } = await open(t, url, { viewport: { width: 680, height: 1000 } }); // A4 less 15 mm margins, at 96 px an inch
  await page.emulateMedia({ media: "print" });
  // Nothing scrolls on paper, so unlike the test above this one looks inside scrolling containers too.
  const cut = () => page.evaluate(() => [...document.querySelectorAll("main *")].filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((el) => `${el.tagName} ${el.textContent.slice(0, 30)}`).slice(0, 3));
  for (const view of VIEWS) { await show(page, view); assert.deepEqual(await cut(), [], view); }
  await show(page, "#summary");
  assert.equal(await page.locator("#summary th[scope=col]").count(), 8);
  await page.evaluate(() => { document.querySelector("#summary th[scope=col]").style.minWidth = "700px"; });
  assert.ok((await cut()).length > 0, "the control is caught");
});

test("renderReport runs in a browser and writes the same file", { skip }, async (t) => {
  const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL("../dist/index.js", import.meta.url))], bundle: true, write: false, format: "iife", globalName: "kasauti", platform: "browser" });
  const { page } = await open(t, url), small = input("ucc-liens");
  const html = await page.evaluate(`${outputFiles[0].text}; kasauti.renderReport(${JSON.stringify(small)})`);
  assert.ok(html.length > 300_000);
  assert.equal(html, renderReport(small));
});

test("print shows every entry and no controls", { skip }, async (t) => {
  const { page } = await open(t, `${url}#entries`);
  await page.emulateMedia({ media: "print" });
  await page.evaluate(() => dispatchEvent(new Event("beforeprint")));
  assert.equal(await page.locator("#entries .window li").count(), 2400);
  assert.equal(await page.locator("nav:visible, form:visible").count(), 0);
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  assert.ok((await page.locator("#entries .window li").count()) < 100);
});

test("other boards render, including one with nothing unsupported and one with nothing at all", { skip }, async (t) => {
  for (const name of ["safe-agreement", "sanctions", "ucc-liens", "merger-remedies"]) {
    const { page, problems } = await open(t, file(name, renderReport({ ...input(name), sourceText: name !== "sanctions" })));
    for (const view of ["#summary", "#flagged", "#trace", "#entries", "#entry-30"]) await show(page, view);
    assert.deepEqual(problems, [], name);
  }
  const empty = { board: { task: "", entries: [] }, sources: {}, title: "" };
  const { page, problems } = await open(t, file("empty", renderReport({ ...empty, result: assay(empty.board, empty.sources) })));
  assert.match(await page.locator("h1:visible").innerText(), /nothing was checked/);
  for (const view of ["#flagged", "#trace", "#entries", "#entry-0"]) if (view !== "#entry-0") await show(page, view); else await page.evaluate(() => { location.hash = "#entry-0"; });
  await page.getByText("No entry #0").waitFor();
  assert.deepEqual(problems, []);
});
