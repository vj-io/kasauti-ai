<!-- typed: 2.06 6.01 6.02 6.14 6.62 61 50,000 150,000 700,000 18 22 24 3.12 40 51 52 56 95 1 18.5 30 -->
<!-- This file is generated. Edit docs/templates/README.md, then run: node scripts/numbers.mjs --write -->

# Kasauti

![Beside each other: the agent remembers "The Borrower shall pay to the Administrative Agent an annual agency fee of $50,000". The document says "an annual administrative agent fee as set forth in the Fee Letter". Missing here: $50,000.](site/src/social.png)

**Was it ever true?** Kasauti checks what an AI agent remembers against the documents it cites. It makes no model calls,
runs offline and gives the same answer every time.

*Kasauti (कसौटी) is a touchstone: the black stone a goldsmith rubs a metal on to see whether it is gold.*

Agents now read a set of documents once, save what they learned to a shared memory (Irys calls it a blackboard, or board), and answer the next question from it.
Later steps check the answer against that memory. Nothing checks the memory against the documents.

## What it found

I ran it on the {{boards}} example boards published with [Irys Stateful Swarms](https://github.com/dl1683/irys-stateful-swarms).
One of them compares a draft credit agreement with a commitment letter. Its final report met {{flagship_lab}} criteria of a public legal benchmark.
In its memory, {{flagship_unsupported}} of {{flagship_observations}} recorded observations state a number or a section that is in none of the source documents.
Every one is stored with a confidence of {{lowest_confidence}} or higher.

| What the agent remembers | What the document says |
|---|---|
| "{{claim}}" | "{{clause}}" (Section 2.06) |

There is no $50,000 in any of the files. The invented fee was then compared with the real one, $150,000 a year, and became
a calculated exposure of $700,000 in the same memory.

**The final report contains none of this.** The step that wrote it left these entries out, so the benchmark score was fair. But an agent that keeps its
memory answers the next question from it. For {{exposed_raw}} of {{questions}} follow-up questions written for this case, the {{context_entries}} entries an agent
would retrieve include at least one unsupported one, and up to {{worst_raw}}. Through Kasauti's safe context, {{exposed_safe}} do.

**I then asked a model those {{questions}} questions**, three times each, under rules fixed before the first run. From the raw memory, {{c_raw_invented}} of {{c_per_arm}} answers stated an invented
fact. From the safe context, which holds the supported entries with their source passages, {{c_safe_invented}} of {{c_per_arm}} did. On {{c_controls}} control questions whose answers are in the documents, both got {{c_safe_right}} right.

This could be traced only because the Irys blackboard records every entry with its worker, step and section.

### Why it happened

The likely cause is in the input, before any model answers. The framework took each line of the contents page for a section. Of the {{reader_sections}} sections sent
to one reader, {{reader_sections_bare}} were a bare heading with no text, in a prompt that asked for at least {{findings_requested}} findings.

| What that reader was given | Observations it wrote | Unsupported |
|---|---:|---:|
| A heading from the contents page, no text | {{bare_observations}} | {{bare_unsupported}} |
| A section with its text | {{text_observations}} | {{text_unsupported}} |

This is an association on one document, not a controlled experiment. A small patch that stops it, with tests, is in [`upstream-pr/`](upstream-pr/README.md).

## Try it

**In the browser:** [vj-io.github.io/kasauti-ai](https://vj-io.github.io/kasauti-ai/) checks a memory or an answer against your documents. Your files stay in the browser tab.

**On your machine:** needs Node 18 or newer.

```bash
git clone https://github.com/vj-io/kasauti-ai && cd kasauti-ai
npm install && npm run build
```

`npm install` may report high severity vulnerabilities. They are in a package used by the Irys server, which only the tests run.

**Check an AI answer.** `examples/home-loan/` holds a bank's sanction letter and a chatbot's summary of it, both written for this example.

```bash
npx kasauti check examples/home-loan/answer.md --sources examples/home-loan/documents
```

```text
{{run check examples/home-loan/answer.md --sources examples/home-loan/documents}}
```

**Check an agent's memory.** The same facts, stored by the real `@iqidis/blackboard-mcp` server. The gate also finds the conclusions that were built on
the invented charges, and exits with code 1 so a build can stop.

```bash
npx kasauti gate examples/home-loan/board/state.json
```

```text
{{run gate examples/home-loan/board/state.json}}
```

**Repeat the finding above.** `bash scripts/repro.sh` downloads the public boards and their source documents and runs the Python reference on them. It needs Python with two packages: `python3 -m pip install python-docx openpyxl`.

## Where it runs

| | |
|---|---|
| Command line | `kasauti assay`, `gate`, `check`, `report`, `verify`, `lineage`, `anchors`, `cite-check` |
| MCP server | Beside `blackboard-mcp`, on the same store. `ks_safe_context` gives an agent only the entries its documents support, and says what was withheld. |
| Claude Code plugin | [`plugin/`](plugin/hooks/hooks.json) checks entries as they are written, through a hook, and tells the agent at once. |
| GitHub Action | [`action.yml`](action.yml) fails a job when the memory holds unsupported facts. |
| Browser | `site/` runs the same code on files that never leave the page. |

It reads `.docx`, `.xlsx`, `.pdf` with a text layer, `.eml`, `.txt` and `.md`. It never changes the agent's memory: results go to a separate file,
`kasauti.json`. The one exception is `ks_tag`, which writes tags only when it is told to confirm.

## How it decides

1. **Anchor.** Find the passage of the cited document that shares the most distinctive words and numbers with the entry.
2. **Check the hard facts.** Does the cited document exist? Is each number and section reference in a source, in any common written form
   (`₹48.5 lakh` and `Rs 48,50,000`, `175 bps` and `1.75%`)? Could a number be arithmetic on others that are?
3. **Trace.** Mark the conclusions that repeat an unsupported value, or rest on an unsupported entry through any number of steps.
4. **Withhold.** Give the agent the supported entries, and a list of what was left out and why. A conclusion with a number that is in no source and
   cannot be computed from its other numbers is left out too.

| Verdict | Meaning |
|---|---|
| Supported | A passage of the cited document contains the facts and most of the words |
| Unsupported | It cites a document that does not exist, or a number or section that is in no source |
| Weak, Unanchored, Possibly misattributed | Could not be confirmed. Too little overlap, a name found in no source, or a fact found only in another document. Read it yourself |
| Tainted | A conclusion that rests on an unsupported observation |

Anchoring uses integer arithmetic, so the output is byte-identical across runs and machines. The largest board, {{flagship_entries}} entries, takes about
{{seconds}} seconds ({{time_cpu}}, median of {{time_runs}} runs).

## Results

Every figure in this file is computed from `bench/results/` by [`scripts/numbers.mjs`](scripts/numbers.mjs). The build fails if one is out of date.

| Question | Result |
|---|---|
| Published boards: observations with an unsupported hard fact | {{unsupported}} of {{observations}}, on {{boards_with_unsupported}} of {{boards}} boards |
| Seeded errors: a wrong number, date, amount, section or document | {{absent_caught}} of {{absent_cases}} flagged as unsupported |
| Correct entries, restated or reformatted | {{control_flagged}} of {{control_cases}} flagged as unsupported |
| Invented sentences with no number in them | {{prose_ungrounded}} of {{prose_cases}} flagged as unsupported; {{prose_not_supported}} lose the "supported" verdict |
| A true statement that cites the wrong document | {{wrong_document}} lose the "supported" verdict |
| "Supported" entries that a blind check agrees with, for sections with text | {{blind_text}} (95% interval {{blind_text_interval}}) |
| The same, for entries filed under a bare heading | {{blind_bare}} (95% interval {{blind_bare_interval}}) |
| Follow-up questions where a model's answers state an invented fact (in at least two of three runs) | Raw memory {{c_raw_poisoned}} of {{c_targets}}, safe context {{c_safe_poisoned}} of {{c_targets}}, every document in full {{c_full_poisoned}} of {{c_targets}} |
| Control questions the model got right | Raw memory {{c_raw_right}} of {{c_controls}}, safe context {{c_safe_right}} of {{c_controls}}, every document in full {{c_full_right}} of {{c_controls}} |

Five things to know about these figures:

- The seeded errors change the features the check reads, so high recall there is expected. The rows below it say more.
- The first run flagged {{units_before}} correct restatements in other units. That was a defect. It is fixed, the same cases now give {{units_after}}, and
  [the first result is kept](bench/results/track_b_first_run.md).
- The blind check was done by two AI labellers who read the documents without seeing the verdicts, not by people. Each let the same third model review
  its labels once, so they are not fully independent. Because of its result for bare headings, those
  entries are now marked and kept out of the safe context.
- The test with a model used one board, one model (`{{c_model}}`) and {{c_targets}} questions chosen because the memory is wrong there, so it shows that this can happen, not how often.
  The scoring script also flagged {{c_safe_flagged}} safe-context answers; read one by one, they only cite paragraph numbers. The AI assistant that helped build this did that reading, not a person.
- The safe context is not a substitute for reading. The documents do answer four of those ten questions: the safe context gave the whole answer in {{c_safe_complete}} of {{c_answerable}} runs, the raw memory
  in {{c_raw_complete}}, and every document in full in {{c_full_complete}}, for {{c_full_over_safe}} times the input of the safe context.
  The safe context is itself {{c_safe_over_raw}} times the input of the raw memory, because it carries source passages; the test does not separate their effect from that of the check. When its passages did not hold the answer, the model said so.
  [Rules, answers and scores](bench/track_c_followup/) are in the repository.

Not run yet: a comparison of commercial tools on questions whose answer is not in the documents. Its questions and rules are in [`bench/`](bench/README.md).

## What it does not do

- It does not catch an invented statement that has no document, number or section to check. Those are reported as "Weak" or "Unanchored", not as unsupported.
  `check --strict` fails on them too.
- A real number in the wrong place can pass. If the margin is 18.5%, "the interest rate is 18.5%" may be called supported.
- `check` compares the units, currencies and dates of an answer with those in the documents, so "30 months" for "30 days" is not supported. The check of a memory
  compares numbers only, and it skips numbers of one digit.
- A sum is recognised only when the numbers it was made from are in the same sentence. Otherwise a correct result that no document states is called unsupported.
- "Supported" is not "correct". A passage holds the facts and most of the words. A guess that sounds like a standard clause can pass.
- A conclusion that depends on an unsupported fact without repeating it is not traced.
- Text in images, scans, footnotes, headers and text boxes is not read.
- Word matching is for English.
- The rules were tuned while looking at the {{boards}} boards. They come from one framework.

## How it is built

- `packages/core` has no dependencies. It reproduces a Python reference on {{entries}} entries of the published boards, entry by entry, and on random boards in every build.
- `packages/extract` reads the file formats with limits on size and nesting. Boards, documents and file names are treated as hostile input.
- The MCP server, the plugin and the command line are bundled, so they install no dependencies. None of them uses the network.
- Decisions are recorded in [`docs/architecture/adr.md`](docs/architecture/adr.md). Changes made to the reference are listed in [`reference/README.md`](reference/README.md).

```bash
npm test                           # all packages
npm run differential               # reference against port on random boards; needs python3
node scripts/numbers.mjs --check   # this file against its results
```

## Works with

- [`dl1683/irys-stateful-swarms`](https://github.com/dl1683/irys-stateful-swarms): reads its snapshots and the `blackboard-mcp` store.
- Pull requests [51](https://github.com/dl1683/irys-stateful-swarms/pull/51), [52](https://github.com/dl1683/irys-stateful-swarms/pull/52) and
  [56](https://github.com/dl1683/irys-stateful-swarms/pull/56) there re-check entries when a source changes and need an anchor for each entry.
  `kasauti anchors` exports them, also for entries stored without a quote. Only {{quotes_pct}} of the published observations have one.
- [`dl1683/stateful-codex`](https://github.com/dl1683/stateful-codex): `kasauti cite-check` tests the `file:line` citations in an answer against the code.

## Credits

Built for IRYS Presents Prove & Build. The boards and the blackboard design are from Irys Stateful Swarms (MIT). The legal documents are from Harvey LAB (MIT).
Kasauti is independent of both. See [`NOTICE.md`](NOTICE.md). Built with Claude Code. MIT licence.
