#!/usr/bin/env python3
"""Reproduce the Kasauti audit of the five example blackboards published in dl1683/irys-stateful-swarms.
Usage: python3 run_examples.py <irys-stateful-swarms checkout> <harvey-labs checkout> <out dir>"""
import sys, os, json, collections, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from extract import extract, segments
from kasauti import assay

EXAMPLES = [  # (label, irys example dir, harvey-labs task dir, LAB score)
    ('credit-agreement', 'compare-credit-agreement-to-commitment-letter', 'banking-finance/compare-credit-agreement-to-commitment-letter', '40/40'),
    ('safe-agreement', 'draft-safe-agreement', 'emerging-companies-venture-capital/draft-safe-agreement', '69/69'),
    ('sanctions', 'extract-transaction-entity-details', 'international-trade-sanctions/extract-transaction-entity-details', '80/85'),
    ('ucc-liens', 'extract-lien-and-debt-information', 'banking-finance/extract-lien-and-debt-information-from-ucc-filings', '54/59'),
    ('merger-remedies', 'compare-merger-remedies', 'antitrust-competition/compare-proposed-merger-remedies-against-precedent-commitment-decisions', '56/61'),
]

def load_docs(d):
    return {fn: segments(extract(os.path.join(d, fn))) for fn in sorted(os.listdir(d))}

def main(irys, lab, out):
    os.makedirs(out, exist_ok=True); pooled = collections.Counter(); verd = collections.Counter(); rows = []; timings = {}
    for label, ex, task, score in EXAMPLES:
        docs = load_docs(os.path.join(lab, 'tasks', task, 'documents'))
        board = json.load(open(os.path.join(irys, 'examples', ex, 'swarm', 'blackboard_iter_12_final.json')))
        t0 = time.time(); res = assay(board, docs); dt = time.time() - t0
        s = res['summary']; s['lab_score'] = score; timings[label] = round(dt, 2)
        ents = board['entries']
        flagged = [dict(index=i, id=ents[i]['id'], type=ents[i]['type'], verdict=r['verdict'], flags=r['flags'],
                        tainted_by=[ents[j]['id'] for j in r.get('tainted_by', [])],
                        worker=ents[i]['created_by'].get('worker_id'), iteration=ents[i]['created_by'].get('iteration'),
                        confidence=ents[i].get('confidence'), source=ents[i].get('source'), content=ents[i]['content'])
                   for i, r in enumerate(res['entries']) if r['verdict'] in ('ungrounded', 'tainted', 'misattributed?')]
        json.dump(dict(summary=s, flagged=flagged), open(os.path.join(out, f'assay_{label}.json'), 'w'), indent=1)
        rows.append((label, s))
        for k, v in s.items():
            if isinstance(v, int): pooled[k] += v
        verd.update(s['observation_verdicts'])
        print(f"\n== {label} (LAB {score}) — {s['entries']} entries, {s['source_segments']} source segments, {dt:.2f}s, 0 LLM calls")
        print('   observation verdicts:', s['observation_verdicts'])
        print(f"   ungrounded observations: {s['observations_ungrounded']}   tainted derived entries: {s['tainted_derived_entries']}   "
              f"evidence quotes: {s['observations_with_evidence_quote']}/{s['observations']}   shared IDs: {s['entries_sharing_an_id']}/{s['entries']}   "
              f"ambiguous support edges: {s['supports_edges_ambiguous_target']}/{s['supports_edges']}")
    pooled = dict(pooled); pooled['observation_verdicts'] = dict(verd)
    json.dump(dict(per_example=dict(rows), pooled=pooled), open(os.path.join(out, 'summary.json'), 'w'), indent=1)
    json.dump(timings, open(os.path.join(out, 'timings.json'), 'w'), indent=1)   # the only non-deterministic output
    print('\n== POOLED'); print(json.dumps(pooled, indent=1))

if __name__ == '__main__':
    main(*sys.argv[1:4])
