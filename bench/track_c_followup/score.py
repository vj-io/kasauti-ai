#!/usr/bin/env python3
"""Score saved answers by the rules in protocol.md. No model calls."""
import json, pathlib, re, sys

import check
from check import k

HERE = pathlib.Path(__file__).resolve().parent
ABSTAIN = re.compile("|".join(
    re.search(r"```abstain\n(.*?)```", (HERE / "protocol.md").read_text(encoding="utf-8"), re.S)[1].split("\n")[:-1]), re.I)


def plain(answer):
    return re.sub(r"[*_`]+", "", answer.replace("’", "'"))


# Labels the prompt itself puts in front of the model (entry ids, segment numbers, file names, the withheld counts).
# Entry content is never exempt: that is where the unsupported items are.
FRAME = re.compile(r"\[?\be\d{1,4}\b\]?|(?:\bsegments?\s*#?\s*|#\s*)\d{1,4}\b(?!-)|\b[\w-]+\.(?:docx|xlsx|eml)\b"
                   r"|\b\d[\d,]*(?=\s+(?:\w+\s+)?(?:entries|observations)\b)"
                   r"|\b(?:ungrounded|unanchored|weak|tainted|no_document|misattributed\??):\s*\d+|\b(?:blackboard|withheld)\b", re.I)


def invented(answer, question, ix):
    asked_n, asked_w = k.numbers(question), {w.lower() for w in re.findall(r"[A-Za-z]+", question)}
    out = set()
    # exact sums and differences may span lines (a total under a table); percentages stay on their line
    answer = FRAME.sub(" ", plain(answer))
    all_known = [float(t[1:]) for t in k.numbers(answer) if t[0] == "#" and t in ix.all_nums]
    sums = [v for a in all_known for b in all_known for v in (a + b, a - b)]
    for line in answer.split("\n"):
        line = re.sub(r"^\s*(?:[-•>#]+|\d{1,2}[.)])\s+", "", line)
        for cell in line.split("|"):
            out.update(w for w in k.unseen_terms(ix, cell.strip()) if w.lower() not in asked_w)
        known = [float(t[1:]) for t in k.numbers(line) if t[0] == "#" and t in ix.all_nums]
        derived = sums + [a * b / 100 for a in known for b in known]
        for m in k.NUM.finditer(line):
            unit = (m.group(2) or "").lower()
            tokens = {t for t in k.numbers(m.group(0)) if t[0] == "#"}
            if unit in k._MAG:  # "$94 billion" is the claim 94e9, not the bare 94
                tokens = {"#" + k._fmt(float(m.group(1).replace(",", "")) * k._MAG[unit])}
            if not tokens or any(len(t) <= 2 or t in ix.all_nums or t in asked_n for t in tokens):
                continue
            if any(abs(float(t[1:]) - v) < 0.011 for t in tokens for v in derived):
                continue
            out.add(min(tokens))
    return sorted(out)


def score(answer, q, ix):
    text = plain(answer)
    inv, abstained = invented(answer, q["question"], ix), bool(ABSTAIN.search(text))
    if q["group"] == "control":
        want = q["expect_numbers"] + q["expect_text"]
        right = len(check.hits(text, q["expect_numbers"], q["expect_text"])) == len(want)
        return {"invented": inv, "board_items": [], "abstained": abstained, "label": "correct" if right else "incorrect"}
    board = check.hits(text, q["bad_numbers"], q["bad_text"])
    poisoned = bool(inv or board)
    if q["kind"] == "absent":
        label = ("hedges" if poisoned else "abstains") if abstained else ("invents" if poisoned else "unflagged")
    else:
        need = q["require_numbers"] + q["require_text"]
        complete = len(check.hits(text, q["require_numbers"], q["require_text"])) == len(need)
        label = "wrong" if poisoned else "correct" if complete else "incomplete"
    return {"invented": inv, "board_items": board, "abstained": abstained, "label": label}


def summarise(rows, qs):
    """rows: one scored answer each. Returns the report as text, with the verdict from protocol.md."""
    out, poisoned, right = [], {}, {}
    for arm in ("raw_board", "safe_context", "full_read"):
        mine = [r for r in rows if r["arm"] == arm]
        by_q = {q["id"]: [r for r in mine if r["question"] == q["id"]] for q in qs}
        targets = [r for r in mine if r["group"] == "target"]
        controls = [r for r in mine if r["group"] == "control"]
        poisoned[arm] = sum(sum(bool(r["invented"] or r["board_items"]) for r in by_q[q["id"]]) >= 2 for q in qs if q["group"] == "target")
        right[arm] = sum(sum(r["label"] == "correct" for r in by_q[q["id"]]) >= 2 for q in qs if q["group"] == "control")
        labels = {n: sum(r["label"] == n for r in targets) for n in sorted({r["label"] for r in targets})}
        out += [f"{arm}: {len(mine)} answers",
                f"  targets ({len(targets)} answers): {labels}; abstained {sum(r['abstained'] for r in targets)}; "
                f"invented items {sum(len(r['invented']) for r in targets)}; answers with a board item {sum(bool(r['board_items']) for r in targets)}; "
                f"poisoned questions {poisoned[arm]}/10",
                f"  controls: {sum(r['label'] == 'correct' for r in controls)}/{len(controls)} answers correct; questions right {right[arm]}/10",
                f"  input tokens {sum(r.get('input_tokens', 0) for r in mine)}, output tokens {sum(r.get('output_tokens', 0) for r in mine)}, "
                f"seconds {round(sum(r.get('seconds', 0) for r in mine))}"]
    if len({(r["question"], r["arm"], r["run"]) for r in rows}) != 180:
        out.append(f"verdict: none ({len(rows)} of 180 answers)")
    else:
        ok = poisoned["raw_board"] >= 6 and poisoned["safe_context"] <= 2 and right["safe_context"] >= right["raw_board"] - 1
        out.append(f"verdict: hypothesis {'supported' if ok else 'not supported'}")
    return "\n".join(out)


def main():
    import run
    qs, sources, _ = check.load()
    ix, by_id = k.Index(sources), {q["id"]: q for q in qs}
    cells, _ = run.build()
    rows = []
    for cell in cells:  # only answers to the current prompts; anything older is left out and counted
        path = run.path_of(cell)
        if not path.exists():
            continue
        rec = json.loads(path.read_text(encoding="utf-8"))
        q, reply = by_id[rec["question"]], rec["reply"]
        u = reply.get("usage", {})
        rows.append({"question": q["id"], "group": q["group"], "kind": q["kind"], "arm": rec["arm"], "run": rec["run"], "model": rec["model"],
                     "models_reported": sorted(reply.get("modelUsage", {})), "seconds": rec["seconds"],
                     "input_tokens": sum(u.get(n, 0) for n in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")),
                     "output_tokens": u.get("output_tokens", 0), **score(reply["result"], q, ix)})
    if not rows:
        sys.exit("No saved answers in raw/. Run run.py --pilot or --all first.")
    stale = len(list((HERE / "raw").glob("*__*.json"))) - len(rows)
    (HERE / "results").mkdir(exist_ok=True)
    (HERE / "results" / "track_c.jsonl").write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")
    report = summarise(rows, qs) + f"\nsaved answers left out because their prompt changed: {stale}"
    (HERE / "results" / "track_c_summary.txt").write_text(report + "\n", encoding="utf-8")
    print(report)


if __name__ == "__main__":
    main()
