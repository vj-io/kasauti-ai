// Bundle the server and the hook into plugin/dist. An installed plugin is a copy of plugin/ alone, with no
// node_modules and no package.json, so each file is self-contained and named .mjs. The output is committed.
import { build } from "esbuild";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

export const buildPlugin = (outdir = join(root, "plugin/dist")) =>
  Promise.all(Object.entries({ server: "index.ts", hook: "hook.ts" }).map(([out, src]) => build({
    absWorkingDir: root,
    entryPoints: [join("packages/mcp/src", src)], outfile: join(outdir, `${out}.mjs`),
    bundle: true, platform: "node", format: "esm", target: "node18", legalComments: "eof", logLevel: "warning",
    banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
  })));

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await buildPlugin();
