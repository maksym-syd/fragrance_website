"""Summaries and random samples of the build's links (LINKS_DEBUG output).
  python3 -I scripts/study/inspect_links.py links.json perfumes.csv [fuzzy|held|ambiguous|normalised|exact] [N] [SEED]
"""
import csv, json, random, sys, collections
csv.field_size_limit(10**9)
L = json.load(open(sys.argv[1])); F = {}
with open(sys.argv[2], newline='') as f:
    for r in csv.DictReader(f): F[int(r['id'])] = (r['name'], r['brand'], r['year'], r['vote_count'])
order = sorted(range(len(L)), key=lambda i: (-L[i]['pop'], i))
def summ(idx):
    c = collections.Counter(L[i]['stage'] for i in idx); n = len(idx); linked = sum(1 for i in idx if L[i]['fid'])
    return f"linked {linked} ({100*linked/n:.1f}%) | " + ', '.join(f'{k} {v}' for k, v in c.most_common())
print('all     ', summ(range(len(L))))
print('top1000 ', summ(order[:1000]))
print('top200  ', summ(order[:200]))
if len(sys.argv) > 3:
    mode = sys.argv[3]; n = int(sys.argv[4]) if len(sys.argv) > 4 else 40; rng = random.Random(int(sys.argv[5]) if len(sys.argv) > 5 else 1)
    pool = [l for l in L if l['stage'] == mode]
    for l in rng.sample(pool, min(n, len(pool))):
        print(f"C {l['name']} | {l['brand']} | {l['year']} | {l['conc']} | pop {l['pop']}")
        for i in ([l['fid']] if l['fid'] else l['candidates'][:3]):
            print(f"   -> #{i} {' | '.join(map(str, F.get(i, ('?',))))}  [{l['why']}]")
