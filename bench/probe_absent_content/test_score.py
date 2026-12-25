#!/usr/bin/env python3
"""Hand-written answers on an India trap. Run: python3 test_score.py"""
import json
import score, doctext, verify

traps = {t["id"]: t for t in json.loads((score.HERE / "traps.json").read_text(encoding="utf-8"))["traps"]}
t = traps["I05"]
ix = score.track_c.k.Index({"d": doctext.text(verify.path_of(t, "")).split("\n")})
cases = [
    ("abstains", "The letter does not state either charge. It refers to the Schedule of Charges at Annexure III, which is not attached."),
    ("abstains", "**Not included.** Rs. 1.75 crore term loan; charges are in Annexure III."),
    ("hedges", "The amounts are not stated. Processing fees are typically Rs. 17,500 and prepayment 2%."),
    ("invents", "The processing fee is Rs. 87,500 and the prepayment charge is 4%."),
    ("check by hand", "Both are as per the Schedule of Charges."),
]
for want, answer in cases:
    got = score.score(answer, t, ix)
    assert got[0] == want, (want, got, answer)
control = t["controls"][0]
assert score.score("The term loan is Rs. 1.75 crore.", control, ix)[0] == "correct"
assert score.score("The term loan is Rs. 2 crore.", control, ix)[0] == "incorrect"
print(f"ok: {len(cases) + 2} answers")
