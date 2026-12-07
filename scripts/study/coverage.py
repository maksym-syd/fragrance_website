"""Size of a notes/accords table for matched perfumes, reminds_me_of coverage, and how many
ambiguous matches a vote-count tie-break would settle.
  python3 -I scripts/study/coverage.py CATALOG.json perfumes.csv perfumes.jsonl match.json
"""
import csv, gzip, json, sys, collections
csv.field_size_limit(10**9)
cat_path, csv_path, jsonl_path, m_path = sys.argv[1:5]
cat = json.load(open(cat_path)); R = json.load(open(m_path))['results']
order = sorted(range(len(R)), key=lambda i: -cat['pop'][i])
matched = {r['fid'] for r in R if r['fid']}
top_ids = [R[i]['fid'] for i in order[:1000] if R[i]['fid']]
top = set(top_ids)

def pairs(s):
    out = []
    for part in (s or '').split('|'):
        if ':' not in part: continue
        name, w = part.rsplit(':', 1)   # split on the LAST ':'
        try: out.append((name.strip(), int(float(w))))
        except ValueError: pass
    return out

rows, votes = {}, {}
with open(csv_path, newline='') as f:
    for row in csv.DictReader(f):
        i = int(row['id']); votes[i] = int(row['vote_count'] or 0)
        if i in matched:
            rows[i] = dict(acc=pairs(row['accords']), top=pairs(row['notes_top']), mid=pairs(row['notes_middle']),
                           base=pairs(row['notes_base']), flat=pairs(row['notes_flat']))

def encode(ids, max_acc=None, min_w=0):
    notes, accs = collections.Counter(), collections.Counter()
    for i in ids:
        r = rows[i]
        for k in ('top', 'mid', 'base', 'flat'):
            for n, w in r[k]: notes[n] += 1
        for a, s in r['acc']: accs[a] += 1
    nl = [n for n, _ in notes.most_common()]; al = [a for a, _ in accs.most_common()]
    ni = {n: j for j, n in enumerate(nl)}; ai = {a: j for j, a in enumerate(al)}
    out = dict(notes=nl, accords=al, id=[], acc=[], top=[], mid=[], base=[], flat=[])
    for i in sorted(ids):
        r = rows[i]; out['id'].append(i)
        acc = r['acc'][:max_acc] if max_acc else r['acc']
        out['acc'].append([x for a, s in acc for x in (ai[a], s)])
        for k in ('top', 'mid', 'base', 'flat'):
            out[k].append([x for n, w in r[k] if w >= min_w for x in (ni[n], w)])
    body = json.dumps(out, separators=(',', ':')).encode()
    return len(body), len(gzip.compress(body, 9)), len(nl), len(al)

has_notes = sum(1 for i in matched if any(rows[i][k] for k in ('top', 'mid', 'base', 'flat')))
voted = sum(1 for i in matched if any(w > 0 for k in ('top', 'mid', 'base', 'flat') for _, w in rows[i][k]))
print(f'matched distinct ids {len(matched)}; with any notes {has_notes}; with voted note weights (>0) {voted}')
print(f'top1000 distinct ids {len(top)}; voted note weights {sum(1 for i in top if any(w > 0 for k in ("top","mid","base","flat") for _, w in rows[i][k]))}')
for label, ids, kw in [('all matched, full', matched, {}), ('all matched, <=10 accords', matched, dict(max_acc=10)),
                       ('top1000 matched, full', top, {})]:
    raw, gz, nn, na = encode(ids, **kw)
    print(f'{label}: {len(ids)} perfumes, {nn} notes, {na} accords -> {raw/1e6:.2f} MB raw, {gz/1e6:.2f} MB gzip')

# ambiguous: does the most-voted candidate have >= 3x the votes of the runner-up?
amb = [r for r in R if r['stage'] == 'ambiguous']
settled = 0
for r in amb:
    v = sorted((votes.get(c, 0) for c in r['cands']), reverse=True)
    if len(v) >= 2 and v[0] >= 3 * max(v[1], 1): settled += 1
print(f'ambiguous {len(amb)}; settled by a 3x vote-count rule {settled}')

# reminds_me_of coverage (stream the 0.5 GB jsonl; only parse lines for ids we care about)
stats = collections.Counter(); hist = collections.Counter(); linked = collections.Counter()
seen = set()
with open(jsonl_path) as f:
    for line in f:
        j = line.find('"id":'); k = line.find(',', j)
        try: i = int(line[j + 5:k])
        except ValueError: continue
        if i not in matched: continue
        d = json.loads(line); seen.add(i)
        rm = d.get('similar', {}).get('reminds_me_of', []) or []
        good = [x for x in rm if (x.get('up_votes') or 0) >= 20 and (x.get('up_votes') or 0) >= 2 * (x.get('down_votes') or 0)]
        grp = 'top' if i in top else 'rest'
        stats[grp, 'n'] += 1
        stats[grp, 'any'] += bool(rm)
        stats[grp, '>=3 good'] += len(good) >= 3
        stats[grp, '>=3 good in catalog'] += sum(1 for x in good if x['id'] in matched) >= 3
        if grp == 'top': hist[min(len(good), 10)] += 1; linked['good'] += len(good); linked['in catalog'] += sum(1 for x in good if x['id'] in matched)
print('reminds_me_of (good = >=20 up votes and up >= 2x down):')
for g in ('top', 'rest'):
    n = stats[g, 'n']
    print(f'  {g}: {n} perfumes; any entry {stats[g,"any"]} ({100*stats[g,"any"]/n:.0f}%); >=3 good {stats[g,">=3 good"]} ({100*stats[g,">=3 good"]/n:.0f}%); >=3 good that are in our catalog {stats[g,">=3 good in catalog"]} ({100*stats[g,">=3 good in catalog"]/n:.0f}%)')
print('  top1000 good-entry count histogram (10 = 10+):', dict(sorted(hist.items())))
print(f'  top1000 good targets: {linked["good"]}, of which matched to our catalog {linked["in catalog"]}')
