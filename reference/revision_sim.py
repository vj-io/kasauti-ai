#!/usr/bin/env python3
"""Downstream use of anchors: when a source clause changes, how much state must be re-verified?
Simulates one-clause revisions on the published boards and compares span-level anchors (Kasauti)
with document-level provenance (what the shipped schema supports). Zero LLM calls.
Usage: python3 revision_sim.py <irys checkout> <harvey-labs checkout> <out.json>"""
import sys, os, json, random, collections, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kasauti import Index, anchor, toks
from run_examples import EXAMPLES, load_docs

def simulate(label, docs, board, trials=300, seed=7):
    ix = Index(docs); ents = board['entries']; seg2ent = collections.defaultdict(set); doc_count = collections.Counter(); A = []
    for i, e in enumerate(ents):
        d = (e.get('source') or {}).get('document'); d = d if d in docs else None
        ch, alts, covered, mass = anchor(ix, e['content'], d); cov = covered / mass if mass else 0.0
        A.append((ch, alts, cov)); doc_count[d] += 1
        if cov >= 0.4:
            for k in ch + alts: seg2ent[k].add(i)
    rng = random.Random(seed); segs = [(d, i) for d, s in docs.items() for i, x in enumerate(s) if len(x) > 40]
    span = sorted(len(seg2ent.get(k, ())) / len(ents) for k in (rng.choice(segs) for _ in range(trials)))
    rng = random.Random(seed); docl = sorted(doc_count[rng.choice(segs)[0]] / len(ents) for _ in range(trials))
    mean = lambda x: sum(x) / len(x)
    out = dict(entries=len(ents), trials=trials, span_mean=mean(span), span_median=span[len(span)//2], span_p95=span[int(len(span)*.95)],
               doc_mean=mean(docl), doc_median=docl[len(docl)//2], reduction_x=round(mean(docl) / max(mean(span), 1e-9), 1),
               unanchorable=sum(1 for _, _, c in A if c < 0.4))
    return out, ix, seg2ent

def main(irys, lab, outp):
    res = {}
    for label, ex, task, score in EXAMPLES:
        docs = load_docs(os.path.join(lab, 'tasks', task, 'documents'))
        board = json.load(open(os.path.join(irys, 'examples', ex, 'swarm', 'blackboard_iter_12_final.json')))
        r, ix, seg2ent = simulate(label, docs, board); res[label] = r
        print(f"{label:18s} entries={r['entries']:5d}  one-clause revision -> state to re-verify: span-level mean {r['span_mean']:.2%} (median {r['span_median']:.2%}, p95 {r['span_p95']:.2%})"
              f"  vs document-level mean {r['doc_mean']:.2%}  => {r['reduction_x']}x less")
        if label == 'credit-agreement':
            D = 'draft-credit-agreement.docx'; ents = board['entries']
            idx = [i for i, s in enumerate(docs[D]) if re.search(r'4\.25%', s) and re.search(r'Term Loans', s)]
            old = {(D, i): docs[D][i] for i in idx}; new = {k: v.replace('4.25%', '4.00%').replace('3.25%', '3.00%') for k, v in old.items()}
            removed = set().union(*[toks(old[k]) - toks(new[k]) for k in old])
            t1 = [i for i, e in enumerate(ents) if (e.get('source') or {}).get('document') == D]
            t2 = sorted(set().union(*[seg2ent.get(k, set()) for k in old]))
            t3 = [i for i in t2 if toks(ents[i]['content']) & removed]
            chars_all = sum(len(s) for v in docs.values() for s in v); chars_fix = sum(len(v) for v in new.values()) + sum(len(ents[i]['content']) for i in t3)
            res['targeted_margin_revision'] = dict(changed_segments=len(old), changed_chars=sum(len(v) for v in old.values()), corpus_chars=chars_all,
                document_level=len(t1), span_level=len(t2), token_level=len(t3), auto_revalidated=len(t2) - len(t3),
                repair_context_chars=chars_fix, input_reduction_x=round(chars_all / chars_fix), tokens_used_to_build_board=board.get('total_tokens_used'))
            print('   targeted revision (TLB margin 4.25%->4.00%):', json.dumps(res['targeted_margin_revision']))
    json.dump(res, open(outp, 'w'), indent=1)

if __name__ == '__main__':
    main(*sys.argv[1:4])
