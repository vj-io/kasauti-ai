#!/usr/bin/env python3
"""When each unsupported observation appeared, who repeated it, and whether anything corrected it.
Usage: python3 -B bench/lineage/run.py <irys-stateful-swarms checkout>"""
import collections, glob, json, os, re, subprocess, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'track_a_hygiene'))
from common import EXAMPLES, RESULTS, kasauti, load, read, write, table

UPSTREAM = 'df4904836f9132288ecc110192798d59ab00f943'
# stages of the last iteration that can tie on entry count, in run order
LATE = ['post_analysis', 'supervisor_approved_0', 'post_obligations', 'post_state_conversion', 'final']
NEGATION = re.compile(r'\b(?:incorrect|erroneous|fabricat\w*|unsupported|retract\w*|not (?:found|present|listed|supported|accurate)|'
                      r'no such|does not (?:exist|appear|contain))\b', re.I)

def snapshots(folder):
    """[(name, entries)] in run order: iteration, then seed, pre, post; the last iteration's stages by entry count."""
    out = []
    for path in glob.glob(os.path.join(folder, 'blackboard_iter_*.json')):
        name = os.path.basename(path)[len('blackboard_iter_'):-len('.json')]
        with open(path, encoding='utf-8') as f: entries = json.load(f)['entries']
        it, stage = name.split('_', 1)
        if stage in LATE: key = (int(it), 3, len(entries), LATE.index(stage))
        else: key = (int(it), ['seed', 'pre', 'post'].index(stage.split('_')[0]), 0, 0)
        out.append((key, name, entries))
    return [(n, e) for _, n, e in sorted(out)]

ident = lambda e: (e['id'], e['type'], e['content'], json.dumps(e.get('source'), sort_keys=True))

def board(label, folder):
    snaps = snapshots(folder)
    assert snaps and snaps[-1][0] == '12_final', f'{folder}: expected snapshots ending in 12_final'
    final = snaps[-1][1]
    gold_entries, _ = load(label)
    # control: the last snapshot, reduced to the golden fields, is the golden board
    assert [{k: e.get(k) for k in gold_entries[0]} for e in final] == [dict(g, supports=g['supports'] or []) for g in gold_entries], \
        f'{label}: 12_final differs from golden/board_{label}.json'
    gold = read('golden', f'assay_{label}.json')['entries']
    # append-only check: entry i must be the same entry wherever it exists, and no snapshot may shrink
    violations = [f'{name}[{i}]' for name, es in snaps for i, e in enumerate(es) if i >= len(final) or ident(e) != ident(final[i])]
    violations += [f'{b[0]} shorter than {a[0]}' for a, b in zip(snaps, snaps[1:]) if len(b[1]) < len(a[1])]
    first = lambda i: next(n for n, es in snaps if len(es) > i)
    out = []
    for i, (e, r) in enumerate(zip(final, gold)):
        if e['type'] != 'observation' or r['verdict'] != 'ungrounded': continue
        born = first(i)
        present = [es[i] for _, es in snaps if len(es) > i and ident(es[i]) == ident(e)]
        conclusions = [j for j, g in enumerate(gold) if g['verdict'] == 'tainted' and i in g['tainted_by']]
        nums, terms = set(r['poison']), set()
        for f in r['flags']:
            if f.startswith('term_absent'): terms |= set(f.split(':', 1)[1].split(','))
        mention = [j for j in range(i + 1, len(final)) if final[j]['type'] != 'observation' and
                   (nums & kasauti.hard_numbers(final[j]['content']) or
                    any(re.search(rf'\b{t}\b', final[j]['content']) for t in terms))]
        corrections = []
        if any(x.get('status') != 'active' for x in present): corrections.append('status changed from active')
        if len(present) != sum(len(es) > i for _, es in snaps): corrections.append('entry removed or rewritten')
        for j, x in enumerate(final):
            for field in ('supersedes', 'contradicts'):
                if e['id'] in (x.get(field) or []): corrections.append(f'entry {j} {field} its id')
        ref = lambda j: dict(index=j, id=final[j]['id'], type=final[j]['type'], first_snapshot=first(j))
        out.append(dict(
            index=i, id=e['id'], first_snapshot=born, snapshots_present=len(present),
            snapshots_since_first=sum(len(es) > i for _, es in snaps),
            confidence_first=present[0].get('confidence'), confidence_last=present[-1].get('confidence'),
            conclusions_by_tool=[ref(j) for j in conclusions],
            later_non_observations_mentioning_a_flagged_value=[ref(j) for j in mention],
            corrections=corrections,
            later_entries_with_negation_wording=[ref(j) for j in mention if NEGATION.search(final[j]['content'])]))
    return dict(snapshots=[[n, len(es)] for n, es in snaps], append_only_violations=violations, unsupported=out)

def report(boards):
    obs = [(l, o) for l, b in boards.items() for o in b['unsupported']]
    out = ['# Lineage of the unsupported observations\n',
           f'Written by `bench/lineage/run.py` from the run snapshots of `dl1683/irys-stateful-swarms` at commit `{UPSTREAM}`.\n',
           '"Unsupported" is the tool verdict on the final board. Entries are followed by position, because ids are shared; '
           'the append-only check compares id, type, content and source at each position in every snapshot.\n',
           '## Boards\n',
           table(['board', 'snapshots', 'append-only violations', 'unsupported observations', 'with a conclusion (tool rule)',
                  'mentioned by a later non-observation', 'corrected'],
                 [[l, len(b['snapshots']), len(b['append_only_violations']), len(b['unsupported']),
                   sum(bool(o['conclusions_by_tool']) for o in b['unsupported']),
                   sum(bool(o['later_non_observations_mentioning_a_flagged_value']) for o in b['unsupported']),
                   sum(bool(o['corrections']) for o in b['unsupported'])] for l, b in boards.items()]),
           '"Tool rule": the reference taint relation (the same unsupported number and two shared words, or every support target '
           'unsupported). "Mentioned" is a wider string match on a flagged number or unseen name and may be about another subject.\n',
           '"Corrected" is machine detected: a status other than active in any snapshot, the entry removed or rewritten, or any '
           'entry listing its id under `supersedes` or `contradicts`. A correction written only in prose is not detected by this; '
           f'later mentioning entries that also use negation wording: {sum(len(o["later_entries_with_negation_wording"]) for _, o in obs)} '
           '(listed in `lineage.json`).\n',
           '## When they appear and how long they last\n']
    born = collections.defaultdict(list)
    for l, o in obs: born[(l, o['first_snapshot'])].append(o)
    order = {l: [n for n, _ in b['snapshots']] for l, b in boards.items()}
    out += [table(['board', 'first snapshot', 'observations', 'snapshots survived', 'still present in 12_final'],
                  [[l, n, len(os_), ', '.join(sorted({f"{o['snapshots_present']} of {o['snapshots_since_first']}" for o in os_})),
                    sum(o['snapshots_present'] == o['snapshots_since_first'] for o in os_)]
                   for (l, n), os_ in sorted(born.items(), key=lambda kv: (kv[0][0], order[kv[0][0]].index(kv[0][1])))]),
            '## Conclusions that repeat them (tool rule)\n']
    conc = collections.defaultdict(list)
    for l, o in obs:
        for c in o['conclusions_by_tool']: conc[(l, c['index'], c['id'], c['type'], c['first_snapshot'])].append((o['index'], o['first_snapshot']))
    out.append(table(['board', 'conclusion index', 'id', 'type', 'first snapshot', 'repeats observations (index, first snapshot)'],
                     [[*k, ', '.join(f'{i} ({n})' for i, n in v)] for k, v in sorted(conc.items())]) if conc else 'None.\n')
    changed = collections.Counter((l, o['confidence_first'], o['confidence_last']) for l, o in obs)
    out += ['## Stored confidence\n', 'Confidence is the one field that changes between snapshots.\n',
            table(['board', 'confidence when first written', 'confidence in 12_final', 'observations'],
                  [[*k, n] for k, n in sorted(changed.items(), key=str)])]
    return '\n'.join(out)

def main(irys):
    try:
        head = subprocess.run(['git', '-C', irys, 'rev-parse', 'HEAD'], capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        sys.exit(f'{irys} is not a git checkout: clone dl1683/irys-stateful-swarms and check out {UPSTREAM}')
    if head != UPSTREAM: sys.exit(f'{irys} is at {head}: check out {UPSTREAM}')
    boards = {label: board(label, os.path.join(irys, 'examples', ex, 'swarm')) for label, ex, *_ in EXAMPLES}
    write(os.path.join(RESULTS, 'lineage.json'), json.dumps(dict(upstream_commit=UPSTREAM, boards=boards), indent=1, sort_keys=True) + '\n')
    write(os.path.join(RESULTS, 'lineage.md'), report(boards))
    print(f'{len(boards)} boards, {sum(len(b["snapshots"]) for b in boards.values())} snapshots, '
          f'{sum(len(b["unsupported"]) for b in boards.values())} unsupported observations')

if __name__ == '__main__':
    if len(sys.argv) != 2: sys.exit(__doc__)
    main(sys.argv[1])
