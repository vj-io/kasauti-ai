#!/usr/bin/env python3
"""Track B: run the reference on the frozen cases. Usage: python3 -B bench/track_b_seeded/run.py"""
import collections, json, os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'track_a_hygiene'))
from common import LABELS, RESULTS, ROOT, kasauti, load, read, write, jsonl, table, rate

RECALL = ['number_swap', 'amount_scale', 'date_shift', 'section_shift', 'unknown_document', 'invented_item_numbered']
TARGETED = RECALL[:5]                       # the design sets a recall target for these
CONTROLS = ['untouched', 'unit_reformat', 'light_paraphrase']

def correct(expected, got, lower_coverage):
    return {'ungrounded': got == 'ungrounded', 'not_grounded': got != 'grounded', 'not_ungrounded': got != 'ungrounded',
            'unchanged': got == 'grounded', 'not_grounded_or_lower_coverage': got != 'grounded' or lower_coverage}[expected]

def why_missed(r):
    entries, docs = load(r['board'])
    ix = kasauti.Index(docs)
    doc = kasauti.resolve_document(ix, r['document'])
    nums = kasauti.hard_numbers(r['mutated'])
    vals = sorted(float(t[1:]) for t in nums)
    new = sorted(nums - kasauti.hard_numbers(r['original']))
    exempt = [t[1:] for t in new if t not in ix.all_nums
              and kasauti._derivable(float(t[1:]), [v for v in vals if kasauti._fmt(v) != t[1:]])]
    present = [t[1:] for t in new if doc and t in ix.doc_nums[doc]]
    return ', '.join(exempt) or 'none', ', '.join(present) or 'none'

def mechanisms(by):
    """Why the reformatting control fails, and how much of the paraphrase control could have failed."""
    moved = [r for r in by['unit_reformat'] if any(f.startswith('number_') for f in r['flags'])]
    bare = 0
    for r in moved:
        new = kasauti.hard_numbers(r['mutated']) - kasauti.numbers(r['original'])
        named = {'#' + n for f in r['flags'] if f.startswith('number_') for n in f.split(':', 1)[1].split(',')}
        bare += named <= new
    p = by['light_paraphrase']
    same = sum(kasauti.toks(r['original']) == kasauti.toks(r['mutated']) for r in p)
    return ['## Why `unit_reformat` is flagged\n',
            f'`numbers()` in `reference/kasauti.py` returns the converted value and also the bare figure: line 42 adds `#425` for '
            f'"425 bps", line 44 adds `#94` for "$94 million". The bare figure is then checked against the sources like any other number. '
            f'{bare} of the {len(moved)} cases with a number flag name only figures that the rewrite itself introduced. '
            f'So the docstring on line 33, which says the written forms are equal, holds for the converted value and not for the set of '
            f'tokens. This does not change the Track A precision result: that check searched each flagged literal in its converted unit '
            f'forms as well (percent and basis points, full and scaled amounts) and found none.\n',
            '## How much of `light_paraphrase` could fail\n',
            f'In {same} of {len(p)} cases the edit changes only words the tokeniser drops, so the token set is identical and the verdict '
            f'cannot move. The zero above is evidence only from the other {len(p) - same} cases, and most of those add a short lead-in '
            f'rather than reorder clauses.\n']

def coverage_of_kinds(meta):
    reason = dict(number_swap='entry has a number that is not a year or a label', amount_scale='entry has a currency amount or a magnitude word, and ten times it is absent',
                  date_shift='entry has a year outside an identifier', section_shift='entry cites a numbered section, article or schedule',
                  name_swap='entry has an organisation name', unit_reformat='entry has an amount or rate that can be rewritten')
    return ['## Cases per kind\n',
            'Bases are drawn in seeded order until the cap; "without the mutation" counts those drawn that could not take it.\n',
            table(['kind', 'cases', 'bases drawn', 'without the mutation', 'what a base needs'],
                  [[k, c['cases'], c['bases_tried'], c['bases_without_this_mutation'], reason.get(k, 'any base')] for k, c in meta['kinds'].items()])]

def main():
    cases = [json.loads(line) for line in open(os.path.join(ROOT, 'bench', 'track_b_seeded', 'cases.jsonl'), encoding='utf-8')]
    assert cases, 'cases.jsonl is empty: run generate.py'
    boards = {}
    for label in LABELS:
        entries, docs = load(label)
        boards[label] = (entries, kasauti.Index(docs), read('golden', f'assay_{label}.json')['entries'])
    t0, rows = time.perf_counter(), []
    for c in cases:
        entries, ix, gold = boards[c['board']]
        e, g = entries[c['entry_index']], gold[c['entry_index']]
        assert e['content'] == c['original'] and g['verdict'] == 'grounded', f"{c['case_id']}: cases.jsonl does not match golden/"
        base = kasauti.check_entry(ix, e)
        assert (base['verdict'], base['coverage']) == (g['verdict'], g['coverage']), f"{c['case_id']}: runner differs from golden"
        r = kasauti.check_entry(ix, dict(e, content=c['mutated'], source=dict(e['source'], document=c['document'])))
        lower = r['coverage'] < base['coverage']
        rows.append(dict(c, got=r['verdict'], flags=r['flags'], coverage=r['coverage'], base_coverage=base['coverage'],
                         correct=correct(c['expected'], r['verdict'], lower)))
    seconds = round(time.perf_counter() - t0, 2)
    jsonl(os.path.join(RESULTS, 'track_b.jsonl'), rows)
    write(os.path.join(RESULTS, 'track_b_times.json'), json.dumps({'cases_seconds': seconds}) + '\n')
    write(os.path.join(RESULTS, 'track_b_summary.md'), summary(rows))
    print(f'{len(rows)} cases in {seconds}s')

def summary(rows):
    meta = read('bench', 'track_b_seeded', 'cases_meta.json')
    by = collections.defaultdict(list)
    for r in rows: by[r['kind']].append(r)
    count = lambda k, f: rate(sum(map(f, by[k])), len(by[k]))
    verdicts = lambda rs: ', '.join(f'{v} {n}' for v, n in sorted(collections.Counter(r['got'] for r in rs).items()))
    out = ['# Track B: seeded fabrications\n',
           'Written by `bench/track_b_seeded/run.py` from the frozen `cases.jsonl`, which was committed before the runner was written.\n',
           f"Base set: {meta['distinct_base_observations']} distinct observation texts, from {meta['grounded_high_coverage_observations']} "
           f"`grounded` observations with coverage of at least 0.8. Seed {meta['seed']}, at most {meta['per_kind']} cases per kind; "
           'a kind with fewer is one where the base set does not allow more.\n',
           '## Circularity warning\n',
           'The mutations change exactly the features the detector reads, so high recall on `number_swap` and the other '
           'absent-value kinds is nearly guaranteed. The generator also uses the detector\'s own tokeniser to make sure a new '
           'value is absent. The informative numbers are the controls, `wrong_document` and number-free `invented_item`.\n',
           '## Recall on fabrications (verdict `ungrounded`)\n',
           table(['kind', 'recall', 'verdicts', 'design target at least 95%'],
                 [[k, count(k, lambda r: r['correct']), verdicts(by[k]),
                   ('met' if sum(r['correct'] for r in by[k]) >= 0.95 * len(by[k]) else 'not met') if k in TARGETED else 'none set']
                  for k in RECALL]),
           '## False positives on controls\n',
           'Every base observation is `grounded` with no edit, so any other verdict on a control is a false positive.\n',
           table(['control', 'flagged `ungrounded`', 'any verdict other than `grounded`', 'verdicts', 'design target at most 1% `ungrounded`'],
                 [[k, count(k, lambda r: r['got'] == 'ungrounded'), count(k, lambda r: r['got'] != 'grounded'), verdicts(by[k]),
                   'met' if sum(r['got'] == 'ungrounded' for r in by[k]) <= 0.01 * len(by[k]) else 'not met'] for k in CONTROLS]),
           '`untouched` re-runs a deterministic function on an input already known to be `grounded`, so its zero is a check of the runner, '
           'not evidence about the detector.\n',
           '## What strong flags miss: number-free invented sentences\n',
           f"Falls out of `grounded`: {count('invented_item_numberfree', lambda r: r['got'] != 'grounded')}. "
           f"Flagged `ungrounded`: {count('invented_item_numberfree', lambda r: r['got'] == 'ungrounded')}. "
           f"Verdicts: {verdicts(by['invented_item_numberfree'])}. The sentence is appended to a supported observation and uses two "
           'invented capitalised names; a sentence with no new names was not tested.\n',
           '## Attribution and names\n']
    def group(kind, key, names):
        g = []
        for value, name in names:
            rs = [r for r in by[kind] if r['labels'][key] is value]
            if rs: g.append([name, rate(sum(r['correct'] for r in rs), len(rs)), verdicts(rs)])
        return g
    w = by['wrong_document']
    out += [f"`wrong_document` (cite another real document of the task). Verdict changed away from `grounded`: "
            f"{count('wrong_document', lambda r: r['got'] != 'grounded')}. Changed or lower coverage: {count('wrong_document', lambda r: r['correct'])}. "
            f"Coverage alone is not a verdict a user sees.\n",
            table(['the other document', 'changed or lower coverage', 'verdicts'], group('wrong_document', 'other_document_has_all_numbers', [
                (True, 'also contains every number of the entry'), (False, 'lacks at least one number'), (None, 'entry has no number to check')])),
            f"Verdict changed, by group: " + '; '.join(
                f"{name} {sum(r['got'] != 'grounded' for r in w if r['labels']['other_document_has_all_numbers'] is v)}"
                f"/{sum(r['labels']['other_document_has_all_numbers'] is v for r in w)}"
                for v, name in [(True, 'all numbers present'), (False, 'a number missing'), (None, 'no numbers')]) + '.\n',
            f"`name_swap` (an organisation name replaced by an invented one). Falls out of `grounded`: {count('name_swap', lambda r: r['correct'])}.\n",
            table(['where the name stands', 'falls out of `grounded`', 'verdicts'], group('name_swap', 'only_sentence_initial', [
                (False, 'at least once inside a sentence'), (True, 'only at the start of a sentence')])),
            '## `unit_reformat` by direction\n',
            table(['direction', 'flagged `ungrounded`', 'verdicts'], [
                [d, rate(sum(r['got'] == 'ungrounded' for r in rs), len(rs)), verdicts(rs)] for d, rs in
                ((d, [r for r in by['unit_reformat'] if r['labels']['direction'] == d])
                 for d in sorted({r['labels']['direction'] for r in by['unit_reformat']}))])]
    out += mechanisms(by)
    out += coverage_of_kinds(meta)
    derived = [r for r in rows if r['labels'].get('derivable')]
    out += ['## Cases where the new value is derivable from the entry\n',
            f'The generator labels this only for `number_swap`, `amount_scale` and `date_shift`: {len(derived)} labelled (' +
            (', '.join(f"{r['case_id']}, got `{r['got']}`" for r in derived) or 'none') + '). They are included in the recall above. '
            '`invented_item_numbered` checked absence but not derivability; see the misses below.\n',
            '## Every recall miss\n',
            table(['case', 'verdict', 'new numbers in no source but derivable (exempt)', 'new numbers present in the cited document'],
                  [[r['case_id'], r['got'], *why_missed(r)] for k in RECALL for r in by[k] if not r['correct']]),
            'A number is exempt when some sum, difference, product or ratio of two other numbers in the entry is within tolerance of it '
            '(`_derivable` in `reference/kasauti.py`). With several numbers in an entry, an invented amount or year can pass this way.\n',
            '## Limits\n',
            'The intervals treat cases as independent; the same base texts recur across kinds and many share a template. '
            'These are synthetic edits, not samples of how agents actually invent. The detector was not tuned on these cases.\n']
    return '\n'.join(out)

if __name__ == '__main__':
    main()
