# kasauti

Checks what an AI agent remembers, or an AI answer, against the documents it cites. It makes no model calls and runs offline.

```bash
npx kasauti check answer.md --sources documents/
npx kasauti gate .blackboard/<id>/state.json --sources documents/
```

`check` marks each sentence of an answer. `gate` checks an agent's memory and exits with code 1 when it holds unsupported facts, so a build can stop.
It reads `.docx`, `.xlsx`, `.pdf` with a text layer, `.eml`, `.txt` and `.md`. Run `npx kasauti --help` for the other commands.
`check` exits with 1 when a sentence is unsupported. With `--strict` it also fails on sentences it could not confirm.

"Supported" means that a passage of the cited document contains the facts and most of the words. It does not mean that the statement is correct.
An invented statement with no document, number or section in it is not caught. The [project page](https://github.com/vj-io/kasauti-ai) has the results and all limits.

MIT licence. The licences of bundled packages are in `dist/THIRD_PARTY_LICENSES.txt`.
