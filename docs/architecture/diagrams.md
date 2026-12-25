# Diagrams

Each diagram is given as Mermaid source (renders on GitHub and in most Markdown viewers) and as an SVG in `docs/architecture/diagrams/`.

To re-render after editing a `.mmd` file:

```bash
npx -y @mermaid-js/mermaid-cli -i diagrams/01-the-gap.mmd -o diagrams/01-the-gap.svg -t neutral -b white
```

## 1. The gap

Every existing check points downstream of the blackboard or only tests a document name. Kasauti tests the blackboard against the document text.

![The gap](diagrams/01-the-gap.svg)

```mermaid
flowchart LR
  D["Source documents<br/>contracts, filings, emails"]
  B["Blackboard<br/>persistent state"]
  O["Deliverable<br/>memo, report"]
  N["Next question<br/>answered from state"]
  D -- "workers read and record" --> B
  B -- "curation and synthesis" --> O
  B -- "reuse" --> N
  subgraph today["Checks that exist today"]
    C1["verification.py<br/>values survive into the draft"]
    C2["placement_verifier.py<br/>items land in the right file"]
    C3["source_claims.py<br/>claims bind to entries"]
    C4["source_custody.py<br/>cited document name exists"]
  end
  C1 -.-> O
  C2 -.-> O
  C3 -.-> O
  C4 -.-> B
  K["KASAUTI<br/>is the entry's content<br/>in the document's text?"]
  K == "the missing check" ==> B
  D -.-> K
  classDef gap fill:#fde2e2,stroke:#b42318,stroke-width:2px,color:#000
  classDef state fill:#fff4cc,stroke:#8a6d00,color:#000
  class K gap
  class B state
```

## 2. System architecture

One pure core, three surfaces, a sidecar file that other tools can read.

![System architecture](diagrams/02-architecture.svg)

```mermaid
flowchart TB
  subgraph users["Who uses it"]
    U1["Maintainer in CI"]
    U2["Developer in Claude Code or Codex"]
    U3["Reader of a report"]
  end
  subgraph surfaces["Surfaces"]
    CLI["kasauti CLI<br/>assay, gate, report, anchors"]
    MCP["kasauti-mcp server<br/>ks_assay, ks_safe_context, ks_gate"]
    HTML["report.html<br/>single file, offline"]
  end
  subgraph core["@kasauti/core: pure functions, zero dependencies"]
    T["tokens"] --> I["index"] --> A["anchor"] --> C["checks"] --> V["verdict"] --> R["trace"] --> Z["certificate"]
  end
  subgraph io["Adapters and extractors"]
    AD1["MCP state.json"]
    AD2["Python swarm snapshot"]
    EX["docx, xlsx, eml, txt, md, pdf text"]
  end
  U1 --> CLI
  U2 --> MCP
  U3 --> HTML
  CLI --> core
  MCP --> core
  core --> HTML
  io --> core
  SC[("kasauti.json sidecar<br/>anchors, verdicts, hashes")]
  MCP --> SC
  CLI --> SC
  SC -. "read by" .-> F["Other tools<br/>PR 51, PR 52, PR 56"]
  BENCH["Benchmark harness in Python<br/>tracks A, B, C"] --> CLI
  REF["Python reference<br/>executable specification"] -. "golden vectors" .-> core
```

## 3. Assay pipeline

Seven deterministic steps. The extraction guard stops a missed table from looking like a fabrication.

![Assay pipeline](diagrams/03-assay-pipeline.svg)

```mermaid
flowchart TD
  S0(["Board + source files"]) --> S1["1. Extract and segment sources<br/>clauses up to 600 characters"]
  S1 --> G{"Extraction covers<br/>the raw text?"}
  G -- "no" --> X(["Stop: report extraction gap"])
  G -- "yes" --> S2["2. Build index<br/>IDF weights, numbers count 3x"]
  S2 --> S3["3. Anchor each entry<br/>up to 3 segments in the cited document"]
  S3 --> S4["4. Checks<br/>cited document, numbers,<br/>section references, unseen terms"]
  S4 --> S5["5. Verdict per entry"]
  S5 --> S6["6. Trace taint to derived entries"]
  S6 --> S7["7. Certificate<br/>JSON, Markdown, HTML"]
  S7 --> E(["AssayResult + sidecar"])
```

## 4. Verdict rules

Evaluated top to bottom. Strong flags apply to observations only.

![Verdict rules](diagrams/04-verdict-rules.svg)

```mermaid
flowchart TD
  A(["Entry"]) --> B{"Names a document?"}
  B -- "no" --> V0["no_document"]
  B -- "yes" --> B2{"Document found<br/>among the sources?"}
  B2 -- "no, and it is an observation" --> V1["ungrounded"]
  B2 -- "no, derived entry" --> V0
  B2 -- "yes" --> C{"Observation with a number<br/>or section reference<br/>found in NO source?"}
  C -- "yes, and not derivable<br/>from its other numbers" --> V1
  C -- "no" --> D{"Observation with a number<br/>found only in a<br/>different document?"}
  D -- "yes" --> V2["misattributed?"]
  D -- "no" --> E{"Anchor coverage"}
  E -- "0.6 or more" --> F{"Observation with a capitalised<br/>term found in no source?"}
  F -- "no" --> V3["grounded"]
  F -- "yes" --> V4["weak"]
  E -- "0.4 to 0.6" --> V4
  E -- "below 0.4" --> V5["unanchored"]
  V3 --> T{"Derived entry that restates<br/>an unsupported value?"}
  V4 --> T
  V5 --> T
  T -- "yes" --> V6["tainted"]
  classDef bad fill:#fde2e2,stroke:#b42318,stroke-width:2px,color:#000
  classDef warn fill:#fff4cc,stroke:#8a6d00,color:#000
  classDef ok fill:#dff5e1,stroke:#1a7f37,color:#000
  class V1,V6 bad
  class V2,V4,V5,V0 warn
  class V3 ok
```

## 5. The traced chain on the flagship board

How one unsupported observation at iteration 0 became a quantified finding at iteration 12 and the README example. All text is abridged from the published board.

![The traced chain on the flagship board](diagrams/05-taint-chain.svg)

```mermaid
flowchart LR
  SRC["SOURCE, draft s.2.06(c)<br/>'...an annual administrative agent fee<br/>as set forth in the Fee Letter.'<br/>No amount stated"]
  E686["e686 observation, iter 0, conf 0.9<br/>'Agent fee is set forth<br/>in the Fee Letter.'"]
  E260["e260 observation, iter 0, conf 1.0<br/>'...an annual agency fee<br/>of $50,000.'"]
  E865["e865 analysis, iter 12, conf 0.98<br/>'Section 2.06 specifies an agency fee<br/>of $50,000 ... deviation from $150,000'<br/>README showcase example"]
  E806["e806 calculation, iter 12, conf 0.98<br/>'$100,000 a year, or $700,000<br/>over the 7-year term'"]
  E823["e823 analysis, iter 12<br/>'Completeness criterion satisfied:<br/>unauthorised fees identified'"]
  OUT["Scored deliverable<br/>does NOT mention it<br/>LAB 40/40"]
  NEXT["Next question from memory<br/>'Any fee deviations?'<br/>would return the phantom finding"]
  SRC --> E686
  SRC -. "not in source" .-> E260
  E260 --> E865 --> E806
  E260 --> E823
  E865 -. "left out by synthesis" .-> OUT
  E865 --> NEXT
  E806 --> NEXT
  classDef ok fill:#dff5e1,stroke:#1a7f37,color:#000
  classDef bad fill:#fde2e2,stroke:#b42318,stroke-width:2px,color:#000
  classDef src fill:#e7f0ff,stroke:#1f4e9c,color:#000
  class E686,OUT ok
  class E260,E865,E806,E823,NEXT bad
  class SRC src
```

## 6. Using Kasauti beside blackboard-mcp

Two servers, one store. Kasauti writes only its sidecar.

![Using Kasauti beside blackboard-mcp](diagrams/06-mcp-sequence.svg)

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant A as Agent (Claude Code)
  participant BB as blackboard-mcp
  participant KS as kasauti-mcp
  participant FS as .blackboard store
  U->>A: Analyse these documents
  A->>BB: bb_create, bb_add_document, bb_add_entries
  BB->>FS: write state.json
  A->>KS: ks_assay(blackboard_id)
  KS->>FS: read state.json
  KS->>KS: anchor, check, verdict, trace (no model)
  KS->>FS: write kasauti.json sidecar
  KS-->>A: 1,824 grounded, 77 unsupported, 5 tainted
  A->>KS: ks_safe_context(query)
  KS-->>A: grounded entries with passages, plus withheld list
  A->>BB: bb_synthesis
  A-->>U: Answer from verified state, and what could not be verified
```

## 7. Benchmark tracks

Tracks A and B make no model calls.

![Benchmark tracks](diagrams/07-benchmark-tracks.svg)

```mermaid
flowchart LR
  subgraph A["Track A: hygiene of published boards"]
    A1["Published boards<br/>5 now, release next"] --> A2["Assay"] --> A3["Rates per board<br/>precision sample of 100"]
  end
  subgraph B["Track B: seeded fabrications"]
    B1["Clean grounded observations"] --> B2["Inject known errors<br/>plus controls"] --> B3["Recall and<br/>false-positive rate"]
  end
  subgraph C["Track C: poisoned follow-up"]
    C1["20 frozen questions"] --> C2["raw board vs safe context<br/>vs full read"] --> C3["Invented items<br/>abstention, tokens"]
  end
  subgraph P["Probe: absent-content traps"]
    P1["10 documents that cite<br/>a missing schedule"] --> P2["Irys app, ChatGPT,<br/>Claude, Gemini"] --> P3["abstains, hedges,<br/>or invents"]
  end
  A3 --> R["Results page and article"]
  B3 --> R
  C3 --> R
  P3 --> R
```

## 8. Seven-day plan

Critical tasks are highlighted in the rendered chart.

![Seven-day plan](diagrams/08-roadmap-gantt.svg)

```mermaid
gantt
  title Kasauti: 7-day plan (25 to 31 December 2026)
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  section Admin
  Register, read dashboard, email maintainer  :crit, a1, 2026-12-25, 1d
  section Core
  Port core against golden vectors            :crit, c1, 2026-12-25, 2d
  Extractors and CLI                          :c2, 2026-12-26, 2d
  MCP companion server                        :c3, 2026-12-27, 2d
  section Proof
  Track A on release boards                   :crit, p1, 2026-12-27, 2d
  Track B seeded fabrications                 :p2, 2026-12-28, 1d
  Track C and tool probe                      :p3, 2026-12-29, 2d
  section Surface
  HTML report                                 :s1, 2026-12-28, 2d
  Site and results page                       :s2, 2026-12-29, 2d
  section Launch
  Upstream PR                                 :l1, 2026-12-29, 1d
  Article and video                           :crit, l2, 2026-12-30, 1d
  Public launch and submission                :crit, l3, 2026-12-31, 1d
```

## 9. Positioning

Kasauti is upstream of the staleness work, and can feed it.

![Positioning](diagrams/09-positioning.svg)

```mermaid
flowchart TB
  subgraph row1["At rest: was it ever true?"]
    direction LR
    Q1["Does not read the source<br/>PR 56 bb_audit<br/>blackboard-doctor<br/>source_custody.py"]
    Q2["Reads the source<br/>KASAUTI"]
  end
  subgraph row2["After a change: is it still true?"]
    direction LR
    Q3["Does not read the source<br/>file fingerprints"]
    Q4["Reads the source<br/>PR 52 Live Witness<br/>PR 51 document versions"]
  end
  Q2 == "supplies anchors" ==> Q4
  classDef us fill:#fde2e2,stroke:#b42318,stroke-width:2px,color:#000
  class Q2 us
```

## 10. Disclosure and launch order

Private heads-up before anything public.

![Disclosure and launch order](diagrams/10-launch-sequence.svg)

```mermaid
flowchart LR
  L1["Day 1<br/>Register<br/>Email maintainer<br/>with repro"] --> L2["Days 1 to 3<br/>Build in a private repo"]
  L2 --> L3{"Reply or<br/>48 hours passed?"}
  L3 -- "yes" --> L4["Day 4<br/>Repo public<br/>npm publish"]
  L4 --> L5["Day 5<br/>Upstream PR<br/>Notes to authors of 51, 52, 56"]
  L5 --> L6["Day 6<br/>Article, video,<br/>results page"]
  L6 --> L7["Day 7<br/>Posts, submission,<br/>traction screenshots"]
```
