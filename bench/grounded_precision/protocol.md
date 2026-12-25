# Protocol: what does "grounded" mean in practice?

Written and committed before any label exists.

**Question.** When Kasauti calls an observation `grounded`, does the document really state it? And does the
answer differ between observations whose reader received the text and those whose reader received only a
line of the contents page (`bench/results/root_cause.json`)?

**Population.** Observations on the flagship board that the reader of `draft-credit-agreement.docx` wrote and
Kasauti marks `grounded`, split into `heading_only` and `with_text`.

**Sample.** `make_sample.py`, seed 20261225: 60 from each group, distinct content only, plus 20 observations that
Kasauti marks `ungrounded` as a control. Shuffled. The labellers see an item number, the claim and the section name with
its spaces collapsed and any part number removed. They do not see the group, the verdict or this file's question.

**Labels.**
- `stated`: the document says this, in these or other words, or it follows directly from one passage. Give the passage.
- `not_stated`: the document does not say this. A similar topic, or the usual content of such contracts, is not enough.
- `contradicted`: the document says something incompatible. Give the passage.

The section name is context only. A claim filed under the wrong section is still `stated` if the document states it.

**Labellers.** Two AI labellers (different models), working apart, each with the full text of the document. They are not people;
every published number says so. Where they disagree, a third pass reads both passages and decides; the raw agreement and
all labels are published.

**Measure.** Share of `stated` per group with a 95% Wilson interval. Control: at least 18 of the 20 `ungrounded` items must
come back as not `stated`, or the labels are not used.

**Decision rule.** If the `stated` share in `heading_only` is at least 10 points below `with_text`, Kasauti reports observations filed
under a contents-page line as a separate signal and leaves them out of the safe context by default. Otherwise it reports the count only.
No threshold of the detector is changed on the basis of these labels.
