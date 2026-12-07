"""Print samples from match.json for hand review.
  python3 -I scripts/study/inspect_matches.py CATALOG.json perfumes.csv match.json MODE [N] [SEED]
MODE: fuzzy | fuzzy-top | normalised | ambiguous | unmatched | unmatched-top | collisions | brands
"""
import csv, json, random, sys, collections
csv.field_size_limit(10**9)
cat_path, csv_path, m_path, mode = sys.argv[1:5]
N = int(sys.argv[5]) if len(sys.argv) > 5 else 40
seed = int(sys.argv[6]) if len(sys.argv) > 6 else 7
cat = json.load(open(cat_path)); M = json.load(open(m_path)); R = M['results']
CONC = ['EDT', 'EDP', 'Parfum', 'Extrait']
F = {}
with open(csv_path, newline='') as f:
    for row in csv.DictReader(f): F[int(row['id'])] = (row['name'], row['brand'], row['year'], row['vote_count'])
def c(i):
    k = cat['conc'][i]
    return f"{cat['name'][i]} | {cat['brands'][cat['brand'][i]]} | {cat['year'][i] or '?'} | {CONC[k] if k >= 0 else '-'} | pop {cat['pop'][i]}"
def f(i): n, b, y, v = F[i]; return f"#{i} {n} | {b} | {y or '?'} | votes {v}"
order = sorted(range(len(R)), key=lambda i: -cat['pop'][i]); top = set(order[:1000])
rng = random.Random(seed)
def show(rows):
    for r in rows:
        print('C', c(r['i']))
        if r['fid']: print('  ->', f(r['fid']), '|', r['why'])
        else:
            print('   ', r['why'])
            for x in r['cands'][:4]: print('   ?', f(x))
if mode in ('fuzzy', 'normalised', 'ambiguous', 'unmatched'):
    show(rng.sample([r for r in R if r['stage'] == mode], N))
elif mode.endswith('-top'):
    st = mode[:-4]; show([r for r in R if r['stage'] == st and r['i'] in top][:N])
elif mode == 'collisions':
    by = collections.defaultdict(list)
    for r in R:
        if r['fid']: by[r['fid']].append(r)
    multi = [v for v in by.values() if len(v) > 1]
    print('fids shared by >1 catalog entry:', len(multi), 'entries involved', sum(len(v) for v in multi))
    # classify: same name differing only in conc / year
    kinds = collections.Counter()
    for v in multi:
        names = {cat['name'][r['i']].lower() for r in v}
        concs = {cat['conc'][r['i']] for r in v}
        kinds['same name, diff conc' if len(names) == 1 and len(concs) > 1 else 'same name, same conc' if len(names) == 1 else 'diff names'] += 1
    print(kinds)
    for v in rng.sample(multi, N):
        print('->', f(v[0]['fid']))
        for r in v: print('   C', c(r['i']), '|', r['stage'], r['why'])
elif mode == 'brands':
    cb = collections.Counter(cat['brands'][b] for b in cat['brand'])
    from collections import defaultdict
    for how in ('generic-words', 'name-overlap'):
        print('==', how)
        for bk, h in M['brand_how'].items():
            if h == how: print('  ', bk, '->', M['brand_map'][bk])
    print('== none (by catalog popularity sum)')
    popsum = defaultdict(int); cnt = defaultdict(int)
    from_key = {}
    for i in range(len(cat['name'])):
        b = cat['brands'][cat['brand'][i]]; popsum[b] += cat['pop'][i]; cnt[b] += 1
    import re, unicodedata
    none = {k for k, h in M['brand_how'].items() if h == 'none'}
    rows = []
    for b in popsum:
        # match by fold the same way: reuse brand_how keys by brute folding
        k = unicodedata.normalize('NFKD', b.replace('&', ' and ')); k = ''.join(ch for ch in k if not unicodedata.category(ch).startswith('M')).lower()
        k = re.sub(r'[^\w]+|_', ' ', k).strip()
        if k in none: rows.append((popsum[b], cnt[b], b))
    for p, n, b in sorted(rows, reverse=True)[:N]: print(f'   {b}: {n} entries, pop {p}')
