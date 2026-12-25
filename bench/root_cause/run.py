"""Why did one reader invent 76 facts? Rebuild its exact input with the framework's published code.

No model calls. Needs pandoc (the framework's own Word reader uses it) and the two public repositories
that scripts/repro.sh fetches. Usage:
    python3 -B bench/root_cause/run.py <irys checkout> <harvey-labs checkout> [path to pandoc]
"""
import collections, glob, importlib.util, json, os, re, shutil, subprocess, sys, types

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
irys, lab = sys.argv[1], sys.argv[2]
pandoc = sys.argv[3] if len(sys.argv) > 3 else shutil.which("pandoc") or sys.exit("pandoc not found: install it or pass its path")

# Load upstream's section indexer alone, without the packages that call models.
pkg = types.ModuleType("up"); pkg.__path__ = [os.path.join(irys, "src/swarm")]; sys.modules["up"] = pkg
def load(name):
    spec = importlib.util.spec_from_file_location("up." + name, os.path.join(irys, "src/swarm", name + ".py"))
    mod = importlib.util.module_from_spec(spec); sys.modules["up." + name] = mod; spec.loader.exec_module(mod); return mod
load("models"); section_index = load("section_index")

BOARD = "examples/compare-credit-agreement-to-commitment-letter/swarm/blackboard_iter_12_final.json"
TASK = "tasks/banking-finance/compare-credit-agreement-to-commitment-letter"
DOC = "draft-credit-agreement.docx"
board = json.load(open(os.path.join(irys, BOARD)))
assay = json.load(open(os.path.join(ROOT, "golden/assay_credit-agreement.json")))["entries"]
doc = next(d for d in board["documents"] if d["name"] == DOC)
path = glob.glob(os.path.join(lab, TASK, "**", DOC), recursive=True)[0]
# Same flags as src/ingestion/docx.py
text = subprocess.run([pandoc, path, "-t", "markdown", "--wrap=none", "--track-changes=accept"],
                      capture_output=True, text=True, check=True).stdout
sections = section_index.build_section_index(text).sections

# The two conditions in _execute_initial_reading (src/swarm/__init__.py): level <= 2 and at least 50 characters.
sent = {s.name: text[s.start_char:s.end_char] for s in sections if s.level <= 2 and len(text[s.start_char:s.end_char].strip()) >= 50}
after_heading = lambda t: "\n".join(t.strip().split("\n")[1:]).strip()
heading_only = {n for n, t in sent.items() if len(after_heading(t)) < 50}
recorded = {re.sub(r" \(part \d+\)$", "", n) for n in doc["sections_read"]} & set(doc["headings"])

groups = {"heading_only": collections.Counter(), "with_text": collections.Counter()}
unsupported_elsewhere = 0
for e, a in zip(board["entries"], assay):
    if e["type"] != "observation": continue
    reader = e["created_by"]["worker_id"].startswith("reader_draft-credit")
    name = re.sub(r" \(part \d+\)$", "", e["source"].get("section") or "")
    if reader: groups["heading_only" if name in heading_only else "with_text"][a["verdict"]] += 1
    elif a["verdict"] == "ungrounded": unsupported_elsewhere += 1
out = {
    "upstream_commit": subprocess.run(["git", "-C", irys, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip(),
    "document": DOC,
    "headings_rebuilt": len(sections), "headings_on_board": len(doc["headings"]),
    "headings_identical": [s.name for s in sections] == doc["headings"],
    "sections_sent": len(sent), "sections_sent_equal_sections_recorded_as_read": set(sent) == recorded,
    "sections_sent_with_heading_only": len(heading_only),
    "findings_requested_by_prompt": doc["structural_profile"]["numbered_items"],
    "observations": {k: {"total": sum(c.values()), **dict(sorted(c.items()))} for k, c in groups.items()},
    "unsupported_from_other_workers": unsupported_elsewhere,
    "examples": {n: sent[n].strip() for n in sorted(heading_only) if re.match(r"(Section (2\.06|6\.10)|Schedule 6\.0[12]) ", n)},
}
json.dump(out, open(os.path.join(ROOT, "bench/results/root_cause.json"), "w"), indent=1, sort_keys=True, ensure_ascii=False)
json.dump(sorted(heading_only), open(os.path.join(HERE, "heading_only_sections.json"), "w"), indent=1)
print(json.dumps(out, indent=1, ensure_ascii=False))
