// Check that relative Markdown links and backticked repository paths in tracked .md files exist.
// Usage: node scripts/check-links.mjs   (exit 1 when any target is missing)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Paths that a command creates on demand, so they are absent from a fresh clone.
const GENERATED = [
  "_work/",         // scripts/repro.sh downloads the public boards here
  "dist/",          // npm run build output
  "out/",           // report output folders named in the docs
  "bench/results/reference/", // scripts/repro.sh output, compared with bench/results/reference-expected/
  "bench/_data/",   // benchmark inputs written by bench runs
  "answers/",       // the absent-content probe: answers saved by hand by whoever runs it
  "india/",         // the same probe: Indian documents that whoever runs it supplies
  ".blackboard/",   // runtime store of the agent being checked, created by blackboard-mcp
];

const files = execFileSync("git", ["ls-files", "*.md"], { cwd: root, encoding: "utf8" })
  .split("\n").filter(Boolean)
  .filter((f) => !f.startsWith("docs/templates/")); // their links hold in the page made from them, which is checked

const LINK = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const CODE = /`([^`\n]+)`/g;
const PATH_LIKE = /^[A-Za-z0-9._\-\/*]+$/;
const FILE_OR_DIR = /(\.[A-Za-z0-9]+|\/)$/;  // ends in an extension or a slash: `a/b` is prose, not a path

const isGenerated = (p) => GENERATED.some((g) => p === g.replace(/\/$/, "") || p.startsWith(g));

// A glob passes when the directory before its first wildcard exists.
function repoPathExists(p) {
  if (p.includes("*")) {
    const dir = p.slice(0, p.indexOf("*")).replace(/[^/]*$/, "");
    return dir === "" || existsSync(join(root, dir));
  }
  return existsSync(join(root, p));
}

let checked = 0;
const broken = [];

for (const file of files) {
  const lines = readFileSync(join(root, file), "utf8").split("\n");
  let inFence = false;
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return; }
    if (inFence) return;
    const where = `${file}:${i + 1}`;

    for (const m of line.matchAll(LINK)) {
      const target = m[1].split("#")[0].split("?")[0];
      if (target === "" || /^[a-z]+:/i.test(target) || target.startsWith("/")) continue;
      checked++;
      if (!existsSync(resolve(dirname(join(root, file)), decodeURI(target)))) {
        broken.push(`${where}: link to '${m[1]}' does not exist`);
      }
    }

    if (file.startsWith("upstream-pr/")) return; // its paths are in the upstream repository
    for (const m of line.matchAll(CODE)) {
      let p = m[1].replace(/^\.\//, "");
      if (!PATH_LIKE.test(p) || p.startsWith("/") || p.startsWith("~")) continue;
      if (!p.includes("/") || !FILE_OR_DIR.test(p)) continue;
      if (isGenerated(p)) continue;
      checked++;
      if (!repoPathExists(p)) {
        broken.push(`${where}: path '${m[1]}' does not exist in the repository`);
      }
    }
  });
}

for (const b of broken) console.log(b);
console.log(`checked ${checked} links and paths in ${files.length} Markdown files; ${broken.length} broken`);
process.exit(broken.length > 0 ? 1 : 0);
