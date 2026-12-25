# kasauti-mcp

An MCP server that checks an agent's blackboard against its source documents. It runs beside
[`@iqidis/blackboard-mcp`](https://www.npmjs.com/package/@iqidis/blackboard-mcp) and reads the same `.blackboard/` folder. It makes no model calls and uses no network.

```json
{
  "mcpServers": {
    "blackboard": { "command": "npx", "args": ["-y", "@iqidis/blackboard-mcp"] },
    "kasauti": { "command": "npx", "args": ["-y", "kasauti-mcp"] }
  }
}
```

To run it from a clone, use `"command": "node", "args": ["/path/to/kasauti-ai/packages/mcp/bin/kasauti-mcp.js"]`.

| Tool | What it does |
|---|---|
| `ks_assay` | Checks every entry and writes the result beside the board, in `kasauti.json` |
| `ks_flagged` | Lists the entries that the sources do not support, worst first |
| `ks_explain` | Shows one entry beside the nearest passages |
| `ks_safe_context` | Gives the supported entries to answer from, and says what was withheld and why |
| `ks_gate` | Passes or fails the board against a policy |
| `ks_check_text` | Checks a drafted answer sentence by sentence |
| `ks_tag` | Writes verdict tags to the board, only with `confirm: true` |

It reads only files inside the project folder. "Supported" means that a passage of the cited document contains the facts and most of the words, not that the
statement is correct. The [project page](https://github.com/vj-io/kasauti-ai) has the results and all limits.

MIT licence. The licences of bundled packages are in `dist/THIRD_PARTY_LICENSES.txt`.
