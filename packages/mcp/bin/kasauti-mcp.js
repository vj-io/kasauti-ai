#!/usr/bin/env node
// npm links a command only when its file exists at install time, and dist/ is made by the build. So this file is in git and dist/ is not.
import("../dist/index.js").catch((error) => {
  if (error?.code !== "ERR_MODULE_NOT_FOUND") throw error;
  console.error("kasauti-mcp: not built yet. Run npm run build in the repository, then try again.");
  process.exitCode = 2;
});
