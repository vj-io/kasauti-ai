// Renders src/social.png, the picture that link previews show, from the first screen of the built home page.
// Run after a change to it: node site/build.mjs && node site/social.mjs && node site/build.mjs
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { serve } from "./test/serve.mjs";

const site = await serve(), browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: "light", reducedMotion: "reduce", bypassCSP: true });
await page.goto(site.url);
await page.addStyleTag({ content: `
  html { font-size: 21px; overflow: hidden; } body { padding: 0 48px; max-width: none; }
  nav, .lead, .opening .button, .remembers .reasons, .readout, .key { display: none !important; }
  .bar { border: 0; padding-top: 22px; } main { padding-top: 0; } .headline { font-size: 76px; }
  .touchstone { position: relative; margin-top: 44px; height: 400px; } .says { z-index: 1; }
  .touchstone .slab { position: absolute; left: 5px; bottom: 0; width: 640px; height: 172px; }` });
await page.locator("#slab canvas[data-state=settled]").waitFor();
await page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 300)))); // the slab redraws at its new width
await page.screenshot({ path: fileURLToPath(new URL("src/social.png", import.meta.url)) });
await browser.close();
await site.close();
