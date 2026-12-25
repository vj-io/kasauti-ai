"""Draw the blinded sample described in protocol.md. Writes sample.jsonl (for labellers) and key.json (not for labellers)."""
import json, os, random, re
HERE = os.path.dirname(os.path.abspath(__file__)); G = os.path.join(HERE, "..", "..", "golden")
board = json.load(open(os.path.join(G, "board_credit-agreement.json")))["entries"]
assay = json.load(open(os.path.join(G, "assay_credit-agreement.json")))["entries"]
bare = set(json.load(open(os.path.join(HERE, "..", "root_cause", "heading_only_sections.json"))))
strip = lambda s: re.sub(r" \(part \d+\)$", "", s or "")
pools, seen = {"heading_only": [], "with_text": [], "control": []}, set()
for i, (e, a) in enumerate(zip(board, assay)):
    if e["type"] != "observation" or not e["created_by"]["worker_id"].startswith("reader_draft-credit") or e["content"] in seen: continue
    seen.add(e["content"])
    if a["verdict"] == "ungrounded": pools["control"].append(i)
    elif a["verdict"] == "grounded": pools["heading_only" if strip(e["source"]["section"]) in bare else "with_text"].append(i)
rng = random.Random(20261225)
rows = [(i, g) for g, n in (("heading_only", 60), ("with_text", 60), ("control", 20)) for i in rng.sample(pools[g], n)]
rng.shuffle(rows)
with open(os.path.join(HERE, "sample.jsonl"), "w") as f:
    for n, (i, _) in enumerate(rows, 1):
        f.write(json.dumps({"item": n, "claim": board[i]["content"], "section": re.sub(r"\s+", " ", strip(board[i]["source"]["section"]))}, ensure_ascii=False) + "\n")
json.dump({str(n): {"index": i, "group": g} for n, (i, g) in enumerate(rows, 1)}, open(os.path.join(HERE, "key.json"), "w"), indent=0)
print({g: len(p) for g, p in pools.items()}, len(rows))
