# Architecture decision records

Short form: context, decision, consequences. Change these only with a written reason.

---

## ADR-1: Verify with deterministic lexical matching, not a model

**Context.** We need to check thousands of entries per board, reproducibly, at no cost. An LLM
judge costs money, varies run to run, and can share the generator's blind spots.

**Decision.** The core uses tokenisation, IDF weighting, greedy set cover and exact number and
reference checks. No embeddings. No model calls.

**Consequences.**
- Results are byte-reproducible and explainable in one line each.
- Strong flags cover hard facts only. Softer cases go to a review queue.
- A later, optional model pass can work on the residue. It is out of scope for v0.1.

---

## ADR-2: Ship a companion server, not a fork of blackboard-mcp

**Context.** Three open PRs each add thousands of lines to blackboard-mcp. A fourth fork would
compete with them for the maintainer's attention and would break when any of them merges.

**Decision.** `kasauti-mcp` is a separate server. It reads the same `.blackboard/` store and
writes only a sidecar file. A small upstream PR (under 400 lines) adds an optional grounding
field and a convergence blocker.

**Consequences.**
- Works with stock blackboard-mcp and with every fork today.
- The agent sees two servers. The instructions must say when to call which.
- The sidecar becomes a public interface other tools can read.

---

## ADR-3: Never write to the user's board by default

**Context.** A verifier that edits state can destroy evidence and can conflict with other writers.
The store has no locking.

**Decision.** Verdicts live in `kasauti.json`. Only `ks_tag`, with explicit confirmation, touches
`state.json`, and it refuses if the file changed since the assay.

**Consequences.** Safe by default. Agents must call `ks_safe_context` to benefit. That tool returns
grounded entries only unless asked for weak ones, because four invented schedule items on the
flagship board are only `weak`.

---

## ADR-4: TypeScript for the product, Python for the reference and benchmark

**Context.** Upstream MCP code is TypeScript. Published boards and LAB tooling are Python. A
working Python implementation already exists and has produced the headline numbers.

**Decision.** Keep the Python file as the executable specification. Port to TypeScript against
golden vectors generated from it. Run benchmarks in Python.

**Consequences.**
- Two implementations must agree. Golden tests enforce it.
- Any behaviour change starts in the reference, regenerates vectors, then lands in the port.

---

## ADR-5: Identify entries by position and content hash, not by their ID

**Context.** In the published boards 54.9% of entries share an ID with another entry.

**Decision.** Use array position internally. Emit a `uid` derived from content, document, worker
and iteration. Report ID collisions as a finding.

**Consequences.** Link-based tracing must handle a target ID that names several entries. The
rule: follow the link only when every candidate is unsupported.

---

## ADR-6: Two verdict tiers — strong flags and a review queue

**Context.** Calling something fabricated is a serious claim. False alarms would end trust in the tool.

**Decision.** `ungrounded` requires one of: a cited document that is not among the sources; or a
number or section reference that occurs in no source and is not derivable from the entry's other
numbers. Everything else uncertain is `weak`, `unanchored` or `misattributed?`. A capitalised
term found in no source caps the verdict at `weak`; it never produces `ungrounded`, because that
rule has known false positives (label words, abbreviations, spelling variants).

**Consequences.** High precision on strong flags; incomplete recall, which we measure in Track B
and state openly.

---

## ADR-7: Trace taint by value first, by link second

**Context.** A third of support links are ambiguous. Derived entries usually restate the numbers they rely on.

**Decision.** A derived entry is tainted if it contains an unsupported observation's absent
number and shares at least two content words with it. Links add to this only under ADR-5's rule.

**Consequences.** Finds the five tainted entries on the flagship board. Misses conclusions that
repeat no number. Stated as a limit.

---

## ADR-8: Tell the maintainer before publishing

**Context.** The headline concerns the sponsor's showcase example. The terms forbid publishing
falsehoods that damage a third party; our claims are reproducible, but tone and order still matter.

**Decision.** Email the maintainer with the reproduce script and a proposed fix before any public
post. Publish after 48 hours or on his reply, whichever is first, given the deadline.

**Consequences.** Costs up to two days of public momentum. Buys goodwill and reduces the main
reputational risk.

---

## ADR-9: Single-file HTML report, no hosted backend

**Context.** Legal users will not upload documents to an unknown server. Upstream already ships a
single-file export.

**Decision.** The report is one self-contained HTML file generated locally. The public site
hosts only reports built from MIT-licensed public data.

**Consequences.** No server cost, no privacy exposure. No shared links for private boards.

---

## ADR-10: English text and text-layer documents only in v0.1

**Context.** Tokenisation and number patterns are English-centric. OCR output is noisy and would
create false "absent" flags.

**Decision.** Support `.docx`, `.xlsx`, `.eml`, `.txt`, `.md` and text-layer `.pdf`. Detect
image-only PDFs and refuse with a clear message.

**Consequences.** Indian-language documents and scans are roadmap items. Indian number words
(lakh, crore) are already recognised.

---

## ADR-11: Entries filed under a contents-page line are withheld from the safe context

**Context.** On the flagship board one reader was handed bare lines of the contents page and asked for at least as many findings
as the document was thought to have items. `bench/root_cause/run.py` rebuilds that input with the framework's own published code.
All the unsupported observations of that reader are filed under such lines (`bench/results/root_cause.json`). The same reader also
wrote many entries there that sound like standard clauses and anchor to a similar passage. A blind study, with its rule fixed before
labelling, found that far fewer of those are really stated in the document (`bench/results/grounded_precision.json`).

**Decision.** `assay()` adds `heading_only: true` to an observation whose section label is a line of the cited document's
contents page: the label still has its layout gap, and the next line of the document is another heading. The verdict does not change,
so parity with the reference holds. `safeContext` withholds these entries, `gate` mentions them in its notes, and the certificate counts them.

**Consequences.** The safe context of the flagship board is much smaller, and more of it is true. The signal depends on a
framework copying the raw heading into the entry, so it is silent on boards whose section names were tidied. It found nothing on the other four
published boards. It was designed after looking at the flagship board, so it is not a held-out result.

## ADR-12: The gate ignores entries the board has retired

**Decision.** `gate()` counts unsupported and tainted entries whose status is not `superseded` or `retracted`. Otherwise an agent that corrects
its memory could never pass. The summary still counts every entry, as the reference does. A board on which no observation names a document fails with `nothing_to_check`.

---

## ADR-13: A conclusion with an unconfirmed fact keeps its verdict and leaves the safe context

**Decision.** An entry that is not an observation, and states a number or section found in no source and not computed from its other numbers, is marked
`unconfirmed`. Its verdict does not change. The safe context withholds it, the gate reports it as a note, and `maxUnconfirmed` makes the gate fail on it.

**Why.** The reference never gives such an entry an `ungrounded` verdict, because a conclusion may be worked out over several entries. A security review
showed the cost: an agent that stored an invented figure as an `analysis` had it handed back as supported. On the five published boards the mark holds back
two conclusions that would otherwise be used. Both figures are correct and were worked out from others: 208 basis points, and an age gap of 7 years and 191 days.

**Consequence.** A correct calculation over several entries is withheld until its inputs are stated beside it. Unknown entry types are checked as observations,
so a misspelt type is not a way around this.
