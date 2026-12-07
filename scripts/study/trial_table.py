"""Trial encode of the full Fragrantica table (core + composition shards) to measure real sizes.
  python3 -I scripts/study/trial_table.py perfumes.csv perfumes.jsonl OUT_DIR [MIN_VOTES]
Format = src/lib/fragrantica-format.ts (ProfileCoreFile / ProfileCompositionFile). Writes the two
JSON files to OUT_DIR (keep that outside the repo) and prints raw / gzip sizes and variants.
"""
import csv, gzip, json, sys, collections
csv.field_size_limit(10**9)
csv_path, jsonl_path, out_dir = sys.argv[1:4]
MIN_VOTES = int(sys.argv[4]) if len(sys.argv) > 4 else 20
SIM_MIN_UP, SIM_MIN_RATIO, SIM_MAX = 5, 1, 10
POS = {'t': 0, 'm': 1, 'b': 2, 'f': 3}
GENDER = {'male': 0, 'female': 1, 'unisex': 2}

def pairs(s):
    out = []
    for part in (s or '').split('|'):
        if ':' not in part: continue
        name, w = part.rsplit(':', 1)
        try: out.append((name.strip(), int(round(float(w)))))
        except ValueError: pass
    return out
def num(s, scale=1):
    try: return int(round(float(s) * scale))
    except (TypeError, ValueError): return 0
def shares(vals):
    t = sum(vals)
    if not t: return [0] * len(vals)
    p = [round(100 * v / t) for v in vals]
    return p

rows = []
with open(csv_path, newline='') as f:
    for r in csv.DictReader(f):
        if num(r['vote_count']) < MIN_VOTES: continue
        notes = [(n, w, 't') for n, w in pairs(r['notes_top'])] + [(n, w, 'm') for n, w in pairs(r['notes_middle'])] + \
                [(n, w, 'b') for n, w in pairs(r['notes_base'])] + [(n, w, 'f') for n, w in pairs(r['notes_flat'])]
        if not any(w > 0 for _, w, _ in notes): continue
        rows.append((r, notes))
rows.sort(key=lambda t: int(t[0]['id']))
row_of = {int(r['id']): i for i, (r, _) in enumerate(rows)}

# similar from the jsonl, only for ids in the table, pointing at rows in the table
sim = {}
with open(jsonl_path) as f:
    for line in f:
        j = line.find('"id":'); k = line.find(',', j)
        try: i = int(line[j + 5:k])
        except ValueError: continue
        if i not in row_of: continue
        d = json.loads(line)
        rm = [x for x in (d.get('similar', {}).get('reminds_me_of') or [])
              if x.get('id') in row_of and (x.get('up_votes') or 0) >= SIM_MIN_UP and (x.get('up_votes') or 0) >= SIM_MIN_RATIO * (x.get('down_votes') or 0)]
        rm.sort(key=lambda x: -(x.get('up_votes') or 0))
        sim[i] = [(row_of[x['id']], x['up_votes'] or 0, x.get('down_votes') or 0) for x in rm[:SIM_MAX]]

def dict_by_freq(values):
    c = collections.Counter(values); order = sorted(c, key=lambda v: (-c[v], v)); return order, {v: i for i, v in enumerate(order)}
brand_keys, bi = dict_by_freq((r['brand'], r['slug'].split('/', 1)[0]) for r, _ in rows)
perf_d, pi = dict_by_freq(p for r, _ in rows for p in r['perfumers'].split('|') if p.strip())
acc_d, ai = dict_by_freq(a for r, _ in rows for a, _ in pairs(r['accords']))
note_d, ni = dict_by_freq(n for _, notes in rows for n, _, _ in notes)
coll_d, ci = dict_by_freq(r['collection'] for r, _ in rows if r['collection'])

ids = [int(r['id']) for r, _ in rows]
core = dict(
    version=1, generated='2026-09-20',
    source=dict(name='Fragrantica Perfumes', url='https://www.kaggle.com/datasets/ledecanteur/fragrantica-perfumes', license='CC BY-NC-SA 4.0'),
    minVotes=MIN_VOTES,
    brands=[b for b, _ in brand_keys], brandSlugs=[s for _, s in brand_keys], perfumers=perf_d, accords=acc_d, collections=coll_d,
    idDelta=[ids[0]] + [ids[i] - ids[i - 1] for i in range(1, len(ids))],
    name=[r['name'] for r, _ in rows],
    slug=[r['slug'].split('/', 1)[1] if '/' in r['slug'] else r['slug'] for r, _ in rows],
    brand=[bi[(r['brand'], r['slug'].split('/', 1)[0])] for r, _ in rows],
    year=[num(r['year']) for r, _ in rows],
    collection=[ci[r['collection']] if r['collection'] else -1 for r, _ in rows],
    gender=[GENDER.get(r['gender'], -1) for r, _ in rows],
    rating=[num(r['rating_avg'], 100) for r, _ in rows],
    votes=[num(r['vote_count']) for r, _ in rows],
    longevity=[num(r['longevity_avg'], 100) for r, _ in rows],
    sillage=[num(r['sillage_avg'], 100) for r, _ in rows],
    priceValue=[num(r['price_value_avg'], 100) for r, _ in rows],
    people=[num(r['people']) for r, _ in rows],
    genderVotes=[x for r, _ in rows for x in shares([num(r[k]) for k in ('perceived_female', 'perceived_female_leaning', 'perceived_unisex', 'perceived_male_leaning', 'perceived_male')])],
    seasons=[x for r, _ in rows for x in shares([num(r[k]) for k in ('winter', 'spring', 'summer', 'autumn')])],
    day=[shares([num(r['day']), num(r['night'])])[0] for r, _ in rows],
    have=[num(r['have']) for r, _ in rows], had=[num(r['had']) for r, _ in rows], want=[num(r['want']) for r, _ in rows],
    perf=[[pi[p] for p in r['perfumers'].split('|') if p.strip()] for r, _ in rows],
    acc=[[x for a, s in pairs(r['accords']) for x in (ai[a], s)] for r, _ in rows],
)
comp = dict(
    version=1, size=len(rows), notes=note_d, similarMinUp=SIM_MIN_UP, similarMinRatio=SIM_MIN_RATIO, similarMax=SIM_MAX,
    n=[[x for n, w, p in sorted(notes, key=lambda t: -t[1]) for x in (ni[n], w, POS[p])] for _, notes in rows],
    s=[[x for t in sim.get(int(r['id']), []) for x in t] for r, _ in rows],
)
# ---- compaction (what the real format does; see fragrantica-format.ts) --------------------
import re, unicodedata
def slug_rule(name):
    t = unicodedata.normalize('NFKD', name); t = ''.join(c for c in t if not unicodedata.combining(c))
    return re.sub(r'[^A-Za-z0-9]+', '-', t).strip('-')
Q = 5
qz = lambda v: int(round(v / Q) * Q)
def streams(rag, k):
    return [len(r) // k for r in rag], [[r[j] for r in rag for j in range(i, len(r), k)] for i in range(k)]
core['slugFix'] = [[i, t] for i, (n, t) in enumerate(zip(core['name'], core['slug'])) if slug_rule(n) != t]
del core['slug']
core['genderVotes'] = [qz(v) for v in core['genderVotes']]
core['seasons'] = [qz(v) for v in core['seasons']]
core['day'] = [qz(v) if (num(r['day']) + num(r['night'])) else -1 for v, (r, _) in zip(core['day'], rows)]
core['perfN'], (core['perfId'],) = streams(core.pop('perf'), 1)
core['accN'], (core['accId'], accS) = streams(core.pop('acc'), 2)
core['accS'] = [qz(v) for v in accS]
comp['noteN'], (comp['noteId'], comp['noteW'], comp['notePos']) = streams(comp.pop('n'), 3)
comp['simN'], (comp['simRow'], comp['simUp'], comp['simDown']) = streams(comp.pop('s'), 3)

def size(obj):
    b = json.dumps(obj, ensure_ascii=False, separators=(',', ':')).encode(); return len(b), len(gzip.compress(b, 9))
def mb(t): return f'{t[0]/1e6:.2f} MB raw / {t[1]/1e6:.2f} MB gz'
cs, ps = size(core), size(comp)
print(f'minVotes {MIN_VOTES}: {len(rows)} perfumes; brands {len(brand_keys)}, perfumers {len(perf_d)}, accords {len(acc_d)}, notes {len(note_d)}, collections {len(coll_d)}')
print(f'  core        {mb(cs)}')
print(f'  composition {mb(ps)}')
print(f'  total       {(cs[0]+ps[0])/1e6:.2f} MB raw / {(cs[1]+ps[1])/1e6:.2f} MB gz')
# per-column cost (gzip of the column alone) to show what to drop
cols = {k: v for k, v in core.items() if isinstance(v, list) and len(v) >= len(rows)}
cols.update({k: v for k, v in comp.items() if isinstance(v, list) and len(v) >= len(rows)})
cols['slugFix'] = core['slugFix']
print('  per column, gz KB:', ', '.join(f'{k} {size(v)[1]/1e3:.0f}' for k, v in sorted(cols.items(), key=lambda t: -size(t[1])[1])))
print(f'  rows with any similar {sum(1 for v in comp["simN"] if v)}, with >=3 {sum(1 for v in comp["simN"] if v >= 3)}; slug exceptions {len(core["slugFix"])}')
if MIN_VOTES == 20:
    for name, obj in (('core', core), ('composition', comp)):
        json.dump(obj, open(f'{out_dir}/trial-{name}.json', 'w'), ensure_ascii=False, separators=(',', ':'))
