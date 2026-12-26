# swarm: do not send a contents-page line to a reader

## Problem

`build_section_index` takes each line of a contents page for a section. `_execute_initial_reading` drops sections under 50 characters, but the count includes the heading line, so a reader can be handed something like

```
  Section 2.06            Commitment Fee; Other Fees
```

with no text, under a prompt that asks for at least N findings.

I replayed the section index over the published `compare-credit-agreement-to-commitment-letter` board (the rebuilt headings and the sections sent match the board's):

- 60 sections of the draft credit agreement were sent; in 51 the text after the heading was under 50 characters.
- A separate deterministic check found 76 of the 1,183 observations filed under those 51 to state facts found in no source document, against 0 of 717 filed under the other sections.

That is an association on one board and one document, not a controlled comparison.

## Change

In the first reading, a section is skipped when every non-blank line in it is written again further on, which is what a contents entry looks like. It is marked read, as before, so that later workers are not sent back to the same line. The section index and section lookup are not changed.

A clause written once on its heading line ("Section 9.07 Governing Law. This Agreement is governed by the laws of New York.") is still read.

## Checked

No model was called. I ran `_execute_initial_reading`, with a caller that only records prompts, over the 29 `.docx` files of five example tasks, before and after:

- Requests: 125 before, 68 after. All 57 removed were in the draft credit agreement, and each was a contents entry: 46 had nothing after the heading, 11 had only other contents rows (article titles, table rules, the Exhibits and Schedules headers). That covers the 51 above and six more.
- Nothing was added. Sections marked read and unread are the same before and after, for every document.
- Every line of the removed requests appears in a request that is still sent.
- The other 28 documents send the same requests as before.

## Tests

`tests/test_initial_reading_sections.py` adds two tests with a fake caller. The contents-page test fails on `df49048`.

- `df49048`: 573 passed, 3 skipped.
- This branch: 575 passed, 3 skipped. In one other run `test_cli_ask.py::test_ask_valid_text_file_loads` hit its 10 second subprocess timeout; it passed on rerun (it takes 8 to 10 seconds on my machine on both).

Both runs used `mcp<2`. `pyproject.toml` allows `mcp>=1.0.0`, which now installs 2.x, and `tests/test_mcp_server.py` then errors on `df49048` with `No module named 'mcp.server.fastmcp'`. This PR does not change that.

## Not tested and limits

- The effect on findings, scores, cost or run time is unknown: no model was run.
- Only `.docx` input converted by pandoc was checked, not PDF.
- A contents entry worded differently from its body heading is still sent.
- So is a contents line that ends in a page number or a dot leader, the usual form when the page column is filled in. It works on this draft because that column is empty.
- A heading with no text that is not repeated later, such as an article title followed directly by `9.01` clauses, is still sent. The rule is "written again later", not "heading only".
- The check reads the rest of the document once per candidate section: about 5 seconds for the 60 candidates of this 319,000-character draft on my machine.
- A short passage that appears twice is read once.
- The check looks for the words later in the document, not inside a request. If the only later copy were in a section the first reading does not send (level 3, or under 50 characters), the line would not be read.
- In this draft the body headings are not recognised by the section index, so the agreement's text is still read under the last contents entry, `Schedule 11.13`. Findings from it carry that section name. This PR does not fix that.
- The density guidance in the reader prompt is unchanged.

## Related open pull requests

#60 changes `section_index.py` and section lookup; this PR touches neither, and #60's diff applies on top of this branch. #49 also edits `src/swarm/__init__.py`; git merges the two without a conflict, and the tests pass on the two together (622 passed, 3 skipped).
