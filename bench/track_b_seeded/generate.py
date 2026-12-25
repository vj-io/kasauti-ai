#!/usr/bin/env python3
"""Track B: write the seeded cases. Usage: python3 -B bench/track_b_seeded/generate.py

Reads golden verdicts only to pick the base set, and the sources' tokens only to make sure a new value is absent.
It never assays a mutated entry; run.py does that, and was written after cases.jsonl was committed."""
import collections, json, os, random, re, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'track_a_hygiene'))
from common import LABELS, ROOT, kasauti, load, read, write, jsonl

SEED = 20261225
PER_KIND = 300
HERE = os.path.join(ROOT, 'bench', 'track_b_seeded')

MONTHS = set('January February March April May June July August September October November December '
             'Monday Tuesday Wednesday Thursday Friday Saturday Sunday'.split())
NAMES = 'Quellmont Varnholt Brisquet Ostravane Kelmorra Dunvarro Halvecki Pellagrin Sorvantis Ilmarow Trevessa Norquill'.split()
UNKNOWN_DOCS = ['side-letter-quellmont.docx', 'varnholt-board-minutes.docx', 'brisquet-rider.pdf', 'ostravane-ledger.xlsx',
                'kelmorra-memo.eml', 'dunvarro-schedule-supplement.docx']
NUMBERFREE = [
    'The obligations also include an equipment lease with {a} {b} Leasing secured by warehouse inventory.',
    'A further guarantee was given by {a} {b} Holdings in favour of the senior lender.',
    'The file also records a pledge of receivables to {a} {b} Bank as collateral agent.',
    'A consulting arrangement with {a} {b} Partners remains in force and was not disclosed.',
]
ORG = re.compile(r'\b([A-Z][a-z]{2,}) (?:(?:[A-Z][A-Za-z]*|&),? )*?(?:Inc|LLC|Ltd|Corp|AG|LP|Co|Company|Bank|Capital|Partners|'
                 r'Group|Holdings|Logistics|Trading|Industries)\b')
SWAPS = [(r'\bshall\b', 'will'), (r'\bwhich\b', 'that'), (r'\bupon\b', 'on'), (r'\bwithin\b', 'inside'),
         (r'\bprior to\b', 'before'), (r'\bin order to\b', 'to'), (r'\balso\b', 'additionally'), (r'\bthe\b', 'this'),
         (r'\bmust\b', 'has to'), (r'\band\b', 'as well as')]
EXPECTED = dict(number_swap='ungrounded', amount_scale='ungrounded', date_shift='ungrounded', section_shift='ungrounded',
                unknown_document='ungrounded', invented_item_numbered='ungrounded', invented_item_numberfree='not_grounded',
                wrong_document='not_grounded_or_lower_coverage', name_swap='not_grounded', unit_reformat='unchanged',
                light_paraphrase='not_ungrounded', untouched='unchanged')

# ----------------------------------------------------------------------------- literals
def is_year(m):
    s = m.group(1).rstrip(',.')
    return bool(re.fullmatch(r'(19|20)\d\d', s)) and not m.group(2) and not m.group(0).lstrip().startswith('$')

def in_identifier(text, m):
    a, b = m.start(1), m.start(1) + 4
    return text[max(0, a - 1):a] in ('-', '/') or bool(re.match(r'-\w', text[b:b + 2]))

def literals(text):
    """Numeric literals that are not part of a section reference or a leading 'Item 3:' label."""
    skip = [m.span(2) for m in kasauti.SECREF.finditer(text)]
    label = re.match(r'\s*[A-Za-z]+ \(?\d+\)?\s*:', text)
    if label: skip.append(label.span())
    return [m for m in kasauti.NUM.finditer(text) if not any(a < m.end(1) and m.start(1) < b for a, b in skip)]

def splice(text, m, new):
    a, b = m.start(1), m.start(1) + len(m.group(1).rstrip(',.'))
    return text[:a] + new + text[b:]

def absent(ix, literal_with_unit):
    """True if the literal has a checkable value and no written form of it that the tokeniser equates is in any source."""
    toks = {t for t in kasauti.numbers(literal_with_unit) if t[0] == '#' and len(t) > 2}
    return bool(toks) and not toks & ix.all_nums

def derivable(mutated, literal_with_unit):
    new = kasauti.numbers(literal_with_unit)
    others = sorted(float(t[1:]) for t in kasauti.hard_numbers(mutated) - new)
    return any(kasauti._derivable(float(t[1:]), others) for t in sorted(new) if t[0] == '#' and len(t) > 2)

def redigit(literal, rng, keep_zeros):
    """Another literal with the same punctuation and digit count; trailing zeros are kept when asked."""
    digits = re.sub(r'\D', '', literal)
    body = digits.rstrip('0') if keep_zeros and digits.rstrip('0') else digits
    new = str(rng.randint(1, 9)) + ''.join(str(rng.randint(0, 9)) for _ in body[1:])
    new += digits[len(body):]
    it = iter(new)
    return ''.join(next(it) if c.isdigit() else c for c in literal)

def numeric_mutation(ix, text, m, candidates):
    """First candidate that is absent from the sources, preferring one not derivable from the entry's other numbers."""
    fallback = None
    for new in candidates:
        unit_text = m.group(0)[m.end(1) - m.start(0):]
        lit = new + unit_text
        if not absent(ix, lit): continue
        out = splice(text, m, new)
        if not derivable(out, lit): return out, {'derivable': False}
        fallback = fallback or (out, {'derivable': True})
    return fallback

# ----------------------------------------------------------------------------- mutations: (base, rng) -> (content, document, labels) or None
def number_swap(b, rng):
    ms = [m for m in literals(b['content']) if not is_year(m)]
    for m in rng.sample(ms, len(ms)):
        lit = m.group(1).rstrip(',.')
        out = numeric_mutation(b['ix'], b['content'], m, (redigit(lit, rng, i < 100) for i in range(300)))
        if out: return out[0], b['doc'], out[1]

def amount_scale(b, rng):
    ms = [m for m in literals(b['content']) if m.group(0).lstrip().startswith('$') or (m.group(2) or '').lower() in kasauti._MAG]
    for m in rng.sample(ms, len(ms)):
        lit = m.group(1).rstrip(',.')
        v = float(lit.replace(',', '')) * 10
        new = f'{v:,.2f}' if ',' in lit else f'{v:.2f}'
        if v == int(v): new = new[:-3]
        out = numeric_mutation(b['ix'], b['content'], m, [new])
        if out: return out[0], b['doc'], out[1]

def date_shift(b, rng):
    ms = [m for m in literals(b['content']) if is_year(m) and not in_identifier(b['content'], m)]
    for m in rng.sample(ms, len(ms)):
        y = int(m.group(1).rstrip(',.'))
        near = [x for x in range(max(1900, y - 40), min(2099, y + 40) + 1) if x != y]
        out = numeric_mutation(b['ix'], b['content'], m, [str(x) for x in rng.sample(near, len(near))])
        if out: return out[0], b['doc'], out[1]

def section_shift(b, rng):
    ix, text = b['ix'], b['content']
    ms = list(kasauti.SECREF.finditer(text))
    for m in rng.sample(ms, len(ms)):
        num = m.group(2)
        head, dot, tail = num.rpartition('.')
        digits = re.match(r'\d+', tail).group(0)
        for _ in range(200):
            width = max(len(digits), 2)
            new = head + dot + str(rng.randint(10 ** (width - 1), 10 ** width - 1)) + tail[len(digits):]
            plain = re.match(r'[\d]+(\.\d+)?', new).group(0)
            if '#' + kasauti._fmt(float(plain)) in ix.all_nums: continue
            if any(re.search(r'(?<![\d.])' + re.escape(new.lower()) + r'(?!\d)', t) for t in ix.doc_text.values()): continue
            return text[:m.start(2)] + new + text[m.end(2):], b['doc'], {'reference': f'{m.group(1)} {new}'}

def wrong_document(b, rng):
    others = sorted(d for d in b['ix'].docs if d != b['doc'])
    other = rng.choice(others)
    nums = kasauti.hard_numbers(b['content'])
    return b['content'], other, {'other_document_has_all_numbers': None if not nums else nums <= b['ix'].doc_nums[other]}

def unknown_document(b, rng):
    name = rng.choice(UNKNOWN_DOCS)
    assert kasauti.resolve_document(b['ix'], name) is None, name
    return b['content'], name, {}

def org_names(docs):
    """First word of each capitalised run that ends in an organisation suffix, anywhere in the sources."""
    return {m.group(1) for segs in docs.values() for s in segs for m in ORG.finditer(s)}

def proper_nouns(b):
    """Organisation names in the entry: a word the sources use to open a company name and never write in lower case."""
    return sorted({w for w in re.findall(r'\b[A-Z][a-z]{2,}\b', b['content'])
                   if w in b['orgs'] and w.lower() not in b['lower'] and w.lower() not in kasauti.STOP and w not in MONTHS})

def unseen_names(ix, rng, n):
    free = [x for x in NAMES if x.lower() not in ix.vocab]
    return rng.sample(free, n)

def name_swap(b, rng):
    cands = proper_nouns(b)
    if not cands: return None
    old, new = rng.choice(cands), unseen_names(b['ix'], rng, 1)[0]
    text = b['content']
    # position 0 or right after sentence punctuation: the unseen-term rule skips these, so they are labelled
    mid = any(m.start() > 0 and not (m.start() >= 2 and text[m.start() - 1] in ' \n\t' and text[m.start() - 2] in '.!?:')
              for m in re.finditer(rf'\b{old}\b', text))
    return re.sub(rf'\b{old}\b', new, text), b['doc'], {'replaced': old, 'with': new, 'only_sentence_initial': not mid}

def append(content, sentence):
    return content.rstrip() + ('' if content.rstrip().endswith(('.', '!', '?')) else '.') + ' ' + sentence

def invented_item_numbered(b, rng):
    a, c = unseen_names(b['ix'], rng, 2)
    for _ in range(500):
        amount, rate = f'${rng.randint(101, 9899) * 1000:,}', f'{rng.randint(101, 999) / 100:.2f}%'
        year = str(rng.randint(2031, 2060))
        if absent(b['ix'], amount) and absent(b['ix'], year):
            s = f'Item {rng.randint(2, 30)}: {amount} term loan with {a} {c} Bank, {rate} interest, maturing June 1, {year}.'
            return append(b['content'], s), b['doc'], {'appended': s}

def invented_item_numberfree(b, rng):
    a, c = unseen_names(b['ix'], rng, 2)
    s = rng.choice(NUMBERFREE).format(a=a, b=c)
    assert not kasauti.hard_numbers(s)
    return append(b['content'], s), b['doc'], {'appended': s}

def unit_reformat(b, rng):
    text, options = b['content'], []
    for m in literals(text):
        lit, unit = m.group(1).rstrip(',.'), (m.group(2) or '')
        u = unit.lower().replace(' ', '')
        v = float(lit.replace(',', ''))
        money = m.group(0).lstrip().startswith('$')
        end = m.end() if unit else m.start(1) + len(lit)
        new = kind = None
        if money and not u and v >= 1_000_000 and round(v / 1e6, 3) * 1e6 == v:
            new, kind = f'{round(v / 1e6, 3):g} million', 'full_to_million'
        elif money and u == 'million':
            new, kind = f'{v * 1e6:,.0f}', 'million_to_full'
        elif u == '%':
            new, kind = f'{v * 100:g} bps', 'percent_to_bps'
        elif u in ('bps', 'basispoints'):
            new, kind = f'{v / 100:g}%', 'bps_to_percent'
        if new: options.append((text[:m.start(1)] + new + text[end:], kind))
    if options:
        out, kind = rng.choice(options)
        return out, b['doc'], {'direction': kind}

def light_paraphrase(b, rng):
    text = b['content'].strip()
    ops = []
    parts = text.rstrip('.').split('; ')
    if len(parts) > 1:
        text = '; '.join(parts[1:] + parts[:1]) + '.'
        ops.append('clause_order')
    for pat, rep in SWAPS:
        text, n = re.subn(pat, rep, text)
        if n: ops.append('function_word')
    if not ops:
        text, ops = 'Per the record: ' + text, ['lead_in']
    assert kasauti.numbers(text) == kasauti.numbers(b['content']), (b['content'], text)
    assert sorted(kasauti.SECREF.findall(text)) == sorted(kasauti.SECREF.findall(b['content']))
    return text, b['doc'], {'operations': sorted(set(ops))}

def untouched(b, rng):
    return b['content'], b['doc'], {}

KINDS = [number_swap, amount_scale, date_shift, section_shift, wrong_document, unknown_document, name_swap,
         invented_item_numbered, invented_item_numberfree, unit_reformat, light_paraphrase, untouched]

# -----------------------------------------------------------------------------
def base_set():
    """Grounded observations with coverage >= 0.8, distinct content only, in board order."""
    out, seen, pool = [], set(), 0
    for label in LABELS:
        entries, docs = load(label)
        ix = kasauti.Index(docs)
        lower = {w for segs in docs.values() for s in segs for w in re.findall(r'\b[a-z]+\b', kasauti.fold(s))}
        orgs = org_names(docs)
        for i, (e, r) in enumerate(zip(entries, read('golden', f'assay_{label}.json')['entries'])):
            if e['type'] != 'observation' or r['verdict'] != 'grounded' or r['coverage'] < 0.8: continue
            pool += 1
            if e['content'] in seen: continue
            seen.add(e['content'])
            doc = kasauti.resolve_document(ix, e['source']['document'].strip())
            out.append(dict(board=label, index=i, content=e['content'], doc=doc, cited=e['source']['document'], ix=ix, lower=lower, orgs=orgs))
    return out, pool

def main():
    bases, pool = base_set()
    cases, counts = [], {}
    for make in KINDS:
        kind = make.__name__
        rng = random.Random(f'{SEED}:{kind}')
        made = tried = 0
        for b in rng.sample(bases, len(bases)):
            if made == PER_KIND: break
            tried += 1
            got = make(b, rng)
            if not got: continue
            content, doc, labels = got
            document = b['cited'] if doc == b['doc'] else doc
            if kind in ('wrong_document', 'unknown_document'): assert document != b['cited']
            elif kind != 'untouched': assert content != b['content'], (kind, content)
            made += 1
            cases.append(dict(case_id=f'{kind}-{made:04d}', kind=kind, board=b['board'], entry_index=b['index'], original=b['content'],
                              mutated=content, document=document, expected=EXPECTED[kind], labels=labels))
        counts[kind] = dict(cases=made, bases_tried=tried, bases_without_this_mutation=tried - made)
    jsonl(os.path.join(HERE, 'cases.jsonl'), cases)
    meta = dict(seed=SEED, per_kind=PER_KIND, grounded_high_coverage_observations=pool, distinct_base_observations=len(bases),
                base_by_board=dict(collections.Counter(b['board'] for b in bases)), kinds=counts)
    write(os.path.join(HERE, 'cases_meta.json'), json.dumps(meta, indent=1, sort_keys=True) + '\n')
    print(f'{len(cases)} cases from {len(bases)} distinct base observations')
    for k, c in counts.items(): print(f'  {k}: {c["cases"]} (tried {c["bases_tried"]})')

if __name__ == '__main__':
    main()
