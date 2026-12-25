// Serves site/dist under a sub-path on 127.0.0.1, as GitHub Pages does, with no policy header: the pages must bring their own.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const DIST = fileURLToPath(new URL("../dist/", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".md": "text/markdown; charset=utf-8", ".txt": "text/plain; charset=utf-8" };

/** @param {(path: string, body: Buffer) => string | Buffer} edit changes a file on its way out, for the controls */
export async function serve(edit = (_, body) => body) {
  const base = "/kasauti-ai/", seen = [];
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
    seen.push({ method: req.method, path });
    const name = path.slice(base.length) || "index.html";
    const body = path.startsWith(base) && !name.includes("..") ? await readFile(join(DIST, name)).catch(() => null) : null;
    if (!body) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "content-type": TYPES[extname(name)] ?? "application/octet-stream" }).end(edit(name, body));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}${base}`, seen, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
