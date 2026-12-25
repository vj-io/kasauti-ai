// Bundle the two executables, so that `npx kasauti` installs no dependencies.
import { build } from "esbuild";
import { chmodSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { buildPlugin } from "../packages/mcp/build-plugin.mjs";
import { noCanvas, writeLicences } from "./bundling.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
await Promise.all(["cli", "mcp"].map(async (name) => {
  const outdir = join(root, "packages", name, "dist");
  rmSync(outdir, { recursive: true, force: true }); // chunk names carry a hash, so old ones would stay behind
  const { metafile } = await build({
    metafile: true, absWorkingDir: root,
    entryPoints: [join(root, "packages", name, "src", "index.ts")], outdir,
    bundle: true, splitting: true, platform: "node", format: "esm", target: "node18", legalComments: "linked",
    alias: noCanvas,
    banner: { js: '#!/usr/bin/env node\nimport { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
  });
  writeLicences(metafile, outdir);
  chmodSync(join(outdir, "index.js"), 0o755);
}));
await buildPlugin();
