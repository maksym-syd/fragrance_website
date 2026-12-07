"""Regenerate the hand-made profile-table and catalog fixtures (fictional values).
  python3 -I scripts/study/make_fixtures.py src/lib/__fixtures__
Perfumes are the Notes tab fixture ones (ids 900001+, same names, brands, note weights), plus two
extra rows that exercise concentration in names. Everything else is derived deterministically.
"""
import json, glob, collections, sys, re, unicodedata
root = sys.argv[1]
P = {}; N = collections.defaultdict(list)
for f in sorted(glob.glob(root + '/notes/n/*.json')):
    for r in json.load(open(f))['rows']:
        P[r[0]] = dict(name=r[1], brand=r[2], year=r[3], gender=r[4], rating=r[5], votes=r[6], seasons=r[11])
        N[r[0]].append((r[8], r[7], r[9], r[10]))
# extra rows: same perfume family, concentration in the name / a flanker that must not be split
P[900041] = dict(P[900002], name='Amber Orbit Eau de Parfum', year=2019, votes=880)
N[900041] = [('Bergamot', 70, 'm', 0), ('Vanilla', 64, 'b', 40)]
P[900042] = dict(P[900001], name='Rouge Mirage Intense', year=2022, votes=310)
N[900042] = [('Rose', 88, 'm', 70), ('Agarwood (Oud)', 45, 'b', 0)]

FAM = {'Rose': 'rose', 'Bulgarian Rose': 'rose', 'Damask Rose': 'rose', 'Turkish Rose': 'rose', 'Oud': 'oud',
       'Agarwood (Oud)': 'oud', 'Cambodian Oud': 'oud', 'Indian Oud': 'oud', 'Vanilla': 'vanilla', 'Bergamot': None}
def accords(i):
    acc = collections.Counter()
    for name, w, pos, a in N[i]:
        fam = FAM[name]
        if fam: acc[fam] = max(acc[fam], a or w)
        if name == 'Bergamot': acc['citrus'] = max(acc['citrus'], w)
        if fam == 'oud': acc['woody'] = max(acc['woody'], round(w * 0.6))
    if not acc: acc['aromatic'] = 50
    top = max(acc.values())
    return sorted([(k, int(round(100 * v / top / 5) * 5)) for k, v in acc.items() if v > 0], key=lambda t: (-t[1], t[0]))
def slug_rule(name):
    t = unicodedata.normalize('NFKD', name); t = ''.join(c for c in t if not unicodedata.combining(c))
    return re.sub(r'[^A-Za-z0-9]+', '-', t).strip('-')
q5 = lambda v: int(round(v / 5) * 5)
def shares(vals):
    t = sum(vals); return [q5(100 * v / t) for v in vals] if t else [0] * len(vals)

drop = {900003, 900007, 900013, 900014, 900015, 900020, 900023, 900026, 900031, 900033}  # 40 + 2 - 10 = 32 rows
ids = sorted(i for i in P if i not in drop)
row_of = {i: k for k, i in enumerate(ids)}
PERF = ['A. Fixture', 'B. Muster', 'C. Témoin']
COLL = {900021: 'Desert', 900030: 'Desert', 900011: 'Desert', 900037: 'Black', 900039: 'Black', 900040: 'Black'}
SIM = {900004: [(900009, 120, 10), (900028, 85, 20), (900012, 40, 9)], 900009: [(900004, 110, 12), (900028, 60, 10)],
       900021: [(900001, 300, 40), (900030, 95, 30), (900034, 22, 8)], 900030: [(900021, 210, 25)],
       900037: [(900005, 33, 4)], 900028: [(900024, 50, 5), (900040, 41, 3)], 900042: [(900001, 1400, 90)]}
NO_AGG = {900016, 900036}           # aggregates missing: people 0, no shares, day -1
brands = sorted({P[i]['brand'] for i in ids}); bslug = [slug_rule(b) for b in brands]
acc_d = sorted({a for i in ids for a, _ in accords(i)}); note_d = sorted({n for i in ids for n, *_ in N[i]})
coll_d = sorted(set(COLL.values()))
def h(i, m): return (i * 2654435761 >> 7) % m   # deterministic "random"
core = dict(version=1, generated='2026-09-20',
            source=dict(name='Fragrantica Perfumes (fixture: fictional values)', url='https://www.kaggle.com/datasets/ledecanteur/fragrantica-perfumes', license='CC BY-NC-SA 4.0'),
            minVotes=20, brands=brands, brandSlugs=bslug, perfumers=PERF, accords=acc_d, collections=coll_d,
            idDelta=[ids[0]] + [ids[k] - ids[k - 1] for k in range(1, len(ids))],
            name=[P[i]['name'] for i in ids],
            slugFix=[[row_of[900040], 'Black-Crown-Haus-Edition']],
            brand=[brands.index(P[i]['brand']) for i in ids], year=[P[i]['year'] for i in ids],
            collection=[coll_d.index(COLL[i]) if i in COLL else -1 for i in ids],
            gender=[-1 if i == 900022 else {'m': 0, 'f': 1, 'u': 2}[P[i]['gender']] for i in ids],
            rating=[round(P[i]['rating'] * 100) for i in ids], votes=[P[i]['votes'] for i in ids],
            longevity=[0 if i in NO_AGG else 200 + h(i, 300) for i in ids],
            sillage=[0 if i in NO_AGG else 150 + h(i + 1, 250) for i in ids],
            priceValue=[0 if i in NO_AGG else 150 + h(i + 2, 350) for i in ids],
            people=[0 if i in NO_AGG else P[i]['votes'] * 3 for i in ids],
            genderVotes=[x for i in ids for x in ([0] * 5 if i in NO_AGG else shares([h(i + k, 50) + (40 if (k < 2) == (P[i]['gender'] == 'f') else 0) for k in range(5)]))],
            seasons=[x for i in ids for x in ([0] * 4 if i in NO_AGG else shares(P[i]['seasons']))],
            day=[-1 if i in NO_AGG else q5(30 + h(i, 60)) for i in ids],
            have=[P[i]['votes'] * 2 + h(i, 100) for i in ids], had=[P[i]['votes'] // 2 + h(i, 50) for i in ids],
            want=[P[i]['votes'] + h(i + 3, 400) for i in ids])
perf = [[k for k in range(3) if h(i + k, 3) == 0] or ([0] if i % 2 else []) for i in ids]
core['perfN'] = [len(p) for p in perf]; core['perfId'] = [x for p in perf for x in p]
acc = [accords(i) for i in ids]
core['accN'] = [len(a) for a in acc]; core['accId'] = [acc_d.index(n) for a in acc for n, _ in a]; core['accS'] = [s for a in acc for _, s in a]
notes = [sorted(N[i], key=lambda t: (-t[1], t[0])) for i in ids]
sims = [[t for t in SIM.get(i, []) if t[0] in row_of] for i in ids]
comp = dict(version=1, size=len(ids), notes=note_d, similarMinUp=5, similarMinRatio=1, similarMax=10,
            noteN=[len(n) for n in notes], noteId=[note_d.index(x[0]) for n in notes for x in n],
            noteW=[x[1] for n in notes for x in n], notePos=['tmbf'.index(x[2]) for n in notes for x in n],
            simN=[len(s) for s in sims], simRow=[row_of[t[0]] for s in sims for t in s],
            simUp=[t[1] for s in sims for t in s], simDown=[t[2] for s in sims for t in s])
dump = lambda o, f: json.dump(o, open(f, 'w'), ensure_ascii=False, separators=(',', ':'))
dump(core, root + '/table-core-fixture.json'); dump(comp, root + '/table-composition-fixture.json')

# ---- catalog v2: 20 linked Parfumo rows, Café Atlas as EDT + EDP, 2 Fragrantica-only, 1 unlinked ----
linked = [900001, 900002, 900004, 900005, 900006, 900008, 900009, 900010, 900011, 900012, 900017, 900019,
          900021, 900022, 900024, 900025, 900027, 900028, 900029, 900030]
frag_only = [900037, 900039]
CONC = {900004: 0, 900005: 1, 900021: 1, 900028: 0, 900037: 1}
low = lambda s: s.lower()
rows = [dict(name=P[i]['name'], brand=P[i]['brand'], year=P[i]['year'], conc=CONC.get(i, -1), pop=P[i]['votes'] // 10,
             fid=i, src=1 if i in frag_only else 0, notes=N[i], acc=accords(i),
             perf=[PERF[k] for k in perf[row_of[i]]]) for i in linked + frag_only]
base = next(r for r in rows if r['fid'] == 900004); rows.append(dict(base, conc=1, pop=base['pop'] // 3))
rows.append(dict(name='Plain Water', brand='Casa Prueba', year=2011, conc=0, pop=5, fid=0, src=0,
                 notes=[('Bergamot', 0, 't', 0), ('Musk', 0, 'b', 0)], acc=[('citrus', 40), ('musky', 30)], perf=[]))
cb = sorted({r['brand'] for r in rows}); cn = collections.Counter(low(n[0]) for r in rows for n in r['notes'])
nd = [n for n, _ in sorted(cn.items(), key=lambda t: (-t[1], t[0]))]
ca = collections.Counter(a for r in rows for a, _ in r['acc']); ad = [a for a, _ in sorted(ca.items(), key=lambda t: (-t[1], t[0]))]
cat = dict(version=2, generated='2026-09-20', brands=cb, notes=nd, accords=ad, perfumers=PERF,
           name=[r['name'] for r in rows], brand=[cb.index(r['brand']) for r in rows], year=[r['year'] for r in rows],
           conc=[r['conc'] for r in rows], pop=[r['pop'] for r in rows], acc=[[ad.index(a) for a, _ in r['acc']] for r in rows])
for col, pos in (('top', 't'), ('heart', 'm'), ('base', 'b')):
    cat[col] = [[nd.index(low(n)) for n, w, p, _ in sorted(r['notes'], key=lambda t: -t[1]) if p == pos] for r in rows]
cat['perf'] = [[PERF.index(x) for x in r['perf']] for r in rows]
cat['fid'] = [r['fid'] for r in rows]; cat['src'] = [r['src'] for r in rows]
cat['flat'] = [[k, [nd.index(low(n)) for n, w, p, _ in r['notes'] if p == 'f']] for k, r in enumerate(rows) if any(x[2] == 'f' for x in r['notes'])]
dump(cat, root + '/catalog-fixture.json')
print(len(ids), 'table rows;', len(rows), 'catalog rows')
