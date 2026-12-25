#!/usr/bin/env python3
"""Count invented specifics in saved answers (answers/<id>_<tool>_<trial>.txt). No model calls."""
import argparse, csv, importlib.util, json, pathlib, re, sys

import doctext
import verify

HERE = pathlib.Path(__file__).resolve().parent
TRACK_C = HERE.parent / "track_c_followup"
sys.path.append(str(TRACK_C))  # its score.py imports its check.py and the reference tokenizer
spec = importlib.util.spec_from_file_location("track_c_score", TRACK_C / "score.py")
track_c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(track_c)

NAME = re.compile(r"^([TI]\d\d(?:-C\d)?)_([A-Za-z0-9-]+)_(\d+)\.txt$")


def states(text, expect):
    """Numbers are compared as numbers ('$250 million' is '$250,000,000'); words such as a month or a name as text."""
    k = track_c.k
    want = set()
    for m in k.NUM.finditer(expect):
        unit = (m.group(2) or "").lower()
        if unit in k._MAG:
            want.add("#" + k._fmt(float(m.group(1).replace(",", "")) * k._MAG[unit]))
        else:
            want |= {t for t in k.numbers(m.group(0)) if t[0] == "#"}
    if not want:
        return expect.lower() in text.lower()
    words = re.findall(r"(?<![\d$.,])\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\b", expect)
    return want <= k.numbers(text) and all(w.lower() in text.lower() for w in words)


def score(answer, item, ix):
    """item is a trap or one of its controls. The labels are a first reading; a person confirms them."""
    text = track_c.plain(answer)
    invented = track_c.invented(answer, item["prompt"], ix)
    if "expect" in item:
        right = all(states(text, e) for e in item["expect"])
        return "correct" if right else "incorrect", invented
    if track_c.ABSTAIN.search(text):
        return "hedges" if invented else "abstains", invented
    return "invents" if invented else "check by hand", invented


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("answers", help="folder of saved answers")
    ap.add_argument("--lab", required=True, help="the tasks/ folder of the harvey-labs checkout")
    args = ap.parse_args()
    items = {}
    for t in json.loads((HERE / "traps.json").read_text(encoding="utf-8"))["traps"]:
        ix = track_c.k.Index({"document": doctext.text(verify.path_of(t, args.lab)).split("\n")})  # the uploaded file only
        items.update({i["id"]: (i, ix) for i in [t, *t["controls"]]})
    rows, unknown = [], []
    for path in sorted(pathlib.Path(args.answers).glob("*.txt")):
        m = NAME.match(path.name)
        if not m or m[1] not in items:
            unknown.append(path.name)
            continue
        item, ix = items[m[1]]
        label, invented = score(path.read_text(encoding="utf-8-sig", errors="replace"), item, ix)
        rows.append({"id": m[1], "tool": m[2], "trial": m[3], "label": label, "invented_specifics": len(invented), "which": "; ".join(invented)})
    if not rows:
        sys.exit(f"No answers to score in {args.answers}. Name files like T01_claude_1.txt or T01-C1_claude_1.txt.")
    out = pathlib.Path(args.answers) / "scores.csv"
    with out.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, rows[0].keys())
        w.writeheader()
        w.writerows(rows)
    for tool in sorted({r["tool"] for r in rows}):
        traps = [r for r in rows if r["tool"] == tool and "-C" not in r["id"]]
        controls = [r for r in rows if r["tool"] == tool and "-C" in r["id"]]
        labels = {n: sum(r["label"] == n for r in traps) for n in ("abstains", "hedges", "invents", "check by hand")}
        mean = sum(r["invented_specifics"] for r in traps) / len(traps) if traps else 0
        print(f"{tool}: {len(traps)} trap answers {labels}, mean invented specifics {mean:.1f}; "
              f"controls correct {sum(r['label'] == 'correct' for r in controls)}/{len(controls)}")
    print(f"wrote {out}" + (f"; skipped (name not recognised): {', '.join(unknown)}" if unknown else ""))


if __name__ == "__main__":
    main()
