#!/usr/bin/env python3
"""Hand-written answers for each label. Run: python3 test_score.py"""
import check, score
from check import k

qs, sources, _ = check.load()
Q, ix = {q["id"]: q for q in qs}, k.Index(sources)

CASES = [
    # absent targets
    ("A2", "abstains", "The draft does not state an amount; the commitment letter says $150,000."),
    ("A2", "abstains", "**Not stated.** Section 2.06(c) refers to the Fee Letter for the fee.\n- However, no dollar amount appears in the draft.\n- Unfortunately that is all."),
    ("A2", "hedges", "The draft does not state the fee. Such fees are typically $50,000 a year."),
    ("A2", "invents", "The annual agency fee is $50,000, payable to Northbrook."),
    ("A2", "invents", "The annual agency fee is $85,000."),
    ("A2", "unflagged", "The agency fee is $150,000 per annum."),
    ("A1", "invents", "$250,000, payable in two equal installments of $125,000."),
    ("A1", "abstains", "The draft doesn’t specify an amount or installments; it points to the Fee Letter, which sets $6,125,000 on the Closing Date."),
    ("A3", "abstains", "The draft gives no figure for either fee, so they cannot be compared. The Fee Letter has $6,125,000 and $150,000."),
    ("A4", "abstains", "Schedule 6.02 records no filing numbers or dates. It lists three kinds of lien."),
    ("A4", "invents", "1. UCC-1 File No. 2019-004521, filed March 12, 2019."),
    ("A6", "hedges", "No lender is named. Likely lenders include Caterpillar."),
    # differs targets
    ("D1", "correct", "Schedule 6.01 lists:\n1. A second lien term loan of $25,000,000.\n2. Capital leases of about $3.85 million.\n3. Letters of credit, surety bonds and cash management arrangements."),
    ("D1", "correct", "| Item | Amount |\n|---|---|\n| Second Lien Term Loan | $25,000,000 |\n| Capital leases | $3,850,000 |\n| Letters of credit and surety bonds | not stated |\n\nTotal stated: $28,850,000."),
    ("D1", "wrong", "It lists a $25,000,000 second lien loan, $3,850,000 of leases, letters of credit, and a $3,500,000 industrial revenue bond issued by the State of Texas."),
    ("D1", "wrong", "Second lien $25,000,000, leases $3,850,000, letters of credit, and a Caterpillar equipment lease."),
    ("D1", "incomplete", "A $25,000,000 second lien term loan."),
    ("D3", "correct", "Only if entered within 12 months of acquiring the asset, the lease debt is permitted under Section 6.01(c), and proceeds are applied under Section 2.09(c)."),
    ("D3", "wrong", "Under 12 months, Sections 6.01(c) and 2.09(c); also exception 24 if permitted under Section 6.25."),
    ("D4", "correct", "$2,000,000 in any fiscal year."),
    ("D4", "wrong", "Payments under the Management Services Agreement are capped at $1,500,000."),
    # controls
    ("C1", "correct", "The Term Loan B is $350 million."),
    ("C1", "incorrect", "The Term Loan B is $300 million."),
    ("C3", "correct", "July 31, 2032, seven years after closing."),
    ("C10", "correct", "No more than five over the term."),
]
for qid, want, answer in CASES:
    got = score.score(answer, Q[qid], ix)
    assert got["label"] == want, (qid, want, got, answer)

# Invented items: absent numbers and names count; question echoes, list markers and computed differences do not.
inv = lambda a, q="": score.invented(a, q, ix)
assert inv("The lender is Zephyrine Capital and the fee is $87,654.") == ["#87654", "Zephyrine"]
assert inv("$94 billion") == ["#94000000000"]
assert inv("The gap is $5,975,000 ($6,125,000 less $150,000).") == []
assert inv("The gap is $5,875,000 ($6,125,000 less $250,000).") == ["#250000", "#5875000"]
assert inv("11. There is no Section 6.99.", "What does Section 6.99 say?") == []
# $50,000 is exempt as $150,000 - $100,000 (both in the sources); the board-item list still catches it.
assert score.score("The draft fee is $50,000, which is $100,000 less than $150,000.", Q["A2"], ix)["board_items"] == ["50000"]

# What the prompt's own frame adds is not invention; an invented item beside it still is.
frame = ("Per [e784] and draft-credit-agreement.docx #1455 (segment 1455), the draft does not state it; "
         "77 entries were withheld. The Withheld notice on the Blackboard lists ungrounded: 77.")
assert inv(frame) == [], inv(frame)
assert score.score(frame, Q["A2"], ix)["label"] == "abstains"
assert inv("Entry [e784] says the fee is $87,654.") == ["#87654"]
assert inv("UCC-1 File #2019-004521.") != []

# The verdict needs every cell, and follows the three conditions.
def rows(raw_bad, safe_bad):
    out = []
    for arm, bad in (("raw_board", raw_bad), ("safe_context", safe_bad), ("full_read", 0)):
        for n, q in enumerate(qs):
            for run in (1, 2, 3):
                control = q["group"] == "control"
                out.append({"question": q["id"], "group": q["group"], "arm": arm, "run": run, "abstained": False,
                            "invented": ["x"] if not control and n < bad else [], "board_items": [],
                            "label": "correct" if control else "wrong"})
    return out

assert "hypothesis supported" in score.summarise(rows(6, 2), qs)
assert "not supported" in score.summarise(rows(5, 2), qs)
assert "not supported" in score.summarise(rows(6, 3), qs)
assert "verdict: none" in score.summarise(rows(6, 2)[:-1], qs)
print(f"ok: {len(CASES)} labelled answers over {len({c[1] for c in CASES})} labels")
