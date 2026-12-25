#!/usr/bin/env python3
"""How many observations carry an evidence quote, and how many of those quotes can be found in the cited document?
Usage: python3 quote_audit.py <irys checkout> <harvey-labs checkout> <out.json>"""
import sys, os, json, re, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from run_examples import EXAMPLES, load_docs

norm = lambda s: re.sub(r'[^a-z0-9%$.]+', ' ', s.lower()).strip()
wt = lambda s: {w for w in norm(s).split() if len(w) > 1}

def status(q, doc, text, windows):
    nq = norm(q)
    if len(nq) < 12: return 'too_short'
    if doc in text and nq in text[doc]: return 'exact'
    qs = wt(q)
    best = lambda d: max((len(qs & w) / len(qs) for w in windows[d]), default=0.0) if qs else 0.0
    if doc in windows and best(doc) >= 0.9: return 'fuzzy'
    if any(nq in t for d, t in text.items() if d != doc): return 'exact_in_other_document'
    if doc in windows and best(doc) >= 0.6: return 'partial'
    return 'not_found'

def main(irys, lab, outp):
    pooled = collections.Counter(); n_obs = 0; per = {}
    for label, ex, task, score in EXAMPLES:
        docs = load_docs(os.path.join(lab, 'tasks', task, 'documents'))
        board = json.load(open(os.path.join(irys, 'examples', ex, 'swarm', 'blackboard_iter_12_final.json')))
        text = {d: norm(' \n '.join(s)) for d, s in docs.items()}
        windows = {d: [wt(' '.join(s[i:i + 3])) for i in range(len(s))] for d, s in docs.items()}
        obs = [e for e in board['entries'] if e['type'] == 'observation']
        withq = [e for e in obs if (e.get('source') or {}).get('evidence')]
        c = collections.Counter(status(e['source']['evidence'], e['source'].get('document'), text, windows) for e in withq)
        per[label] = dict(observations=len(obs), with_quote=len(withq), quote_status=dict(c)); pooled.update(c); n_obs += len(obs)
        print(f"{label:18s} observations={len(obs):5d} with_quote={len(withq):4d} {dict(c)}")
    nq = sum(pooled.values())
    out = dict(per_example=per, pooled=dict(observations=n_obs, with_quote=nq, quote_status=dict(pooled),
               pct_observations_with_quote=round(100 * nq / n_obs, 1), pct_observations_with_exact_quote=round(100 * pooled['exact'] / n_obs, 1),
               pct_quotes_exact=round(100 * pooled['exact'] / nq, 1), pct_quotes_exact_or_fuzzy=round(100 * (pooled['exact'] + pooled['fuzzy']) / nq, 1),
               pct_quotes_not_found=round(100 * pooled['not_found'] / nq, 1)))
    print(json.dumps(out['pooled'], indent=1)); json.dump(out, open(outp, 'w'), indent=1)

if __name__ == '__main__':
    main(*sys.argv[1:4])
