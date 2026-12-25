// Write this example's board with the real @iqidis/blackboard-mcp server, over stdio.
// The documents and entries were written for the example. Entries 5 and 6 state facts that the letter does not.
// Usage: node examples/home-loan/make.mjs
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = fileURLToPath(new URL(".", import.meta.url)), project = mkdtempSync(join(tmpdir(), "home-loan-"));
const client = new Client({ name: "example", version: "0" });
await client.connect(new StdioClientTransport({
  command: process.execPath, args: [join(here, "../../node_modules/@iqidis/blackboard-mcp/dist/index.js")], cwd: project,
  env: { PATH: process.env.PATH, BLACKBOARD_MCP_OUTPUT: "json" },
}));
const call = async (name, args) => {
  const r = await client.callTool({ name, arguments: args });
  if (r.isError) throw new Error(`${name}: ${r.content[0].text}`);
  return JSON.parse(r.content[0].text);
};

try {
  const id = (await call("bb_create", { task: "Tell the borrowers what this home loan costs and what to watch for." })).blackboard_id;
  for (const name of ["sanction-letter.txt", "valuation-report.md"])
    await call("bb_add_document", { blackboard_id: id, name, text: readFileSync(join(here, "documents", name), "utf8") });
  const seen = (content, section, document = "doc_1") => ({ type: "observation", content, source: { document, section }, confidence: 1 });
  await call("bb_add_entries", { blackboard_id: id, worker_id: "reader", entries: [
    seen("The bank has sanctioned a home loan of Rs 48.5 lakh for the purchase of the flat.", "1. Loan amount"),
    seen("The loan carries a floating rate of 8.65% per annum, reset every three months.", "2. Interest"),
    seen("The loan is repayable in 240 monthly instalments of Rs 42,551 each.", "3. Repayment"),
    seen("The sanction lapses if the first disbursement is not taken within 90 days.", "9. Validity"),
    seen("A processing fee of Rs 24,250 is payable before disbursement.", "4. Processing fee"),
    seen("A prepayment charge of 2.5% is payable on the outstanding amount.", "5. Prepayment"),
    seen("The fair market value of the flat is Rs 64,75,000.", "Valuation report", "doc_2"),
  ] });
  await call("bb_add_entries", { blackboard_id: id, worker_id: "analyst", entries: [
    { type: "calculation", content: "The processing fee of Rs 24,250 is 0.5% of the loan amount.", supports: ["e5"], confidence: 0.95 },
    { type: "analysis", content: "The borrowers should not plan to prepay early, because the prepayment charge of 2.5% cancels most of the interest saved.", supports: ["e6"], confidence: 0.95 },
  ] });
  mkdirSync(join(here, "board"), { recursive: true });
  copyFileSync(join(project, ".blackboard", id, "state.json"), join(here, "board/state.json"));
  console.log(`wrote examples/home-loan/board/state.json (blackboard ${id})`);
} finally {
  await client.close();
  rmSync(project, { recursive: true, force: true });
}
