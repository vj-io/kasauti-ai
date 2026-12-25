"""Score the labels as protocol.md says. python3 score.py            lists the disagreements (without the group)
                                        python3 score.py --final    needs adjudicated.jsonl; writes ../results/grounded_precision.json"""
import json, math, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
rows = lambda name: {r["item"]: r for r in map(json.loads, open(os.path.join(HERE, name)))}
a, b, sample = rows("labels_a.jsonl"), rows("labels_b.jsonl"), rows("sample.jsonl")
LABELS = {"stated", "not_stated", "contradicted"}
for name, x in (("a", a), ("b", b)):
    assert set(x) == set(sample) and all(r["label"] in LABELS for r in x.values()), f"labels_{name}.jsonl is incomplete"
split = [n for n in sorted(sample) if a[n]["label"] != b[n]["label"]]
if "--final" not in sys.argv:
    for n in split: print(json.dumps({**sample[n], "first": {k: a[n][k] for k in ("label", "passage", "why")}, "second": {k: b[n][k] for k in ("label", "passage", "why")}}, ensure_ascii=False))
    sys.exit()
c, key = rows("adjudicated.jsonl"), json.load(open(os.path.join(HERE, "key.json")))
assert set(c) == set(split), "adjudicated.jsonl must hold exactly the disagreements"
final = {n: (c if n in c else a)[n]["label"] for n in sample}
def wilson(k, n, z=1.959964):
    p = k / n; d = 1 + z*z/n; m = p + z*z/(2*n); h = z * math.sqrt(p*(1-p)/n + z*z/(4*n*n))
    return [round(100*(m-h)/d, 1), round(100*(m+h)/d, 1)]
groups = {}
for g in ("heading_only", "with_text", "control"):
    items = [n for n in sample if key[str(n)]["group"] == g]; k = sum(final[n] == "stated" for n in items)
    groups[g] = {"items": len(items), "stated": k, "contradicted": sum(final[n] == "contradicted" for n in items), "stated_pct": round(100*k/len(items), 1), "interval_95": wilson(k, len(items)),
                 "stated_by_labeller": [sum(x[n]["label"] == "stated" for n in items) for x in (a, b)]}
same_stated = sum((a[n]["label"] == "stated") == (b[n]["label"] == "stated") for n in sample)
control_ok = groups["control"]["items"] - groups["control"]["stated"] >= 18
gap = groups["with_text"]["stated_pct"] - groups["heading_only"]["stated_pct"]
out = {"labellers": "two AI models working apart; no human labels. Each let the same third model review its labels once and then changed one: they agreed on 138 of 140 before that and on all 140 after, so they are not fully independent", "agree_on_label": len(sample) - len(split), "agree_on_stated_or_not": same_stated, "of": len(sample),
       "groups": groups, "control_passed": control_ok, "gap_points": round(gap, 1), "rule_met_report_separately_and_withhold": control_ok and gap >= 10}
json.dump(out, open(os.path.join(HERE, "..", "results", "grounded_precision.json"), "w"), indent=1, sort_keys=True); print(json.dumps(out, indent=1))
