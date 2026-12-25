#!/usr/bin/env python3
"""
Kasauti reference implementation (v0, Python, zero LLM calls, stdlib only).

  assay(board, sources) -> per-entry grounding verdicts + taint trace + summary

Verifies source -> state: is every observation on a blackboard actually supported by the
document it cites?  Pipeline:
  1. segment sources (done by extract.py)            2. index segments (IDF, numbers weighted 3x)
  3. retro-anchor each entry to <=3 source segments  4. hard-fact checks (numbers, section refs)
  5. verdict per entry                               6. taint propagation to derived entries
This file is the executable spec for the TypeScript port (packages/core). Keep them in sync
through the golden vectors written by run_examples.py.
"""
from __future__ import annotations
import collections, json, math, re, unicodedata

# ----------------------------------------------------------------------------- tokens
STOP = set("the a an of to in and or for on at by with is are was were be been as that this which it its from shall will "
           "may not no any all such each other than under per into their there has have had if then so also only upon "
           "within without between both more less".split())
_MAG = {'thousand': 1e3, 'k': 1e3, 'million': 1e6, 'mm': 1e6, 'm': 1e6, 'billion': 1e9, 'bn': 1e9, 'b': 1e9,
        'mn': 1e6, 'trillion': 1e12, 'tn': 1e12, 'lakh': 1e5, 'lakhs': 1e5, 'lac': 1e5, 'lacs': 1e5, 'crore': 1e7, 'crores': 1e7, 'cr': 1e7}
NUM = re.compile(r'\$?\s?(\d[\d,]*(?:\.\d+)?|(?<![\w.])\.\d+)\s?(%|per\s?cent|percent|bps|basis points|thousand|million|billion|trillion|lakhs?|lacs?\b|crores?|cr\b|[bmt]n\b|[kKmMbB]{1,2}\b)?', re.I)
WORD = re.compile(r"[A-Za-z][A-Za-z'\-]+")
SECREF = re.compile(r'\b(Section|Article|Clause|Schedule|Exhibit|Annex(?:ure)?|Rule|Paragraph)\s+(\d+(?:\.\d+)*[A-Z]?)', re.I)

def _fmt(f: float) -> str:
    # round(), not int(): 4.1 * 1e6 is 4099999.9999999995, and int() would make '$4.1 million' != '$4,100,000'.
    return str(round(f)) if abs(f - round(f)) < 1e-9 else repr(round(f, 6))

def numbers(text: str) -> set[str]:
    """Canonical numeric literals in `text`. '$94 million' == '$94,000,000'; '25 bps' == '0.25%'."""
    out = set()
    for m in NUM.finditer(text):
        raw, unit = m.group(1).replace(',', ''), (m.group(2) or '').lower().replace(' ', '')
        try: f = float(raw)
        except ValueError: continue
        if unit in ('%', 'percent', 'percent'.replace(' ', ''), 'percent', 'percent') or unit.startswith('per'):
            out.add('%' + _fmt(f)); out.add('#' + _fmt(f))
        elif unit in ('bps', 'basispoints'):
            out.add('#' + _fmt(f)); out.add('%' + _fmt(f / 100)); out.add('#' + _fmt(f / 100))
        elif unit in _MAG:
            out.add('#' + _fmt(f * _MAG[unit])); out.add('#' + _fmt(f))
        else:
            out.add('#' + _fmt(f))
    return out

def fold(text: str) -> str:
    """Strip diacritics so 'Zürich' and 'Zurich' compare equal. JS: s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')"""
    return ''.join(ch for ch in unicodedata.normalize('NFKD', text) if not ('\u0300' <= ch <= '\u036f'))

def words(text: str) -> set[str]:
    return {w.lower() for w in WORD.findall(fold(text)) if w.lower() not in STOP and len(w) > 2}

def toks(text: str) -> set[str]:
    return numbers(text) | words(text)

def hard_numbers(text: str) -> set[str]:
    """Numbers worth checking: >= 2 significant chars (skips list markers like '(1)')."""
    return {t for t in numbers(text) if t[0] == '#' and len(t) > 2}

def bare_digits(text: str, known: set[str]) -> set[str]:
    """Digits that need no source of their own: '175' in '175 bps' when a source says 1.75%, '485' in '$485 million' when one
    says $485,000,000. Not when the same digits also stand on their own in the text."""
    bare, own = set(), set()
    for m in NUM.finditer(text):
        raw, unit = float(m.group(1).replace(',', '')), (m.group(2) or '').lower().replace(' ', '')
        bps = unit in ('bps', 'basispoints')
        if bps or unit in _MAG:
            written = '%' + _fmt(raw / 100) if bps else '#' + _fmt(raw * _MAG[unit])
            (bare if written in known else own).add('#' + _fmt(raw))
        else: own.add('#' + _fmt(raw))
    return bare - own

# ----------------------------------------------------------------------------- index + anchoring
class Index:
    def __init__(self, docs: dict[str, list[str]]):
        self.docs = docs
        self.seg = {}                      # (doc, i) -> token set
        df = collections.Counter()
        for d, segs in docs.items():
            for i, s in enumerate(segs):
                t = toks(s); self.seg[(d, i)] = t
                for x in t: df[x] += 1
        self.N = max(1, len(self.seg))
        self.wt = {t: int(round(1000 * math.log(1 + self.N / c))) for t, c in df.items()}
        self.w_unseen = int(round(1000 * math.log(1 + self.N)))
        self.inv = collections.defaultdict(set)
        for k, t in self.seg.items():
            for x in t: self.inv[x].add(k)
        self.doc_nums = {d: set().union(*[numbers(s) for s in segs]) if segs else set() for d, segs in docs.items()}
        self.all_nums = set().union(*self.doc_nums.values()) if self.doc_nums else set()
        self.doc_text = {d: re.sub(r'\s+', ' ', fold(' '.join(segs))).lower() for d, segs in docs.items()}
        self.vocab = set(re.findall(r'[a-z]+', ' '.join(self.doc_text.values())))   # every alphabetic run, lower-cased

    def w(self, t: str) -> int:
        """Integer milli-weight. Integers make every sum exact, order-independent and identical across languages."""
        return self.wt.get(t, self.w_unseen) * (3 if t[0] in '#%' else 1)

def anchor(ix: Index, content: str, doc: str | None, max_segs: int = 3):
    """Greedy weighted set-cover of the entry's tokens by source segments of the cited document.
    Returns (anchors, alternates, covered_weight, total_weight). All arithmetic is on integers and every
    iteration order is fixed, so the result is identical on every run and in every language."""
    et = toks(content)
    if not et: return [], [], 0, 0
    mass = sum(ix.w(t) for t in et)
    cand = collections.Counter()
    for t in et:
        wt = ix.w(t)
        for k in ix.inv.get(t, ()):
            if doc and k[0] != doc: continue
            cand[k] += wt
    pool = [k for k, _ in sorted(cand.items(), key=lambda kv: (-kv[1], kv[0][0], kv[0][1]))[:80]]
    remaining, chosen, covered = set(et), [], 0
    for _ in range(max_segs):
        best, gain = None, 0
        for k in pool:                                   # fixed order; strict '>' keeps the first on ties
            g = sum(ix.w(t) for t in remaining & ix.seg[k])
            if g > gain: best, gain = k, g
        if best is None or gain * 100 < 8 * mass: break  # a further anchor must add at least 8% of the weight
        chosen.append(best); covered += gain; remaining -= ix.seg[best]
    alts = []
    if chosen:
        top = sum(ix.w(t) for t in et & ix.seg[chosen[0]])
        alts = [k for k in pool if k not in chosen and sum(ix.w(t) for t in et & ix.seg[k]) * 10 >= 9 * top][:8]
    return chosen, alts, covered, mass

# ----------------------------------------------------------------------------- document + term helpers
def _stem(name: str) -> str:
    """'Draft-Credit_Agreement.docx' -> 'draft credit agreement'"""
    n = re.sub(r'\.[A-Za-z0-9]{2,5}$', '', name.strip())
    return re.sub(r'[^a-z0-9]+', ' ', n.lower()).strip()

def resolve_document(ix: 'Index', cited: str | None) -> str | None:
    """Map a cited name to a known source document: exact, then same stem, then a unique containment match."""
    if not cited: return None
    if cited in ix.docs: return cited
    c = _stem(cited)
    if not c: return None
    same = [d for d in ix.docs if _stem(d) == c]
    if len(same) == 1: return same[0]
    cont = [d for d in ix.docs if _stem(d) and _contains(c, _stem(d))]
    return cont[0] if len(cont) == 1 else None

def _contains(cited: str, known: str) -> bool:
    """Whole words only. 'meeting notes' names 'notes'; 'side letter no 7' does not name 'letter', because the number says which letter it is."""
    if f' {cited} ' in f' {known} ': return True
    return f' {known} ' in f' {cited} ' and (' ' in known or not re.search(r'[0-9]', cited.replace(known, '', 1)))

CAPWORD = re.compile(r'\b[A-Z][a-z]{3,}\b')

def unseen_terms(ix: 'Index', content: str) -> list[str]:
    """Capitalised words (not sentence-initial) that occur in no source document, in any letter case."""
    out = set(); content = fold(content)
    for m in CAPWORD.finditer(content):
        i = m.start()
        if i == 0: continue
        if i >= 2 and content[i - 1] in ' \n\t' and content[i - 2] in '.!?:': continue
        if m.group(0).lower() not in ix.vocab: out.add(m.group(0))
    return sorted(out)

# ----------------------------------------------------------------------------- hard-fact checks
def _derivable(n: float, others: list[float]) -> bool:
    """True if n is a simple arithmetic combination of numbers that ARE in the entry (a computed value)."""
    eq = lambda a, b: abs(a - b) <= max(0.005 * abs(b), 0.011)
    for i, a in enumerate(others):
        for b in others[i:]:
            for v in (a + b, abs(a - b), a * b, a * b / 100.0, a * b / 10000.0,
                      (a / b if b else None), (b / a if a else None),
                      (a / b * 100 if b else None), (b / a * 100 if a else None)):
                if v is not None and eq(v, n): return True
    return False

def check_entry(ix: Index, e: dict) -> dict:
    src = e.get('source') or {}
    cited = (src.get('document') or '').strip()
    doc = resolve_document(ix, cited)
    typ = e.get('type'); content = e.get('content', '')
    chosen, alts, covered, mass = anchor(ix, content, doc)
    cov = covered / mass if mass else 0.0
    flags, absent, elsewhere = [], [], []
    if cited and not doc: flags.append('unknown_document:' + cited)
    if doc:
        nums = hard_numbers(content)
        vals = sorted(float(t[1:]) for t in nums)
        if typ == 'observation': nums -= bare_digits(content, ix.all_nums)
        for t in sorted(nums):
            if t in ix.doc_nums[doc]: continue
            (elsewhere if t in ix.all_nums else absent).append(t)
        # A number computed inside the entry is not fabricated. In an observation the numbers it is computed from
        # must come from a source or be computed themselves: an invented number cannot vouch for another.
        known = [v for v in vals if typ != 'observation' or '#' + _fmt(v) in ix.all_nums]
        while len(vals) <= 100:                                    # quadratic; the published entries hold at most 21 numbers
            computed = [t for t in absent if _derivable(float(t[1:]), [v for v in known if _fmt(v) != t[1:]])]
            if not computed: break
            absent = [t for t in absent if t not in computed]
            known = sorted(known + [float(t[1:]) for t in computed])
        for kind, num in SECREF.findall(content):
            ref = f'{kind.lower()} {num.lower()}'
            # 'Section 6.1' is not 'Section 6.14'. Other entries keep the looser test: their flags decide nothing, and golden/ is frozen.
            named = (lambda t: re.search(re.escape(ref) + r'(?!\d)', t)) if typ == 'observation' else (lambda t: ref in t)
            if named(ix.doc_text[doc]): continue
            if re.search(r'(?<![\d.])' + re.escape(num.lower()) + r'(?![\d])', ix.doc_text[doc]): continue
            if any(named(t) for t in ix.doc_text.values()): flags.append(f'ref_in_other_doc:{kind} {num}')
            else: flags.append(f'nonexistent_ref:{kind} {num}')
    if absent: flags.append('number_absent_from_all_sources:' + ','.join(a[1:] for a in absent))
    if elsewhere: flags.append('number_only_in_other_doc:' + ','.join(a[1:] for a in elsewhere))
    terms = unseen_terms(ix, content) if typ == 'observation' else []
    if terms: flags.append('term_absent_from_all_sources:' + ','.join(terms))
    obs = typ == 'observation'
    if not cited: verdict = 'no_document'
    elif not doc: verdict = 'ungrounded' if obs else 'no_document'       # an observation must come from a known source
    elif obs and (absent or any(f.startswith('nonexistent_ref') for f in flags)): verdict = 'ungrounded'
    elif obs and elsewhere: verdict = 'misattributed?'
    elif mass and covered * 10 >= 6 * mass: verdict = 'weak' if terms else 'grounded'   # an unseen term caps the verdict at weak
    elif mass and covered * 10 >= 4 * mass: verdict = 'weak'
    else: verdict = 'unanchored'
    return dict(verdict=verdict, coverage=round(cov, 3), anchors=[list(k) for k in chosen], alternates=[list(k) for k in alts],
                flags=flags, poison=sorted(absent))

# ----------------------------------------------------------------------------- assay + taint
def assay(board: dict, docs: dict[str, list[str]]) -> dict:
    ix = Index(docs); ents = board['entries']
    res = [check_entry(ix, e) for e in ents]
    # taint: derived entries (analysis/calculation/strategy/gap) that restate a fabricated literal about the same subject
    poison = [(i, set(r['poison']), words(ents[i]['content'])) for i, r in enumerate(res) if r['verdict'] == 'ungrounded' and r['poison']]
    by_tok = collections.defaultdict(list)
    for i, ps, ws in poison:
        for p in ps: by_tok[p].append((i, ws))
    id_to_idx = collections.defaultdict(list)
    for i, e in enumerate(ents): id_to_idx[e['id']].append(i)
    ungrounded_idx = {i for i, r in enumerate(res) if r['verdict'] == 'ungrounded'}
    for i, e in enumerate(ents):
        r = res[i]; r['tainted_by'] = []
        if e.get('type') == 'observation': continue
        ws = words(e['content'])
        for t in sorted(hard_numbers(e['content'])):
            for j, pws in by_tok.get(t, ()):
                if len(ws & pws) >= 2 and j not in r['tainted_by']: r['tainted_by'].append(j)
        for sid in (e.get('supports') or e.get('supports_entries') or []):
            cands = id_to_idx.get(sid, [])
            if cands and all(c in ungrounded_idx for c in cands):
                for c in cands:
                    if c not in r['tainted_by']: r['tainted_by'].append(c)
        r['tainted_by'].sort()
        if r['tainted_by']: r['verdict'] = 'tainted'
    # a conclusion that rests on a tainted conclusion is tainted too; it names one cause, the first. Round by round.
    cause = lambda c: c if c in ungrounded_idx else res[c]['tainted_by'][0]
    bad = lambda c: c in ungrounded_idx or res[c]['verdict'] == 'tainted'
    while True:
        found = {}
        for i, e in enumerate(ents):
            if e.get('type') == 'observation' or bad(i): continue
            links = [id_to_idx.get(sid, []) for sid in (e.get('supports') or e.get('supports_entries') or [])]
            firsts = [min(map(cause, cands)) for cands in links if cands and all(map(bad, cands))]
            if firsts: found[i] = min(firsts)
        if not found: break
        for i, first in found.items(): res[i]['tainted_by'] = [first]; res[i]['verdict'] = 'tainted'
    ids = collections.Counter(e['id'] for e in ents)
    obs = [i for i, e in enumerate(ents) if e.get('type') == 'observation']
    vc = collections.Counter(res[i]['verdict'] for i in obs)
    edges = [s for e in ents for s in (e.get('supports') or e.get('supports_entries') or [])]
    quotes = [i for i in obs if (ents[i].get('source') or {}).get('evidence')]
    summary = dict(
        entries=len(ents), observations=len(obs), source_segments=ix.N,
        observation_verdicts=dict(vc),
        observations_grounded_pct=round(100 * vc.get('grounded', 0) / max(1, len(obs)), 1),
        observations_ungrounded=vc.get('ungrounded', 0),
        tainted_derived_entries=sum(1 for r in res if r['verdict'] == 'tainted'),
        observations_with_evidence_quote=len(quotes),
        entries_sharing_an_id=sum(v for v in ids.values() if v > 1), unique_ids=len(ids),
        supports_edges=len(edges), supports_edges_ambiguous_target=sum(1 for s in edges if ids.get(s, 0) > 1),
        confidence_ge_0_9=sum(1 for e in ents if isinstance(e.get('confidence'), (int, float)) and e['confidence'] >= 0.9),
    )
    return dict(summary=summary, entries=res)

if __name__ == '__main__':
    import sys
    docs = json.load(open(sys.argv[1])); board = json.load(open(sys.argv[2]))
    out = assay(board, docs); print(json.dumps(out['summary'], indent=1))
    if len(sys.argv) > 3: json.dump(out, open(sys.argv[3], 'w'))
