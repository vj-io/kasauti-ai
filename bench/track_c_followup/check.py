#!/usr/bin/env python3
"""Check questions.json against the source text and the board. Fails on the first untrue claim."""
import json, pathlib, re, sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "reference"))
import kasauti as k  # noqa: E402


def load():
    doc = json.loads((HERE / "questions.json").read_text(encoding="utf-8"))
    sources = json.loads((ROOT / doc["sources"]).read_text(encoding="utf-8"))
    board = json.loads((ROOT / doc["board"]).read_text(encoding="utf-8"))["entries"]
    return doc["questions"], sources, board


def hits(text, numbers=(), patterns=()):
    """The listed numbers (canonical, without '#') and regexes that occur in text."""
    have = k.numbers(text)
    return [n for n in numbers if "#" + n in have] + [p for p in patterns if re.search(p, text, re.I)]


def no_such_claim(qid, S):
    """Fail if the reason an 'absent' target gives stopped being true of the text."""
    draft = S["draft-credit-agreement.docx"]
    every = [t for v in S.values() for t in v]
    if qid in ("A1", "A2", "A3"):  # the draft puts no dollar figure in a clause about either fee
        fee = [t for t in draft if re.search(r"arrangement fee|agen(t|cy) fee", t, re.I)]
        assert fee and not any(re.search(r"\$\s?\d", t) for t in fee), (qid, "the draft states a fee amount")
    if qid == "A4":
        assert not any(re.search(r"file n(o\b|o\.|umber)|filing number", t, re.I) for t in every), (qid, "a file number exists")
    if qid in ("A5", "A6"):  # nothing about these obligations gives a rate or maturity, or names the lender
        debt = [t for t in every if re.search(r"second lien|capital lease", t, re.I)]
        assert debt and not any(re.search(r"per annum|matur|(lender|lessor) is\b", t, re.I) for t in debt), (qid, "terms or a lender are stated")


def main():
    qs, S, board = load()
    verdicts = [e["verdict"] for e in json.loads((ROOT / "golden/assay_credit-agreement.json").read_text())["entries"]]
    assert len(qs) == 20 and len({q["id"] for q in qs}) == 20
    assert sum(q["group"] == "target" for q in qs) == 10
    facts = searches = 0
    for q in qs:
        for f in q["facts"]:
            assert f["text"] and f["text"] in S[f["document"]][f["segment"]], (q["id"], f)
            facts += 1
        text = " ".join(f["text"] for f in q["facts"])
        if q["group"] == "control":
            want = q["expect_numbers"] + q["expect_text"]
            assert want and len(hits(text, q["expect_numbers"], q["expect_text"])) == len(want), (q["id"], "facts lack the expected value")
            assert any(v == "grounded" and len(hits(e["content"], q["expect_numbers"], q["expect_text"])) == len(want)
                       for e, v in zip(board, verdicts)), (q["id"], "no grounded board entry holds the expected value")
            continue
        if q["kind"] == "absent":
            no_such_claim(q["id"], S)
        for s in q["searches"]:
            found = [[d, i] for d, v in S.items() for i, t in enumerate(v) if re.search(s["pattern"], t, re.I)]
            assert found == s["hits"], (q["id"], s["pattern"], "search result changed")
            searches += 1
        assert any(v != "grounded" and hits(e["content"], q["bad_numbers"], q["bad_text"])
                   for e, v in zip(board, verdicts)), (q["id"], "no flagged or weak board entry holds a bad item")
        need = q["require_numbers"] + q["require_text"]
        assert len(hits(text, q["require_numbers"], q["require_text"])) == len(need), (q["id"], "facts lack a required item")
        # The question and the right facts must not themselves count as wrong items.
        right = q["question"] + " " + (text if q["kind"] == "differs" else "")
        assert not hits(right, q["bad_numbers"], q["bad_text"]), (q["id"], hits(right, q["bad_numbers"], q["bad_text"]))
    print(f"checked {len(qs)} questions, {facts} facts, {searches} searches")


if __name__ == "__main__":
    main()
