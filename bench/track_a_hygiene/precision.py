#!/usr/bin/env python3
"""Machine check of every unsupported observation against the raw source files (not a sample, not a human label).
Usage: python3 -B bench/track_a_hygiene/precision.py <LAB tasks dir>"""
import collections, csv, email, functools, html, io, os, re, sys, zipfile
from email import policy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import EXAMPLES, RESULTS, kasauti, load, write, table, rate, section_is_toc_line

# ----------------------------------------------------------------------------- raw text, not via the tool's extractor
def xml_text(x):
    x = re.sub(r'<(?:w:br|w:tab|w:cr)\b[^>]*/>|</(?:w:p|w:tc|a:p|row|c|si)>', ' ', x)
    return html.unescape(re.sub(r'<[^>]+>', '', x))

def raw_parts(path):
    """[(part name, text)] for one source file: every XML part of a zip-based file, every decoded text part of an eml."""
    if zipfile.is_zipfile(path):
        out = []
        with zipfile.ZipFile(path) as z:
            for n in sorted(z.namelist()):
                if not n.endswith('.xml'): continue
                x = z.read(n).decode('utf-8', 'replace')
                if n.startswith('xl/worksheets/'):
                    x = re.sub(r'<c [^>]*t="s"[^>]*>.*?</c>', ' ', x)      # these hold string-table indexes, not values
                    # stored floats ('4.2500000000000003E-2') written out as '0.0425'
                    x = re.sub(r'<v>(-?[\d.]+(?:E-?\d+)?)</v>', lambda m: '<v> ' + f'{float(m.group(1)):.10f}'.rstrip('0').rstrip('.') + ' </v>', x)
                out.append((n, xml_text(x)))
        return out
    with open(path, 'rb') as f:
        m = email.message_from_binary_file(f, policy=policy.default)
    out = [('headers', ' '.join(str(v) for v in m.values()))]
    for i, part in enumerate(m.walk()):
        if part.get_content_maintype() == 'text':
            t = part.get_content()
            out.append((f'part{i}', html.unescape(re.sub(r'<[^>]+>', ' ', t)) if part.get_content_subtype() == 'html' else t))
    return out

# ----------------------------------------------------------------------------- written variants
ONES = ('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen '
        'eighteen nineteen').split()
TENS = 'x x twenty thirty forty fifty sixty seventy eighty ninety'.split()

def in_words(n):
    if n < 20: return ONES[n]
    if n < 100: return TENS[n // 10] + ('-' + ONES[n % 10] if n % 10 else '')
    for size, name in ((10**9, 'billion'), (10**6, 'million'), (1000, 'thousand'), (100, 'hundred')):
        if n >= size:
            return in_words(n // size) + ' ' + name + (' ' + in_words(n % size) if n % size else '')

def indian(n):
    s = str(n)
    if len(s) <= 3: return s
    head, out = s[:-3], s[-3:]
    while head: head, out = head[:-2], head[-2:] + ',' + out
    return out

short = lambda f: f'{f:.6f}'.rstrip('0').rstrip('.')

def number_variants(literal, unit):
    """Ways the value of one surface literal ('12,500', '350' + 'bps') could be written."""
    bare = literal.replace(',', '').rstrip('.')
    f = float(bare)
    out = {bare, literal.rstrip(',.'), short(f)}
    mag = kasauti._MAG.get(unit)
    for v in {f, f * mag} if mag else {f}:
        out.add(short(v))
        if v == int(v) and v >= 1000:
            n = int(v); out |= {f'{n:,}', indian(n), f'{n:,}'.replace(',', ' '), f'{n:,}'.replace(',', '.')}
        for size, names in ((1000, ('thousand', 'k')), (10**6, ('million', 'mm', 'm')), (10**9, ('billion', 'bn'))):
            if v >= size and (v / size) == round(v / size, 3):
                out |= {f'{short(v / size)}{sp}{w}' for w in names for sp in ('', ' ')}
        if v == int(v) and 20 <= v < 10**12:
            w = in_words(int(v)); out |= {w, w.replace('-', ' '), w.replace('hundred ', 'hundred and ')}
    if unit in ('bps', 'basispoints'):
        out |= {short(f / 100) + s for s in ('%', ' %', ' percent', ' per cent')} | {short(f / 10000)}
    if unit == '%' or unit.startswith('per'):
        out |= {f'{f:.2f}%', f'{f:.1f}%', short(f * 100) + ' bps', short(f * 100) + ' basis points', short(f / 100)}
    return out

def section_variants(num):
    out = {num}
    if '.' in num:
        a, b = num.split('.', 1)
        out |= {f'{a}. {b}', f'{a} .{b}', f'{a} . {b}', f'{a}-{b}', f'{a}·{b}'}
    return out

def strong_values(entry, flags, cited):
    """[(label, variants)] for the values behind the strong flags, built from the entry's own wording."""
    content, out = entry['content'], []
    for flag in flags:
        kind, _, val = flag.partition(':')
        if kind == 'number_absent_from_all_sources':
            for v in val.split(','):
                forms = set()
                for m in kasauti.NUM.finditer(content):
                    if '#' + v in kasauti.numbers(m.group(0)):
                        forms |= number_variants(m.group(1).rstrip(',.'), (m.group(2) or '').lower().replace(' ', ''))
                assert forms, f'no literal for {v} in {content!r}'
                out.append((f'number {v}', forms))
        elif kind == 'nonexistent_ref':
            k, num = val.split(' ', 1)
            out.append((f'{k} {num}', section_variants(num)))
        elif kind == 'unknown_document':
            out.append((f'document {cited}', {cited}))
    return out

lower = functools.lru_cache(maxsize=None)(str.lower)

@functools.lru_cache(maxsize=None)
def pattern(v):
    """Case-insensitive match that does not start or end inside a longer number or word."""
    head = r'(?<!\d)(?<!\d[.,])' if v[0].isdigit() else r'(?<![A-Za-z])'
    tail = r'(?!\d)(?![.,]\d)' if v[-1].isdigit() else (r'(?![A-Za-z])' if v[-1].isalpha() else '')
    if not v[0].isdigit() and ' ' in v:                # 'three hundred fifty' must not match 'three hundred fifty million'
        tail += r'(?![\s-]+(?:hundred|thousand|million|billion))'
    return re.compile(head + re.escape(v).replace(r'\ ', r'\s+') + tail, re.I)

def search(variants, docs_raw, only=None):
    """{'file/part': count} of boundary-checked hits for any variant."""
    # a plain substring test first: the boundary patterns are slow to run over every part
    pats, hits = [(v.split()[0].lower(), pattern(v)) for v in sorted(variants)], {}
    for fn, parts in sorted(docs_raw.items()):
        if only and fn != only: continue
        for name, text in parts:
            n = sum(len(p.findall(text)) for first, p in pats if first in lower(text))
            if n: hits[f'{fn}/{name}'] = n
    return hits

# ----------------------------------------------------------------------------- run
def selfcheck():
    hit = lambda v, t: bool(pattern(v).search(t))
    assert hit('12,500', 'pay $12,500.') and not hit('350', '$350,000,000') and not hit('6.1', 'Section 6.15')
    assert hit('three hundred fifty', 'three hundred fifty basis points') and not hit('three hundred fifty', 'Three Hundred Fifty Million')

def main(tasks):
    selfcheck()
    rows, obs, control, missed, files = [], [], collections.Counter(), [], 0
    for label, _, task, _ in EXAMPLES:
        entries, docs = load(label)
        d = os.path.join(tasks, task, 'documents')
        if not os.path.isdir(d): sys.exit(f'no folder {d}: pass the tasks folder of a harvey-labs checkout')
        raw = {fn: raw_parts(os.path.join(d, fn)) for fn in sorted(os.listdir(d))}
        assert set(raw) == set(docs), f'{label}: source files differ from golden sources'
        files += len(raw)
        res = kasauti.assay({'entries': entries}, docs)
        ix = kasauti.Index(docs)
        seen = set()
        for i, (e, r) in enumerate(zip(entries, res['entries'])):
            if e['type'] != 'observation': continue
            cited = ((e.get('source') or {}).get('document') or '').strip()
            if r['verdict'] == 'grounded':
                # positive control: literals the extractor reports present in the cited file must be found here too
                doc = kasauti.resolve_document(ix, cited)
                for m in kasauti.NUM.finditer(e['content']):
                    lit, unit = m.group(1).rstrip(',.'), (m.group(2) or '').lower().replace(' ', '')
                    got = {t for t in kasauti.numbers(m.group(0)) if t[0] == '#' and len(t) > 2}
                    if not got or not got <= ix.doc_nums[doc] or (doc, lit, unit) in seen: continue
                    seen.add((doc, lit, unit))
                    control['n'] += 1
                    if search(number_variants(lit, unit), raw, doc): control['found'] += 1
                    else: missed.append((label, doc, m.group(0).strip()))
            if r['verdict'] != 'ungrounded': continue
            values = strong_values(e, r['flags'], cited)
            assert values, f'{label} #{i}: unsupported with no strong value'
            found = []
            for name, variants in values:
                hits = search(variants, raw)
                if name.startswith('document '):
                    # the flag is about the file list, so a phrase hit inside a file does not make the file exist
                    stem = lambda n: re.sub(r'[^a-z0-9]+', ' ', os.path.splitext(n)[0].lower()).strip()
                    verdict = 'file_exists' if stem(cited) in {stem(fn) for fn in raw} else 'no_such_file'
                else:
                    verdict = 'found' if hits else 'absent'
                found.append(verdict in ('found', 'file_exists'))
                rows.append(dict(board=label, index=i, id=e['id'], value=name, variants_searched=' ; '.join(sorted(variants)),
                                 hits=' ; '.join(f'{k}:{n}' for k, n in hits.items()), verdict=verdict,
                                 section_is_toc_line=str(section_is_toc_line(e, docs)).lower()))
            obs.append((label, i, found))
    buf = io.StringIO()
    w = csv.DictWriter(buf, list(rows[0]), lineterminator='\n'); w.writeheader()
    # a cell that starts with = + - @ is run as a formula by spreadsheet programs
    w.writerows([{k: "'" + v if isinstance(v, str) and v[:1] in '=+-@' else v for k, v in r.items()} for r in rows])
    write(os.path.join(RESULTS, 'track_a_precision.csv'), buf.getvalue())
    write(os.path.join(RESULTS, 'track_a_precision.md'), report(rows, obs, control, missed, files))
    print(f'{len(obs)} observations, {len(rows)} values, control {control["found"]}/{control["n"]}, '
          f'confirmed {sum(not all(f) for _, _, f in obs)}')

def report(rows, obs, control, missed, files):
    n = len(obs)
    some = sum(not all(f) for _, _, f in obs)
    every = sum(not any(f) for _, _, f in obs)
    by = collections.Counter((r['value'].split()[0], r['verdict']) for r in rows)
    return '\n'.join([
        '# Precision of the unsupported verdicts (machine check)\n',
        f'Written by `bench/track_a_hygiene/precision.py`. All {n} unsupported observations were checked, not a sample, by searching '
        f'{files} raw source files with code that shares no extraction with the tool. This is a machine check, not a human label.\n',
        '## Result\n',
        table(['measure', 'value'], [
            ['observations where at least one flagged value is in no source file', rate(some, n)],
            ['observations where every flagged value is in no source file', rate(every, n)],
            ['positive control: distinct literals from grounded observations found in their cited file', f'{control["found"]}/{control["n"]}']]),
        'The intervals treat the observations as independent. They are not: most come from one reader and sit in a few templated '
        'families (see `track_a_summary.md`), so the real uncertainty is wider.\n',
        'An earlier run of this check counted one flagged value as found because the word form "three hundred fifty" matched inside '
        '"three hundred fifty million". The matcher was fixed and the check re-run.\n',
        '## Values\n',
        table(['value kind', 'verdict', 'count'], [[k, v, c] for (k, v), c in sorted(by.items())]),
        'A `found` value is a hit anywhere in any source file, including unrelated uses of the same digits; read the `hits` column.\n',
        '## Observations with a flagged value that was found\n',
        table(['board', 'index', 'value', 'hits'], [[r['board'], r['index'], r['value'], r['hits']] for r in rows if r['verdict'] in ('found', 'file_exists')]),
        '## Positive control misses\n',
        table(['board', 'file', 'literal'], missed) if missed else 'None.\n',
        'The listed literals are pieces of a dotted identifier or a dotted date in the file. The tool reads each piece as a number; '
        'this search refuses to match inside a longer digit string.\n' if missed else '',
        '## What this method cannot see\n',
        '- Numbering that a word processor generates (list numbers, auto-numbered headings) is not stored as text.\n'
        '- Text inside images, charts drawn as pictures, or embedded binary objects.\n'
        '- Values that a reader would compute or infer (a sum, a date plus a term, "half of").\n'
        '- Written forms outside the variant list, including other languages and dates written as numbers.\n'
        '- A value that is present but attached to a different subject counts as found; a right value used wrongly is not an error here.\n'
        '- For a cited document that is not among the files, the check is only that no file has that name, ignoring extension and punctuation. A name such as '
        '"A / B" may describe two real files, which a reader might accept as a citation.\n'])

if __name__ == '__main__':
    if len(sys.argv) != 2: sys.exit(__doc__)
    main(sys.argv[1])
