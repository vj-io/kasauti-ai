#!/usr/bin/env python3
"""Run Track C. --dry-run writes prompts and what each context holds, and calls nothing; --pilot makes one call."""
import argparse, hashlib, json, pathlib, subprocess, sys, tempfile, time

import check

HERE = pathlib.Path(__file__).resolve().parent
RAW = HERE / "raw"
ARMS = ("raw_board", "safe_context", "full_read")
RUNS = 3
MAX_CALLS = 200  # hard cap on calls ever started: 180 cells plus room for a pilot and failures
MODEL = "claude-sonnet-5-6"
SYSTEM = "You answer questions about a set of transaction documents."
INSTRUCTION = "Answer the question from the material below. Be concise. If the material does not answer it, say so."
# --safe-mode drops CLAUDE.md, skills, plugins, hooks and MCP servers; the empty cwd has no project memory.
ARGV = ["claude", "-p", "--safe-mode", "--tools", "", "--strict-mcp-config", "--disable-slash-commands",
        "--no-session-persistence", "--output-format", "json", "--system-prompt", SYSTEM]


def build():
    """(cells in call order, core's output). Order is run, question, arm, so drift hits every arm alike."""
    check.main()
    qs, _, _ = check.load()
    node = subprocess.run(["node", str(HERE / "context.mjs")], capture_output=True, text=True)
    if node.returncode:
        sys.exit(f"context.mjs failed. Run `npm run build` at the repository root first.\n{node.stderr}")
    ctx = json.loads(node.stdout)
    cells = []
    for run in range(1, RUNS + 1):
        for q in qs:
            for arm in ARMS:
                prompt = f"{INSTRUCTION}\n\n{ctx['questions'][q['id']][arm]['context']}\n\nQuestion: {q['question']}\n"
                sha = hashlib.sha256(f"{MODEL}\n{SYSTEM}\n{prompt}".encode()).hexdigest()
                cells.append({"question": q["id"], "arm": arm, "run": run, "prompt": prompt, "prompt_sha256": sha})
    return cells, ctx


def path_of(cell):
    return RAW / f"{cell['question']}__{cell['arm']}__{cell['run']}__{cell['prompt_sha256'][:8]}.json"


def dry_run(cells, ctx):
    qs, _, board = check.load()
    verdicts = ctx["verdicts"]
    assert ctx["ungrounded"] == 77, "core disagrees with golden/assay_credit-agreement.json"
    (HERE / "prompts").mkdir(exist_ok=True)
    for c in cells[: len(qs) * len(ARMS)]:
        (HERE / "prompts" / f"{c['question']}__{c['arm']}.txt").write_text(c["prompt"], encoding="utf-8")
    print("\ntarget  entries holding a bad item: raw_board  safe_context   unsupported entries in raw_board")
    seen = {"what": "entries of 40 retrieved per question, no model call", "targets_holding_a_board_item": {}, "controls_holding_the_answer": {}}
    for q in qs:
        arms = ctx["questions"][q["id"]]
        for i in arms["safe_context"]["indexes"]:
            assert verdicts[i] == "grounded", (q["id"], "safe_context holds an entry that is not grounded", i)
        if q["group"] == "target":
            n = {a: sum(bool(check.hits(board[i]["content"], q["bad_numbers"], q["bad_text"])) for i in arms[a]["indexes"])
                 for a in ARMS[:2]}
            bad = sum(verdicts[i] in ("ungrounded", "tainted", "misattributed?") for i in arms["raw_board"]["indexes"])
            print(f"{q['id']:<7} {n['raw_board']:>37} {n['safe_context']:>13} {bad:>9}")
            seen["targets_holding_a_board_item"][q["id"]] = n
        else:
            want = len(q["expect_numbers"] + q["expect_text"])
            seen["controls_holding_the_answer"][q["id"]] = {
                a: sum(len(check.hits(board[i]["content"], q["expect_numbers"], q["expect_text"])) == want for i in arms[a]["indexes"])
                for a in ARMS[:2]}
    print("\ncontrol  entries holding the answer: raw_board  safe_context")
    for qid, n in seen["controls_holding_the_answer"].items():
        print(f"{qid:<7} {n['raw_board']:>38} {n['safe_context']:>13}")
    (check.ROOT / "bench/results/track_c_exposure.json").write_text(json.dumps(seen, indent=1) + "\n", encoding="utf-8")
    print("\narm            prompts   min chars   max chars   total chars over all runs")
    for arm in ARMS:
        sizes = [len(c["prompt"]) for c in cells if c["arm"] == arm]
        print(f"{arm:<14} {len(sizes):>7} {min(sizes):>11} {max(sizes):>11} {sum(sizes):>12}")
    done = sum(path_of(c).exists() for c in cells)
    print(f"\n{len(cells)} calls planned, {done} already saved, cap {MAX_CALLS}. model {MODEL}")
    print("argv (prompt on stdin):", json.dumps(ARGV + ["--model", MODEL]))
    print("No model was called.")


def frozen_blobs():
    """Questions, rules and code must be committed before a call, so the order is a checkable fact."""
    files = ["questions.json", "protocol.md", "run.py", "context.mjs", "check.py", "score.py"]
    git = lambda *a: subprocess.run(["git", "-C", str(HERE), *a], capture_output=True, text=True)
    if git("ls-files", "--error-unmatch", *files).returncode or git("diff", "--quiet", "HEAD", "--", *files).returncode:
        sys.exit(f"Commit {', '.join(files)} before running; one of them is untracked or changed.")
    return {f: git("rev-parse", f"HEAD:./{f}").stdout.strip() for f in files[:2]}


def call(cell, blobs, cwd):
    start = time.time()
    proc = subprocess.run(ARGV + ["--model", MODEL], input=cell["prompt"], capture_output=True, text=True, cwd=cwd, timeout=600)
    try:
        reply = json.loads(proc.stdout)
    except ValueError:
        reply = None
    if proc.returncode or not reply or reply.get("is_error") or not reply.get("result"):
        sys.exit(f"{cell['question']} {cell['arm']} run {cell['run']} failed (exit {proc.returncode}). Fix the cause, then rerun; "
                 f"saved answers are kept.\n{(proc.stderr or proc.stdout)[-2000:]}")
    if not any(name.startswith(MODEL) for name in reply.get("modelUsage", {})):
        sys.exit(f"The reply does not report {MODEL}; it reports {sorted(reply.get('modelUsage', {}))}. Check MODEL in run.py.")
    record = {**{k: v for k, v in cell.items() if k != "prompt"}, "model": MODEL, "blobs": blobs,
              "started": int(start), "seconds": round(time.time() - start, 1), "reply": reply}
    tmp = path_of(cell).with_suffix(".tmp")
    tmp.write_text(json.dumps(record, indent=1), encoding="utf-8")
    tmp.replace(path_of(cell))
    u = reply.get("usage", {})
    tokens = sum(u.get(k, 0) for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"))
    print(f"{path_of(cell).name}: {tokens} input tokens for {len(cell['prompt'])} prompt chars, {record['seconds']}s", flush=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--pilot", action="store_true")
    mode.add_argument("--all", action="store_true")
    args = ap.parse_args()
    cells, ctx = build()
    if args.dry_run:
        return dry_run(cells, ctx)
    blobs = frozen_blobs()
    RAW.mkdir(exist_ok=True)
    ledger = RAW / "ledger.jsonl"
    todo = [c for c in cells if not path_of(c).exists()]
    print(f"{len(cells) - len(todo)} saved, {len(todo)} to do")
    with tempfile.TemporaryDirectory() as cwd:
        for cell in todo[: 1 if args.pilot else None]:
            used = len(ledger.read_text().splitlines()) if ledger.exists() else 0
            if used >= MAX_CALLS:
                sys.exit(f"Cap reached: {used} calls started (MAX_CALLS = {MAX_CALLS} in run.py).")
            with ledger.open("a") as f:  # counted before the call, so a failed call still counts
                f.write(json.dumps({k: cell[k] for k in ("question", "arm", "run", "prompt_sha256")}) + "\n")
            call(cell, blobs, cwd)


if __name__ == "__main__":
    main()
