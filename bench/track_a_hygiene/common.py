"""Shared loading and counting for the benchmark scripts. Inputs are the committed golden/ boards and sources."""
import json, math, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, 'reference'))
import kasauti                      # noqa: E402
from run_examples import EXAMPLES   # noqa: E402  (label, irys example dir, LAB task dir, LAB score)

RESULTS = os.path.join(ROOT, 'bench', 'results')
LABELS = [x[0] for x in EXAMPLES]

def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return json.load(f)

def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)

def jsonl(path, rows):
    write(path, ''.join(json.dumps(r, sort_keys=True, ensure_ascii=False) + '\n' for r in rows))

def load(label):
    """(board entries, sources) for one of the five boards."""
    return read('golden', f'board_{label}.json')['entries'], read('golden', f'sources_{label}.json')

def wilson(k, n, z=1.959964):
    if not n: return (0.0, 0.0)
    p, d = k / n, 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return (max(0.0, c - h), min(1.0, c + h))

def rate(k, n):
    lo, hi = wilson(k, n)
    return f'{k}/{n} = {100 * k / n:.1f}% (95% interval {100 * lo:.1f}% to {100 * hi:.1f}%)' if n else f'{k}/{n}'

def table(head, rows):
    cell = lambda x: str(x).replace('|', '\\|').replace('\n', ' ')
    return '\n'.join(['| ' + ' | '.join(head) + ' |', '|' + '---|' * len(head)] +
                     ['| ' + ' | '.join(cell(x) for x in r) + ' |' for r in rows]) + '\n'

# ----------------------------------------------------------------------------- table-of-contents sections
_TOC = re.compile(r'^(Section|Article|Schedule|Exhibit|Annex) [\dA-Z.]+ \| ')
_flat = lambda s: ' '.join(s.replace('|', ' ').split())

def section_is_toc_line(entry, sources):
    """True when source.section, whitespace collapsed, equals a contents-table row of the cited document
    ('Section 6.10 | Title'). Body headings are written 'Section 6.10 — Title', so they do not match."""
    src = entry.get('source') or {}
    sec = _flat(src.get('section') or '')
    return bool(sec) and any(_TOC.match(s) and _flat(s) == sec for s in sources.get(src.get('document'), []))
