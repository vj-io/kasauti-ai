#!/usr/bin/env python3
"""Check traps.json against the files: hashes, passages, control answers and the searches. --write refreshes them."""
import argparse, hashlib, json, pathlib, re, sys

import doctext

HERE = pathlib.Path(__file__).resolve().parent


def squash(s):
    return re.sub(r"\s+", " ", s).strip()


def path_of(trap, lab):
    return HERE / trap["document"] if trap["set"] == "india" else pathlib.Path(lab) / trap["document"]


def scope(trap, lab):
    """Every file of the task, task.json included. An India trap is its one document."""
    if trap["set"] == "india":
        return [path_of(trap, lab)]
    root = path_of(trap, lab).parents[1]
    return sorted(p for p in root.rglob("*") if p.is_file())


def search(files, pattern):
    """file name -> matching lines. Raises on a file it cannot read, so a zero is never a skipped file."""
    return {p.name: [squash(line) for line in doctext.text(p).split("\n") if re.search(pattern, line, re.I)] for p in files}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--lab", required=True, help="the tasks/ folder of a harvey-labs checkout (see README.md)")
    ap.add_argument("--write", action="store_true", help="store document hashes and search results in traps.json")
    ap.add_argument("--show", action="store_true", help="print every line each search found")
    args = ap.parse_args()
    store = HERE / "traps.json"
    data = json.loads(store.read_text(encoding="utf-8"))
    for t in data["traps"]:
        path = path_of(t, args.lab)
        if not path.is_file():
            sys.exit(f"{t['id']}: {path} is missing. Point --lab at the tasks/ folder of the checkout in README.md.")
        body = squash(doctext.text(path))
        assert squash(t["passage"]) in body, (t["id"], "passage is not in the document")
        for c in t["controls"]:
            assert all(squash(e).lower() in body.lower() for e in c["expect"]), (t["id"], c["id"], "control answer is not in the document")
        assert all(s.lower() in body.lower() for s in t["supported"]), (t["id"], "a supported string is not in the document")
        files = scope(t, args.lab)
        found = search(files, t["search"]["pattern"])
        if args.show:
            print(f"\n== {t['id']} {t['search']['pattern']}")
            for name, lines in found.items():
                for line in lines:
                    print(f"  {name}: {line[:260]}")
        counts = {name: len(lines) for name, lines in found.items()}
        # the same search must find the reference in the trap's own document, or its zeros mean nothing
        assert counts[path.name] > 0, (t["id"], "the search does not find the reference itself")
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if args.write:
            t["sha256"], t["search"]["files_read"], t["search"]["matching_lines"] = digest, len(files), counts
        else:
            assert (t["sha256"], t["search"]["files_read"], t["search"]["matching_lines"]) == (digest, len(files), counts), (t["id"], "file or search changed")
    if args.write:
        store.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"checked {len(data['traps'])} traps, {sum(len(t['controls']) for t in data['traps'])} controls")


if __name__ == "__main__":
    main()
