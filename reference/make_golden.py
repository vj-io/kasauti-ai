#!/usr/bin/env python3
"""Write golden vectors for the TypeScript port.
Usage: python3 make_golden.py <irys checkout> <harvey-labs checkout> <golden dir>
Outputs per board: sources_<label>.json (segments), board_<label>.json (minimal entries), assay_<label>.json (expected result),
plus tokens.json (tokenisation cases)."""
import sys, os, json, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kasauti import assay, numbers, words
from run_examples import EXAMPLES, load_docs

EDGE = ["$94 million", "$94,000,000", "SOFR + 425 bps", "4.25%", "4.25 per cent", "$1.2B", "Rs 5 crore", "12.5 lakh",
        "Section 6.56 and 350,000,000", "98.0% of par (reflecting original issue discount of 2.0%, or $7,000,000)",
        "First Lien Net Leverage Ratio does not exceed 4.25 to 1.00", "dated March 12, 2019, File No. 2019-004521",
        "(a) with respect to Term Loans: (i) for SOFR Loans, 4.25% per annum", "25 basis points", "$387,420.00 plus $1,245.00",
        "No numbers here at all.", "", "Item 8: $3,500,000 industrial revenue bond, 3.25% interest, maturing July 1, 2030.",
        "The Borrower's EBITDA of $97.5 million", "0.50% per annum", "7-year term", "Schedule 6.01", "U.S. $1,000", "100", "9"]

def main(irys, lab, out):
    os.makedirs(out, exist_ok=True); rng = random.Random(11); cases = list(EDGE)
    for label, ex, task, score in EXAMPLES:
        docs = load_docs(os.path.join(lab, 'tasks', task, 'documents'))
        board = json.load(open(os.path.join(irys, 'examples', ex, 'swarm', 'blackboard_iter_12_final.json')))
        mini = dict(task=board.get('task_instruction', ''), entries=[dict(
            id=e['id'], type=e['type'], content=e['content'], source=e.get('source'), created_by=e.get('created_by'),
            confidence=e.get('confidence'), status=e.get('status'), supports=e.get('supports') or []) for e in board['entries']])
        res = assay(mini, docs)
        json.dump(docs, open(os.path.join(out, f'sources_{label}.json'), 'w'))
        json.dump(mini, open(os.path.join(out, f'board_{label}.json'), 'w'))
        json.dump(res, open(os.path.join(out, f'assay_{label}.json'), 'w'))
        cases += [e['content'] for e in rng.sample(board['entries'], 12)]
        print(label, res['summary']['observation_verdicts'], 'tainted', res['summary']['tainted_derived_entries'])
    json.dump([dict(text=t, numbers=sorted(numbers(t)), words=sorted(words(t))) for t in cases], open(os.path.join(out, 'tokens.json'), 'w'), indent=1)
    print('token cases:', len(cases))

if __name__ == '__main__':
    main(*sys.argv[1:4])
