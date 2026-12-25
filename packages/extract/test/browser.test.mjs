// The browser bundle, in Chromium, under a policy that allows scripts from the page's own address and nothing else.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { extractBytes } from "../dist/index.js";
import { docx, p, pdf } from "./make.mjs";

const fixture = (name) => readFileSync(new URL(`fixtures/${name}`, import.meta.url));

test("browser: the bundle reads every zip and PDF fixture as Node does, from a nested path, without other requests", async (t) => {
  // Playwright ends the process when it is loaded on an older Node.
  if (Number(process.versions.node.split(".")[0]) < 20) return t.skip("Playwright needs Node 20 or later.");
  const { chromium } = await import("playwright");
  const browser = await chromium.launch().catch(() => null);
  if (!browser) return t.skip("Chromium is not installed. Run: npx playwright install chromium");
  t.after(() => browser.close());

  const { outputFiles, metafile } = await build({
    stdin: { contents: 'import { extractBytes } from "../dist/index.js"; window.extractBytes = extractBytes;', resolveDir: fileURLToPath(new URL(".", import.meta.url)) },
    entryNames: "page", outdir: "/", write: false, metafile: true, logLevel: "silent",
    bundle: true, splitting: true, platform: "browser", format: "esm", target: "es2022",
    external: ["fs", "http", "https", "url", "canvas", "path2d"], // pdf.js asks for these in Node only
  });
  const inputs = Object.keys(metafile.inputs);
  assert.ok(inputs.some((i) => i.endsWith("inflate.browser.js")) && !inputs.some((i) => i.endsWith("inflate.node.js")));

  const files = new Map(outputFiles.map((f) => [`/a/b/${basename(f.path)}`, f.contents])), asked = [];
  const server = createServer((request, response) => {
    asked.push(request.url);
    response.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'");
    const script = files.get(request.url);
    response.setHeader("Content-Type", script ? "text/javascript" : "text/html").end(script ?? '<!doctype html><link rel="icon" href="data:,"><script type="module" src="page.js"></script>');
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/a/b/`);
  await page.waitForFunction(() => window.extractBytes);
  const read = (name, bytes = fixture(name)) => page.evaluate(([n, data]) => window.extractBytes(n, Uint8Array.from(atob(data), (c) => c.charCodeAt(0))).catch((e) => e.message),
    [name, Buffer.from(bytes).toString("base64")]);

  for (const name of ["libreoffice.docx", "libreoffice.xlsx"]) assert.deepEqual(await read(name), await extractBytes(name, fixture(name)));
  assert.deepEqual(asked, ["/a/b/", "/a/b/page.js"]); // pdf.js is not loaded until a PDF is read
  assert.deepEqual(await read("chromium.pdf"), await extractBytes("chromium.pdf", fixture("chromium.pdf")));
  assert.match(await read("image-only.pdf"), /holds no text, only images/);

  // The limits hold with the browser's own decompression too.
  const big = Buffer.alloc(210 * 1024 * 1024, 0x20);
  assert.match(await read("liar.docx", docx(p("x"), [["word/header1.xml", big, { size: 1000, crc: 0 }]])), /damaged or incomplete/);
  const twice = pdf([big.toString("latin1")], { filter: "/Filter[/FlateDecode/FlateDecode]", pack: (b) => deflateSync(deflateSync(b)) });
  assert.match(await read("twice.pdf", twice), /unpacks to more than 200 MB/);
  assert.ok(asked.length > 2 && asked.slice(1).every((url) => files.has(url)), asked.join(" "));
});
