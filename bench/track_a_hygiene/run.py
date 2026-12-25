#!/usr/bin/env python3
"""Track A: hygiene of the five published example boards. Usage: python3 -B bench/track_a_hygiene/run.py"""
import collections, json, os, re, statistics, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (EXAMPLES, RESULTS, ROOT, kasauti, load, read, write, jsonl, table, section_is_toc_line, rate)
from quote_audit import status, norm, wt

def nearest_rank(vals, q):
    s = sorted(vals)
    return s[max(0, -(-q * len(s) // 100) - 1)]

def quotes(entries, docs):
    text = {d: norm(' \n '.join(s)) for d, s in docs.items()}
    windows = {d: [wt(' '.join(s[i:i + 3])) for i in range(len(s))] for d, s in docs.items()}
    return collections.Counter(status(e['source']['evidence'], e['source'].get('document'), text, windows)
                               for e in entries if e['type'] == 'observation' and (e.get('source') or {}).get('evidence'))

def schedule_items(docs, doc, heading_start):
    """The numbered lines under the body heading of one schedule (not the contents-table row)."""
    segs = docs[doc]
    i = next(i for i, s in enumerate(segs) if s.startswith(heading_start + ' —'))
    out = []
    for j in range(i + 1, len(segs)):
        if not re.match(r'\d+\.\s', segs[j]): break
        out.append((j, segs[j]))
    return out

def main():
    expected_quotes = read('bench', 'results', 'reference-expected', 'quote_audit.json')['per_example']
    rows, boards, times = [], {}, {}
    for label, _, task, score in EXAMPLES:
        entries, docs = load(label)
        t0 = time.perf_counter(); res = kasauti.assay({'entries': entries}, docs); times[label] = round(time.perf_counter() - t0, 2)
        # controls: this run must equal the golden result and the reference quote audit
        assert res == read('golden', f'assay_{label}.json'), f'{label}: assay differs from golden; do not publish'
        q = quotes(entries, docs)
        assert dict(q) == expected_quotes[label]['quote_status'], f'{label}: quote audit differs from reference-expected'
        s, v = res['summary'], res['summary']['observation_verdicts']
        passed, total = map(int, score.split('/'))
        nq = s['observations_with_evidence_quote']
        rows.append(dict(
            task=task, lab_criteria_passed=passed, lab_criteria_total=total, entries=s['entries'], observations=s['observations'],
            grounded=v.get('grounded', 0), weak=v.get('weak', 0), ungrounded=v.get('ungrounded', 0), unanchored=v.get('unanchored', 0),
            misattributed=v.get('misattributed?', 0), tainted=s['tainted_derived_entries'],
            quote_pct=round(100 * nq / s['observations'], 1), quotes=nq, quote_status=dict(q),
            quote_exact_pct=round(100 * q['exact'] / nq, 1) if nq else None,
            id_collision_pct=round(100 * s['entries_sharing_an_id'] / s['entries'], 1),
            supports_edges=s['supports_edges'],
            ambiguous_link_pct=round(100 * s['supports_edges_ambiguous_target'] / s['supports_edges'], 1) if s['supports_edges'] else None))
        boards[label] = (entries, docs, res)
    jsonl(os.path.join(RESULTS, 'track_a.jsonl'), rows)
    write(os.path.join(RESULTS, 'track_a_times.json'), json.dumps(times, indent=1, sort_keys=True) + '\n')
    write(os.path.join(RESULTS, 'track_a_summary.md'), summary(rows, boards))
    print(f'{len(rows)} boards, {sum(r["observations"] for r in rows)} observations, {sum(r["ungrounded"] for r in rows)} unsupported')

def summary(rows, boards):
    out = ['# Track A: hygiene of the published example boards\n',
           f'Written by `bench/track_a_hygiene/run.py`. {len(rows)} boards, the ones in the upstream `examples/` folder. '
           'The v2.0 release archives hold no blackboards (the coordinator checked each archive\'s file list; this script did not), '
           'so nothing beyond these boards is reported. No correlation with LAB scores is claimed from this few points.\n',
           '"Unsupported" means the reference verdict `ungrounded` on an observation. It is a tool verdict, not a human label; '
           'see `track_a_precision.csv` and `track_a_precision.md`.\n',
           '## Boards\n',
           table(['board', 'LAB criteria', 'entries', 'observations', 'grounded', 'weak', 'unsupported', 'unanchored', 'misattributed?', 'tainted'],
                 [[l, f"{r['lab_criteria_passed']}/{r['lab_criteria_total']}", r['entries'], r['observations'], r['grounded'], r['weak'],
                   r['ungrounded'], r['unanchored'], r['misattributed'], r['tainted']] for l, r in zip(boards, rows)]),
           '## Distributions across boards\n',
           'The 90th percentile is nearest-rank, which with this few boards is the maximum.\n',
           table(['count per board', 'median', '90th percentile', 'maximum', 'boards with zero'],
                 [[name, statistics.median(x), nearest_rank(x, 90), max(x), f'{x.count(0)}/{len(x)}'] for name, x in
                  [('unsupported observations', [r['ungrounded'] for r in rows]), ('tainted derived entries', [r['tainted'] for r in rows])]]),
           '## Evidence quotes\n',
           table(['board', 'observations with a quote', 'share of observations', 'exact', 'fuzzy', 'partial', 'not found', 'exact in another document', 'exact share of quotes'],
                 [[l, r['quotes'], f"{r['quote_pct']}%", *[r['quote_status'].get(k, 0) for k in ('exact', 'fuzzy', 'partial', 'not_found', 'exact_in_other_document')],
                   f"{r['quote_exact_pct']}%"] for l, r in zip(boards, rows)]),
           '## ID collisions and ambiguous links\n',
           table(['board', 'entries sharing an id', 'support edges', 'edges with an ambiguous target'],
                 [[l, f"{r['id_collision_pct']}%", r['supports_edges'], f"{r['ambiguous_link_pct']}%"] for l, r in zip(boards, rows)]),
           '## Unsupported observations by worker and iteration\n',
           'Only workers with at least one are listed.\n']
    wrows, by_iter = [], collections.defaultdict(lambda: [0, 0])
    for l, (entries, _, res) in boards.items():
        c = collections.defaultdict(lambda: [0, 0])
        for e, r in zip(entries, res['entries']):
            if e['type'] != 'observation': continue
            cb = e.get('created_by') or {}
            for k in (c[(cb.get('worker_id'), cb.get('iteration'))], by_iter[cb.get('iteration')]):
                k[0] += r['verdict'] == 'ungrounded'; k[1] += 1
        total = sum(k[0] for k in c.values())
        wrows += [[l, w, it, f'{u}/{n}', f'{100 * u / n:.1f}%', f'{u}/{total}'] for (w, it), (u, n) in sorted(c.items(), key=str) if u]
    out += [table(['board', 'worker', 'iteration', 'unsupported / observations', 'share of that worker', "share of the board's unsupported"], wrows),
            'All boards, by iteration:\n',
            table(['iteration', 'unsupported / observations'], [[i, f'{u}/{n}'] for i, (u, n) in sorted(by_iter.items(), key=lambda kv: str(kv[0]).zfill(4))])]
    return '\n'.join(out + families(boards) + flagship(boards) + toc(boards))

def families(boards):
    fam = collections.defaultdict(list)
    for l, (entries, _, res) in boards.items():
        for i, (e, r) in enumerate(zip(entries, res['entries'])):
            if e['type'] == 'observation' and r['verdict'] == 'ungrounded':
                src = e.get('source') or {}
                fam[(l, src.get('document'), ' '.join((src.get('section') or '').split()))].append((i, e, r))
    top = sorted(fam.items(), key=lambda kv: (-len(kv[1]), kv[0][0], str(kv[0][1]), kv[0][2]))[:10]
    rows = []
    for (l, doc, sec), m in top:
        flags = collections.Counter(f.split(':')[0] for _, _, r in m for f in r['flags'])
        rows.append([l, doc, sec or '(none)', len(m), ', '.join(f'{k} {n}' for k, n in sorted(flags.items())), m[0][1]['content'][:160]])
    return ['## Largest families of unsupported observations\n',
            f'A family is the unsupported observations that share board, cited document and cited section. There are {len(fam)} in all; '
            f'the {len(top)} largest are listed.\n',
            table(['board', 'cited document', 'cited section', 'size', 'flags', 'first member'], rows)]

def flagship(boards):
    entries, docs, res = boards['credit-agreement']
    doc = 'draft-credit-agreement.docx'
    out = ['## Flagship board: the "Item N" and "Exception N" observations\n',
           'The draft\'s Schedules 6.01 and 6.02 are not title only: each lists real items in the body. '
           'The "Item N" observations are therefore items that are not in the schedule, not contents written for an empty one.\n']
    items = [(e, r) for e, r in zip(entries, res['entries']) if e['type'] == 'observation' and re.match(r'Item \d+:', e['content'])]
    rows, pairs = [], []
    for sch in ('Schedule 6.01', 'Schedule 6.02'):
        real = schedule_items(docs, doc, sch)
        mine = [(e, r) for e, r in items if e['source'].get('section', '').startswith(sch)]
        v = collections.Counter(r['verdict'] for _, r in mine)
        best = 0.0
        for e, _ in mine:
            body = re.sub(r'^Item \d+:\s*', '', e['content'])
            for _, s in real:
                s = re.sub(r'^\d+\.\s+', '', s)
                a, b = kasauti.words(body), kasauti.words(s)
                best = max(best, len(a & b) / max(1, len(a | b)))
                if kasauti.hard_numbers(body) & kasauti.hard_numbers(s): pairs.append((sch, e['content'], s))
        rows.append([sch, f'{len(real)} (segments {real[0][0]}-{real[-1][0]})', len(mine),
                     ', '.join(f'{k} {n}' for k, n in sorted(v.items())), f'{best:.2f}'])
    other = collections.Counter(e['source'].get('section', '').split()[0:2].__str__() for e, _ in items
                                if not e['source'].get('section', '').startswith(('Schedule 6.01', 'Schedule 6.02')))
    out += [table(['schedule', 'real items in the draft', '"Item N" observations', 'verdicts', 'highest word overlap with a real item (Jaccard)'], rows),
            f'Every "Item N" observation was compared with every real item of its schedule, by word overlap and by shared numbers. '
            f'Pairs that share a number: {len(pairs)}. Each is printed below; read it to judge whether it is the same instrument.\n',
            table(['schedule', 'observation', 'real item'], pairs),
            f'Another {sum(other.values())} "Item N" observations cite other sections and are not counted here.\n']
    ex = [(int(m.group(1)), e, r) for e, r in zip(entries, res['entries'])
          if e['type'] == 'observation' and (m := re.match(r'Exception (\d+):', e['content'])) and 'Sale and Leaseback' in e['content']]
    sect = max((int(n) for _, e, _ in ex for n in re.findall(r'Section 6\.(\d+)', e['content'])))
    heads = [int(m.group(1)) for s in docs[doc] if (m := re.match(r'Section 6\.(\d+) —', s))]
    v = collections.Counter(r['verdict'] for _, _, r in ex)
    out.append(f'The sale-leaseback "Exception N" list has {len(ex)} observations ({", ".join(f"{k} {n}" for k, n in sorted(v.items()))}), '
               f'reaching Exception {max(n for n, _, _ in ex)} and Section 6.{sect}. The body of Article 6 ends at Section 6.{max(heads)}.\n')
    start = next(i for i, s in enumerate(docs[doc]) if s.startswith('Section 6.10 —'))
    end = next(i for i, s in enumerate(docs[doc]) if s.startswith('Section 6.11 —'))
    out.append(f'The body of Section 6.10 (segments {start}-{end - 1}) reads:\n\n' + ''.join(f'> {x}\n' for x in docs[doc][start:end]))
    out.append(f'{len(ex) - v["ungrounded"]} of the "Exception N" observations are not flagged `ungrounded`, because the section number they name '
               'exists. Read by hand, not by a legal reviewer: none of them is one of the lettered exceptions above (exception (b) mentions '
               'Section 6.01(c), for capital leases only). The tool misses these.\n')
    return out

def toc(boards):
    flagged, control = [], []
    for l, (entries, docs, res) in boards.items():
        for e, r in zip(entries, res['entries']):
            if e['type'] != 'observation': continue
            if r['verdict'] == 'ungrounded': flagged.append((l, section_is_toc_line(e, docs)))
            cb = e.get('created_by') or {}
            if l == 'credit-agreement' and r['verdict'] == 'grounded' and cb.get('worker_id') == 'reader_draft-credit-agreeme' and cb.get('iteration') == 0:
                control.append(section_is_toc_line(e, docs))
    fw = [t for l, t in flagged if l == 'credit-agreement']
    return ['## Association: cited section is a contents-table line\n',
            '`section_is_toc_line`: the entry\'s cited section, whitespace collapsed, equals a row of the document\'s table of contents '
            'and not a body heading. This is an association on one board and one worker, not a shown cause.\n',
            table(['group', 'contents-table line'], [
                ['unsupported observations, all boards', rate(sum(t for _, t in flagged), len(flagged))],
                ['unsupported observations, flagship board', rate(sum(fw), len(fw))],
                ['control: grounded observations, flagship worker `reader_draft-credit-agreeme`, iteration 0', rate(sum(control), len(control))]])]

if __name__ == '__main__':
    main()
