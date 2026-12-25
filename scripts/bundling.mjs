// What both bundle builds share: the stand-in for pdf.js's drawing packages, and the licences of everything
// that esbuild put into a bundle, so that the bundle can be passed on.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const stub = join(root, "scripts/no-canvas.js");
/** For esbuild's `alias`. */
export const noCanvas = { canvas: stub, path2d: stub };

/** Write <outdir>/THIRD_PARTY_LICENSES.txt. A bundled package without a licence file stops the build. */
export function writeLicences(metafiles, outdir) {
  const inputs = [...new Set(metafiles.flatMap((m) => Object.keys(m.inputs)))];
  const packages = [...new Set(inputs.flatMap((i) => /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(i)?.[0] ?? []))].sort();
  const parts = packages.map((dir) => {
    const file = readdirSync(join(root, dir)).find((f) => /^licen[cs]e/i.test(f));
    if (!file) throw new Error(`${dir} is bundled and has no licence file. Check its licence before shipping it.`);
    const { name, version } = JSON.parse(readFileSync(join(root, dir, "package.json"), "utf8"));
    return `${name} ${version}\n\n${readFileSync(join(root, dir, file), "utf8").trim()}`;
  });
  // The report carries its two typefaces inside its style sheet.
  if (inputs.some((i) => i.includes("packages/report/"))) for (const f of readdirSync(join(root, "design/fonts")).filter((f) => /OFL|licen[cs]e/i.test(f)).sort()) parts.push(`Typeface: ${f}\n\n${readFileSync(join(root, "design/fonts", f), "utf8").trim()}`);
  if (existsSync(outdir)) writeFileSync(join(outdir, "THIRD_PARTY_LICENSES.txt"), parts.join(`\n\n${"-".repeat(80)}\n\n`) + "\n");
  return packages.length;
}
