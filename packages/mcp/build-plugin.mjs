// Bundle the server and the hook into plugin/dist. An installed plugin is a copy of plugin/ alone, with no
// node_modules and no package.json, so the files need nothing beside them and are named .mjs. The output is committed.
import { build } from "esbuild";
import { rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { noCanvas, writeLicences } from "../../scripts/bundling.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

export async function buildPlugin(outdir = join(root, "plugin/dist")) {
  rmSync(outdir, { recursive: true, force: true }); // chunk names carry a hash, so old ones would stay behind
  // One build for both entries: two builds would write the shared chunks over each other.
  const { metafile } = await build({
    absWorkingDir: root, metafile: true,
    entryPoints: { server: "packages/mcp/src/index.ts", hook: "packages/mcp/src/hook.ts" }, outdir, outExtension: { ".js": ".mjs" },
    splitting: true, chunkNames: "chunks/[name]-[hash]", // the PDF reader is loaded only when a PDF is read
    alias: noCanvas,
    bundle: true, platform: "node", format: "esm", target: "node18", legalComments: "eof", logLevel: "warning",
    banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
  });
  writeLicences(metafile, outdir);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await buildPlugin();
