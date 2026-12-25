# System design: the algorithms

The Python file `reference/kasauti.py` is the executable specification. Where
this document and that file disagree, **the file wins**, because its output is what the golden
vectors record. Port it function by function.

## 0. Constants

| Name | Value | Meaning |
|---|---|---|
| `MAX_SEGMENT_CHARS` | 600 | Longer paragraphs are split at sentence ends |
| `NUMBER_WEIGHT` | 3 | Numeric tokens count three times in anchoring |
| `WEIGHT_SCALE` | 1000 | IDF is stored as an integer number of thousandths |
| `MAX_ANCHORS` | 3 | Segments per entry |
| `CANDIDATE_POOL` | 80 | Top candidate segments considered per entry |
| `MIN_GAIN` | 8% | A further anchor must add at least this share of the entry's weight (`gain × 100 ≥ 8 × mass`) |
| `ALT_RATIO` | 90% | An alternate must cover at least this share of what the first anchor covers (`overlap × 10 ≥ 9 × top`) |
| `MAX_ALTERNATES` | 8 | |
| `COV_GROUNDED` | 0.6 | Coverage at or above this is "grounded" (`covered × 10 ≥ 6 × mass`) |
| `COV_WEAK` | 0.4 | Between this and 0.6 is "weak"; below is "unanchored" (`covered × 10 ≥ 4 × mass`) |
| `MIN_NUMBER_CHARS` | 2 | Numbers shorter than this are ignored by hard-fact checks |
| `TAINT_MIN_SHARED_WORDS` | 2 | Words a derived entry must share with the poisoned observation |

## 1. Source extraction and segmentation

**Input:** a directory of source files. **Output:** `{ documentName: string[] }`, ordered.

Extraction rules:
- `.docx`: walk the body in document order. Emit each paragraph's text. For tables, emit one line
  per row with cells joined by `" | "`. Include nested content.
- `.xlsx`: one line per non-empty row: `"[SheetName] cell | cell | …"`, using computed values.
- `.eml`: header lines `From`, `To`, `Cc`, `Subject`, `Date`, then each non-empty body line.
- `.txt`, `.md`: one segment per non-empty line.
- `.pdf` with a text layer: one line per text line, page order.

Segmentation: a paragraph of at most 600 characters is one segment. A longer one is split at
`[.;:]` followed by whitespace and a capital letter, bracket or quote; pieces are packed
greedily up to 600 characters.

**Guard against a silent miss.** After extraction, sample distinctive strings from the raw file
(for `.docx`, the XML with tags stripped) and confirm they appear in the segments. Fail loudly if
coverage is below 98% of raw characters. A missed table would otherwise look like fabrication.

## 2. Tokens

Two kinds of token per text.

**Numbers** — `numbers(text)`:

Pattern: optional `$`, digits with optional commas and decimals, optional unit.

| Input | Canonical tokens |
|---|---|
| `$94,000,000` | `#94000000` |
| `$94 million` | `#94000000`, `#94` |
| `4.25%` or `4.25 per cent` | `%4.25`, `#4.25` |
| `425 bps` | `#425`, `%4.25`, `#4.25`. In an observation, `#425` needs no source of its own when a source has `%4.25` |
| `$1.2B` | `#1200000000`, `#1.2` |
| `₹5 crore` | `#50000000`, `#5` |
| `Section 6.56` | `#6.56` |

Units recognised: `%`, percent, per cent, bps, basis points, thousand/k, million/m/mm,
billion/b/bn, lakh, crore. Integers are written without a decimal point; other values use the
shortest round-trip form to 6 places.

**Words** — `words(text)`: alphabetic runs of three or more letters, lower-cased, minus a fixed
stop list (see the reference).

`toks(text) = numbers ∪ words`.

`hardNumbers(text)` = the `#` tokens with at least two characters after the `#`. This skips list
markers such as "(1)".

## 3. Index

For every segment `(doc, i)`:
- `segTokens[(doc,i)] = toks(text)`
- document frequency per token over all segments

Then:
- `milli(t) = round(1000 × ln(1 + N / df(t)))`, an **integer**; an unseen token gets `round(1000 × ln(1 + N))`
- `weight(t) = milli(t) × 3` if `t` is numeric, else `milli(t)`
- inverted index `token → set of segments`
- `docNumbers[doc]` = union of `numbers()` over the document's segments
- `allNumbers` = union over documents
- `docText[doc]` = the document's segments joined, whitespace collapsed, lower-cased

**Why integers.** Every later sum is then exact and does not depend on the order of addition.
The Python reference and the TypeScript port produce identical values, and so does every run.
`Math.log` and `math.log` can differ in the last bit; rounding to an integer removes that, except
in the vanishingly rare case of a value exactly on a rounding boundary. The golden tests would
catch it.

## 4. Anchoring

`anchor(index, content, citedDoc) → { anchors, alternates, covered, mass }`

```
et   = toks(content)
mass = Σ weight(t) for t in et                       # integer
cand = score each segment sharing a token with et by Σ weight(shared tokens)
           (restricted to the resolved document when there is one)
pool = candidates sorted by (score descending, document name ascending, segment index ascending), first 80
remaining = et ; chosen = [] ; covered = 0
repeat up to 3 times:
    scan pool in order; keep the segment with the largest gain = Σ weight(remaining ∩ segTokens)
        (strictly greater replaces; so the earliest wins a tie)
    stop if none, or gain × 100 < 8 × mass
    add it ; covered += gain ; remaining -= its tokens
alternates = pool segments not chosen whose overlap with et satisfies overlap × 10 ≥ 9 × (first anchor's overlap)  (first 8, pool order)
coverage = covered / mass                            # for display only, rounded to 3 places
```

All comparisons are on integers. Do not replace them with floating-point ratios in the port.

**Why this works on real boards:** observations are near-verbatim restatements. Rare words and
numbers carry most of the weight, so the right clause wins even without a quote.

## 5. Checks

`checkEntry(index, entry)`:

1. **Resolve the cited document** — `resolveDocument(index, cited)`:
   - exact name match; else
   - the same *stem* (extension dropped, lower-cased, every non-alphanumeric run turned into one space),
     if exactly one document has it; else
   - exactly one document whose stem contains the cited stem or is contained in it; else
   - unresolved.
   If the entry names a document and it cannot be resolved, add the flag `unknown_document:<name>`.
2. **Anchor** (against the resolved document, or the whole corpus when there is none).
3. **Numbers.** For each hard number in the entry:
   - in the cited document → fine
   - in another document only → add to `elsewhere`
   - in no document → if it is **derivable**, ignore it; otherwise add to `absent`
4. **References.** For each match of `(Section|Article|Clause|Schedule|Exhibit|Annex(ure)|Rule|Paragraph) <number>`:
   - the phrase occurs in the cited document → fine
   - the bare number occurs there as a standalone token → fine
   - the phrase occurs in another document → flag `ref_in_other_doc`
   - otherwise → flag `nonexistent_ref`
5. **Unseen terms** (observations only) — `unseenTerms(index, content)`:
   - fold diacritics in the content;
   - take every match of `\b[A-Z][a-z]{3,}\b`;
   - skip a match at position 0, and a match preceded by whitespace that itself follows `.`, `!`, `?` or `:`;
   - keep the word if its lower-case form is not in `vocab`, the set of all alphabetic runs in the folded, lower-cased corpus;
   - if any are kept, add the flag `term_absent_from_all_sources:<Words,sorted>`.

Steps 3 and 4 run only when the document was resolved.

**Derivable.** A number is derivable if it equals, within 0.5% or 0.011 absolute, one of
`a+b`, `|a−b|`, `a×b`, `a×b/100`, `a×b/10000`, `a/b`, `b/a`, `a/b×100`, `b/a×100` for two other
numbers `a`, `b` in the same entry. Example: "$387,420 plus $1,245 in costs, totalling $388,665".
This stops a sum computed inside an observation from being called a fabrication. In an observation,
`a` and `b` must themselves be in a source, or be derivable from numbers that are: invented numbers
cannot vouch for each other. Entries with more than 100 numbers get no derivation.

**Diacritics.** `fold(text)` applies Unicode NFKD and removes combining marks U+0300–U+036F. It is
applied to source text and to entry content before word tokenisation and before the unseen-term
test, so "Zürich" and "Zurich" compare equal.

## 6. Verdict rules

Evaluated in order. First match wins.

| # | Condition | Verdict |
|---|---|---|
| 1 | The entry names no document | `no_document` |
| 2 | The named document cannot be resolved, and the entry is an observation | `ungrounded` |
| 3 | The named document cannot be resolved, and the entry is not an observation | `no_document` |
| 4 | Observation with `absent` non-empty or any `nonexistent_ref` | `ungrounded` |
| 5 | Observation with `elsewhere` non-empty | `misattributed?` |
| 6 | `covered × 10 ≥ 6 × mass` and the entry has unseen terms | `weak` |
| 7 | `covered × 10 ≥ 6 × mass` | `grounded` |
| 8 | `covered × 10 ≥ 4 × mass` | `weak` |
| 9 | Otherwise | `unanchored` |

Rules 2, 4, 5 and 6 apply to observations only. Analyses and calculations legitimately contain
computed numbers and new terminology. They are handled by the trace.

Why rule 6 only demotes: the unseen-term test also fires on label words ("Estimate"),
abbreviations ("Sept") and spelling variants. It is a reason to withhold, not proof of invention.

After the trace, a derived entry with a non-empty `tainted_by` list becomes `tainted`.

## 7. Taint trace

Purpose: find derived entries (analysis, calculation, strategy, gap) that inherit an unsupported fact.

```
poison = for each ungrounded observation with absent numbers:
             (its index, its absent number tokens, its word set)
for each non-observation entry E:
    for each hard number t in E:
        for each poisoned observation P that has t as an absent number:
            if |words(E) ∩ words(P)| ≥ 2:  E.tainted_by += P
    for each id S in E.supports:
        candidates = all entries with id S          # IDs can collide
        if candidates non-empty and ALL are ungrounded:  E.tainted_by += candidates
```

Two routes, on purpose:
- **By value.** Works even though a third of support links are ambiguous.
- **By link.** Only when every entry sharing the target ID is unsupported, so a collision cannot
  create a false trace.

Known limit: a conclusion that depends on an unsupported fact but repeats no number from it and
has no usable link is not traced. State this in the report.

## 8. Identity

Published boards reuse IDs. Kasauti never keys anything by the board's own ID.

- Internal key: the entry's position in the array.
- Stable key for output: `uid = sha256(type + "\n" + content + "\n" + cited document + "\n" + worker + "\n" + iteration)` truncated to 16 hex.
- The report shows the board's ID and the uid together, and lists ID collisions as a finding.

## 9. Gate

`gate(result, policy)`:

| Policy field | Default | Effect |
|---|---|---|
| `maxUngrounded` | 0 | Fail if more observations are `ungrounded` |
| `maxTainted` | 0 | Fail if more derived entries are `tainted` |
| `minGroundedPct` | none | Fail if the grounded share of observations is lower |
| `failOnIdCollision` | false | Fail if any ID is shared |

`safeContext(board, result)` returns the entries whose verdict is `grounded` or `weak`, plus a
count and list of what was withheld. An agent uses this to answer from verified state and to say
what it could not verify.

## 10. Certificate

A certificate contains:
1. Tool version, options, time.
2. Each source: name, byte length, SHA-256, segment count.
3. Summary counts by verdict and type.
4. The flagged list: each entry with its content, cited document, flags, nearest passages.
5. The trace: each tainted entry with the observations that tainted it.
6. Hygiene notes: ID collisions, ambiguous links, confidence distribution, quote coverage.
7. A limits paragraph (fixed text).

## 11. Downstream: anchors for change detection (P2)

Given anchors, a source revision becomes a set operation.

1. Hash each segment of the new version.
2. A segment whose hash is unchanged keeps its entries valid, even if it moved.
3. For a changed or removed segment, collect the entries anchored to it (anchors and alternates).
4. For each, compare the entry's tokens with the tokens the edit removed. If none of the entry's
   tokens were removed, clear it. Otherwise mark it for recheck.
5. New segments are listed as unread content.

On the flagship board this narrowed 2,148 entries to 32 and then to 14. The adapters in F13
export these anchors so PRs #51 and #52 can use them on boards that lack quotes or witnesses.

## 12. Edge cases to test

| Case | Expected |
|---|---|
| Entry with no numbers and low overlap | `unanchored`, never `ungrounded` |
| Number written as "$94 million" in source and "$94,000,000" in entry | Matches |
| "25 bps" in entry, "0.25%" in source | Matches |
| Sum stated inside an observation | Not flagged (derivable) |
| Year only in entry, e.g. "2019", absent from all sources | Flagged |
| "Section 6.56" where the document ends at 6.14 | `nonexistent_ref` |
| Observation cites a document name not in the source set | `ungrounded`, flag `unknown_document` |
| Analysis cites a document name not in the source set | `no_document` |
| Entry cites "Draft Credit Agreement" and the file is `draft-credit-agreement.docx` | Resolved by stem |
| "Zürich" in the source, "Zurich" in the entry | No unseen term |
| Grounded observation containing one capitalised word found in no source | `weak` |
| Two entries share an ID | Both assessed; collision reported |
| Empty content | `unanchored`, coverage 0 |
| Table row text | Anchors to the row line |
| Source with CRLF line endings | Same result as LF |
