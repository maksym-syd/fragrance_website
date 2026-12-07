"""Feasibility study: link the static Parfumo catalog to Fragrantica ids (read-only, throwaway).

  python3 -I scripts/study/match.py public/catalog/catalog-*.json ~/Downloads/archive/perfumes.csv OUT.json

Reads only the static catalog JSON and the Kaggle CSV. Writes one JSON with a row per catalog
entry: stage (exact / normalised / fuzzy / ambiguous / unmatched), the Fragrantica id and why.
"""
import csv, difflib, json, re, sys, unicodedata, collections

csv.field_size_limit(10**9)

# ---- fold(), canonicalHouse() mirrored from src/lib/reference.ts --------------------------
def fold(s):
    for a, b in (('ø','o'),('Ø','o'),('æ','ae'),('Æ','ae'),('œ','oe'),('Œ','oe'),('ß','ss'),('ł','l'),('Ł','l'),('ı','i'),('İ','i'),('°','o'),('&',' and ')):
        s = s.replace(a, b)
    s = unicodedata.normalize('NFKD', s)
    s = ''.join(c for c in s if not unicodedata.category(c).startswith('M')).lower()
    s = re.sub(r'[^\w]+|_', ' ', s)
    return s.strip()

HOUSE_ALIASES = {
    'ysl': 'Yves Saint Laurent', 'penhaligon s': "Penhaligon's", 'etat libre d orange': "Etat Libre d'Orange",
    'xerjoff': 'Xerjoff', 'bdk parfums': 'BDK Parfums', 'jo malone': 'Jo Malone London',
    'editions de parfums frederic malle': 'Frédéric Malle',
}
def house_key(h):
    return fold(HOUSE_ALIASES.get(fold(h), h.strip()))

# ---- name normalisation -------------------------------------------------------------------
CONC_TAILS = [  # (folded words, code) longest first; code matches catalog CONCENTRATION_CODES
    ('extrait de parfum', 'Extrait'), ('extrait', 'Extrait'),
    ('eau de parfum intense', 'EDP'), ('eau de parfum', 'EDP'), ('edp', 'EDP'), ('l eau de parfum', 'EDP'),
    ('eau de toilette', 'EDT'), ('edt', 'EDT'), ('l eau de toilette', 'EDT'),
    ('pure parfum', 'Parfum'), ('parfum', 'Parfum'), ('le parfum', 'Parfum'), ('perfume', 'Parfum'),
]
CONC_CODES = ['EDT', 'EDP', 'Parfum', 'Extrait']
SUFFIX_FOR = {'EDT': ['eau de toilette', 'edt'], 'EDP': ['eau de parfum', 'edp'], 'Parfum': ['parfum', 'le parfum'], 'Extrait': ['extrait de parfum', 'extrait']}
GENDER = re.compile(r'\b(pour homme|pour femme|for men|for women|for him|for her|homme|femme|men|women|man|woman|uomo|donna)\b')
GENERIC_BRAND = re.compile(r'\b(parfums?|perfumes?|perfumery|fragrances?|profumi|profumo|london|paris|new york|milano|the|les|cosmetics|beauty|inc)\b')

def squash(s): return s.replace(' ', '')

# The TidyTuesday 'clean' CSV lost leading numbers: '1 Million' -> 'Million', '24, Faubourg' -> ', Faubourg'
LEAD = re.compile(r'^[\d\s.,:;/#%$°|+\-]+')
def lead_key(raw): return fold(LEAD.sub('', raw))

def strip_conc(fname):
    """'sauvage eau de parfum' -> ('sauvage', 'EDP'). Only strips a tail, never a whole name."""
    for words, code in sorted(CONC_TAILS, key=lambda t: -len(t[0])):
        if fname.endswith(' ' + words):
            return fname[: -len(words) - 1].strip(), code
    return fname, None

MALE = re.compile(r'\b(pour homme|for men|for him|pour lui|homme|men|man|uomo|monsieur|hombre)\b')
FEMALE = re.compile(r'\b(pour femme|for women|for her|pour elle|femme|women|woman|donna|mujer|lady)\b')
NAME_YEAR = re.compile(r'\b(19[0-9]{2}|20[0-9]{2})\b')

def clean_words(fname, bkey):
    """Words that identify a perfume within its brand: drop year tags, the concentration tail,
    the brand ('K by Dolce & Gabbana' -> 'k'), and fold gender phrases to m / f."""
    out = NAME_YEAR.sub(' ', fname)
    out = ' '.join(out.split())
    out = strip_conc(out)[0]
    out = out.replace('by ' + bkey, ' ').replace(bkey, ' ')
    for t in [t for t in GENERIC_BRAND.sub(' ', bkey).split() if len(t) > 2]:
        out = re.sub(r'\b' + re.escape(t) + r'\b', ' ', out)
    out = MALE.sub(' m ', out); out = FEMALE.sub(' f ', out)
    words = [w for w in out.split() if w not in ('by', 'and', 'the', 'pour', 'for')]
    return words or fname.split()

NOISE = {'m', 'f', 'edition', 'spray', 'original', 'classic', 'no', 'n'}
def nk_words(fname, bkey):
    return clean_words(fname, bkey)

def norm_key(fname, bkey):
    return squash(' '.join(clean_words(fname, bkey)))

def main(cat_path, csv_path, out_path):
    cat = json.load(open(cat_path))
    n = len(cat['name'])
    C = [dict(i=i, name=cat['name'][i], brand=cat['brands'][cat['brand'][i]], year=cat['year'][i] or None,
              conc=CONC_CODES[cat['conc'][i]] if cat['conc'][i] >= 0 else None, pop=cat['pop'][i]) for i in range(n)]

    F = []
    with open(csv_path, newline='') as f:
        for row in csv.DictReader(f):
            F.append(dict(id=int(row['id']), name=row['name'], brand=row['brand'],
                          year=int(row['year']) if row['year'] else None, votes=int(row['vote_count'] or 0),
                          mag=int(float(row['magnitude'] or 0))))
    for r in F:
        r['fn'] = fold(r['name']); r['bk'] = house_key(r['brand'])

    # ---- brand mapping: catalog brand key -> fragrantica brand keys ----------------------
    fb = collections.defaultdict(list)
    for r in F: fb[r['bk']].append(r)
    fgen = collections.defaultdict(set)
    for bk in fb: fgen[squash(GENERIC_BRAND.sub(' ', bk))].add(bk)
    byname_all = collections.defaultdict(list)
    for r in F: byname_all[r['fn']].append(r)

    cb = collections.defaultdict(list)
    for e in C: e['bk'] = house_key(e['brand']); cb[e['bk']].append(e)
    bmap, bhow = {}, {}
    for bk, ents in cb.items():
        if bk in fb: bmap[bk] = [bk]; bhow[bk] = 'same'; continue
        g = squash(GENERIC_BRAND.sub(' ', bk))
        if g and g in fgen: bmap[bk] = sorted(fgen[g]); bhow[bk] = 'generic-words'; continue
        # token subset: 'maison margiela' ~ 'maison martin margiela', 'feraud' ~ 'louis feraud'
        gt = set(GENERIC_BRAND.sub(' ', bk).split()) - {'maison', 'de', 'and'}
        if gt and len(''.join(gt)) >= 4:
            subs = [f for f in fb if (lambda ft: ft and (gt <= ft or ft <= gt) and len(''.join(ft)) >= 4)(set(GENERIC_BRAND.sub(' ', f).split()) - {'maison', 'de', 'and'})]
            if len(subs) == 1: bmap[bk] = subs; bhow[bk] = 'token-subset'; continue
        # data-driven: which fragrantica brand shares exact names (+ year when both known)?
        votes = collections.Counter()
        for e in ents:
            for r in byname_all.get(fold(e['name']), []):
                if e['year'] and r['year'] and abs(e['year'] - r['year']) > 1: continue
                votes[r['bk']] += 1
        if votes:
            top, cnt = votes.most_common(1)[0]
            if cnt >= 2 and cnt >= 0.3 * len(ents): bmap[bk] = [top]; bhow[bk] = 'name-overlap'; continue
            if cnt == 1 and len(ents) == 1 and (g in squash(top) or squash(top) in squash(bk)):
                bmap[bk] = [top]; bhow[bk] = 'name-overlap'; continue
        bmap[bk] = []; bhow[bk] = 'none'

    # ---- per-brand indexes ----------------------------------------------------------------
    idx_exact, idx_sq, idx_norm, idx_lead = {}, {}, {}, {}
    def build(fbk):
        if fbk in idx_exact: return
        ex, sq, nm, ld = (collections.defaultdict(list) for _ in range(4))
        for r in fb[fbk]:
            ex[r['fn']].append(r); sq[squash(r['fn'])].append(r); nm[norm_key(r['fn'], fbk)].append(r)
            if LEAD.match(r['name']): ld[lead_key(r['name'])].append(r)
        idx_exact[fbk], idx_sq[fbk], idx_norm[fbk], idx_lead[fbk] = ex, sq, nm, ld

    def pick(cands, e, strict_conc=False):
        """Year then concentration tie-break. Returns (row|None, reason)."""
        cands = list({r['id']: r for r in cands}.values())
        if len(cands) == 1: return cands[0], 'unique'
        if e['year']:
            same = [r for r in cands if r['year'] == e['year']]
            if len(same) == 1: return same[0], 'year'
            near = [r for r in cands if r['year'] and abs(r['year'] - e['year']) <= 1]
            if len(near) == 1: return near[0], 'year±1'
            if same: cands = same
            elif near: cands = near
        if e['conc']:
            same = [r for r in cands if strip_conc(r['fn'])[1] == e['conc']]
            if len(same) == 1: return same[0], 'conc'
        return None, 'ambiguous'

    out = []
    for e in C:
        res = dict(i=e['i'], stage='unmatched', fid=None, why='', cands=[])
        fbks = bmap[e['bk']]
        en = fold(e['name'])
        if not fbks:
            res['why'] = 'brand-not-found'
            # cross-brand hint (not counted as a match): same name & year in another brand
            hint = [r for r in byname_all.get(en, []) if e['year'] and r['year'] == e['year']]
            res['cands'] = [r['id'] for r in hint[:5]]
            out.append(res); continue
        for fbk in fbks: build(fbk)
        def lookup(idx, key):
            return [r for fbk in fbks for r in idx[fbk].get(key, [])]
        done = False
        # 1. exact: concentration-suffixed name first, then the bare name
        stages = []
        if e['conc']:
            stages.append(('exact', [r for s in SUFFIX_FOR[e['conc']] for r in lookup(idx_exact, en + ' ' + s)], 'name+conc'))
        stages.append(('exact', lookup(idx_exact, en), 'name'))
        # Parfumo writes lines as 'Replica - Jazz Club'; Fragrantica often drops the line name
        if ' - ' in e['name']:
            tail = fold(e['name'].split(' - ', 1)[1])
            if e['conc']:
                stages.append(('normalised', [r for s_ in SUFFIX_FOR[e['conc']] for r in lookup(idx_exact, tail + ' ' + s_)], 'line-prefix+conc'))
            stages.append(('normalised', lookup(idx_exact, tail), 'line-prefix'))
        for sep in (' - ', ', '):  # 'Black Phantom - Memento Mori' -> 'Black Phantom'
            if sep in e['name']:
                stages.append(('normalised', lookup(idx_exact, fold(e['name'].split(sep, 1)[0])), 'subtitle-dropped'))
        lk = lead_key(e['name'])
        if e['conc']:
            stages.append(('normalised', [r for s_ in SUFFIX_FOR[e['conc']] for r in lookup(idx_lead, lk + ' ' + s_)], 'lost-leading-number+conc'))
        stages.append(('normalised', lookup(idx_lead, lk), 'lost-leading-number'))
        if ' / ' in e['name']:
            stages.append(('normalised', lookup(idx_exact, fold(e['name'].split(' / ')[0])), 'slash-first'))
        # 2. normalised: spacing/punctuation, brand words, concentration tail (conc must agree)
        stages.append(('normalised', lookup(idx_sq, squash(en)), 'squashed'))
        nk = norm_key(en, e['bk'])
        nc = [r for r in lookup(idx_norm, nk) if strip_conc(r['fn'])[1] in (None, e['conc']) or e['conc'] is None]
        stages.append(('normalised', nc, 'brand/conc words'))
        for stage, cands, how in stages:
            if not cands: continue
            r, why = pick(cands, e)
            if r:
                res.update(stage=stage, fid=r['id'], why=f'{how}; {why}')
                if e['year'] and r['year'] and abs(e['year'] - r['year']) > 2: res['year_gap'] = r['year'] - e['year']
            else: res.update(stage='ambiguous', why=f'{stage} {how}', cands=[c['id'] for c in cands][:8])
            done = True; break
        if not done:
            # 3. fuzzy within the brand
            pool = [r for fbk in fbks for r in fb[fbk]]
            target = nk
            scored = []
            for r in pool:
                k = norm_key(r['fn'], r['bk'])
                if not k or not target: continue
                s = difflib.SequenceMatcher(None, target, k).ratio()
                # token containment: "million" in "1 million"
                # containment only counts when the extra words are noise (gender, 'edition'...),
                # never a flanker word: 'Saffron' must not take 'Saffron Hamra'
                ta, tb = set(nk_words(en, e['bk'])), set(nk_words(r['fn'], r['bk']))
                if ta and tb and (ta <= tb or tb <= ta) and (ta ^ tb) <= NOISE: s = max(s, 0.9)
                # Fragrantica puts brand/line in front: 'Acqua di Parma Blu Mediterraneo Arancia di Capri'
                wa, wb = nk_words(en, e['bk']), nk_words(r['fn'], r['bk'])
                if len(wb) > len(wa) and wb[-len(wa):] == wa and len(''.join(wa)) >= 6: s = max(s, 0.9)
                if e['year'] and r['year']:
                    s += 0.05 if r['year'] == e['year'] else (0 if abs(r['year'] - e['year']) <= 1 else -0.1)
                fc = strip_conc(r['fn'])[1]
                if e['conc'] and fc and fc != e['conc']: s -= 0.1
                scored.append((s, r))
            scored.sort(key=lambda t: -t[0])
            if scored and scored[0][0] >= 0.88:
                best = scored[0]
                rivals = [t for t in scored[1:] if t[0] >= best[0] - 0.05]
                if not rivals: res.update(stage='fuzzy', fid=best[1]['id'], why=f'score {best[0]:.2f}')
                else: res.update(stage='ambiguous', why=f'fuzzy tie {best[0]:.2f}', cands=[best[1]['id']] + [t[1]['id'] for t in rivals][:7])
            else:
                res['why'] = f'best fuzzy {scored[0][0]:.2f}' if scored else 'empty brand'
                res['cands'] = [t[1]['id'] for t in scored[:3]]
        out.append(res)

    # one-to-one: a fuzzy hit on an id that an exact/normalised match of a different name
    # already owns is almost always a flanker that Fragrantica doesn't list
    owners = collections.defaultdict(set)
    for r in out:
        if r['stage'] in ('exact', 'normalised'): owners[r['fid']].add(fold(C[r['i']]['name']))
    for r in out:
        if r['stage'] == 'fuzzy' and owners.get(r['fid']) and fold(C[r['i']]['name']) not in owners[r['fid']]:
            r.update(stage='unmatched', why='fuzzy-taken ' + r['why'], cands=[r['fid']], fid=None)
    json.dump(dict(results=out, brand_how=bhow, brand_map=bmap), open(out_path, 'w'))
    # summary
    def summ(rows):
        c = collections.Counter(r['stage'] for r in rows); t = len(rows)
        return ', '.join(f'{k} {c[k]} ({100*c[k]/t:.1f}%)' for k in ['exact', 'normalised', 'fuzzy', 'ambiguous', 'unmatched'])
    order = sorted(range(n), key=lambda i: -C[i]['pop'])
    print('all     ', summ(out))
    print('top1000 ', summ([out[i] for i in order[:1000]]))
    print('top200  ', summ([out[i] for i in order[:200]]))
    print('brands', collections.Counter(bhow.values()))
    print('unmatched reasons', collections.Counter(r['why'].split(' ')[0] for r in out if r['stage'] == 'unmatched'))
    print('matched with |year gap|>2:', sum(1 for r in out if r.get('year_gap')), 'top1000:', sum(1 for i in order[:1000] if out[i].get('year_gap')))
    ids = [r['fid'] for r in out if r['fid']]
    print('distinct fids', len(set(ids)), 'of', len(ids))

if __name__ == '__main__':
    main(*sys.argv[1:4])
