// Links catalog (Parfumo) entries to Fragrantica perfume ids. Pure and deterministic: same input,
// same links. Stages run in order and the first that finds candidates wins:
//   override  -> scripts/data/fragrantica-overrides.json (reviewed by hand; null blocks a link)
//   exact     -> same folded name (the concentration-suffixed Fragrantica page first)
//   normalised-> rule-based: spacing, line prefixes, subtitles, brand words, year tags, gender words
//   fuzzy     -> similar name in the same house; SHIPPED only when both years are known and agree
//                within a year, otherwise held for review.
// See docs/fragrantica-match-study.md for how these rules were measured.
import { canonicalHouse, fold } from '../../src/lib/reference';
import { splitConcentration } from '../../src/lib/profiles';
import type { Concentration } from '../../src/lib/types';

export interface LinkSource {
  name: string;
  brand: string;
  year: number | null;
  concentration: Concentration | null;
}

export interface LinkTarget {
  id: number;
  name: string;
  brand: string;
  year: number | null;
  votes: number;
}

export type LinkStage = 'override' | 'exact' | 'normalised' | 'fuzzy';
export interface Link {
  fid: number | null;
  stage: LinkStage | 'held' | 'ambiguous' | 'unmatched' | 'blocked';
  why: string;
  /** Candidate ids, for held / ambiguous rows. */
  candidates: number[];
}

/** Key of a catalog entry in the overrides file. */
export const linkKey = (e: LinkSource) => `${e.name}|${e.brand}|${e.concentration ?? ''}|${e.year ?? ''}`;

// ---- houses ---------------------------------------------------------------------------------

const houseKey = (h: string) => fold(canonicalHouse(h));
const squash = (s: string) => s.replace(/ /g, '');
const GENERIC_BRAND = /\b(parfums?|perfumes?|perfumery|fragrances?|profumi|profumo|london|paris|new york|milano|the|les|cosmetics|beauty|inc)\b/g;
const generic = (bk: string) => squash(bk.replace(GENERIC_BRAND, ' ').replace(/\s+/g, ' ').trim());

/**
 * Catalog house -> Fragrantica house, where the names differ in more than generic words
 * ("Parfums", "London"...). Folded keys. Reviewed by hand on 2026-12-08 from the study's
 * automatic token-subset and name-overlap rules; rejected proposals are listed below so a
 * later review doesn't re-add them.
 */
export const HOUSE_LINKS: Record<string, string> = {
  '06130 zero six cent trente': 'parfums 06130',
  'a and e ariana and evans': 'ariana and evans',
  'a beautiful life': 'a beautiful life brands',
  'a ddict': 'addct',
  aigner: 'etienne aigner',
  ainea: 'ainea perfums',
  'al battash': 'al battash concepts',
  amaffi: 'amaffi perfume house',
  'angel heart': 'angel heart エンシェルハート',
  'arteolfatto luxury perfumes': 'arteolfatto',
  banderas: 'antonio banderas',
  'borsari 1870': 'borsari',
  'botanicae expressions': 'botanicae',
  buly: 'buly 1803',
  'by terry': 'terry de gunzburg',
  carner: 'carner barcelona',
  chabaud: 'chabaud maison de parfum',
  clubman: 'pinaud clubman',
  curve: 'liz claiborne',
  'dame perfumery scottsdale': 'dame perfumery',
  'demeter fragrance library': 'demeter fragrance',
  dkny: 'donna karan',
  'duftanker mgo duftmanufaktur': 'mgo duftanker',
  dunhill: 'alfred dunhill',
  fang: 'fang aromatherapy',
  feraud: 'louis feraud',
  'folie a plusieurs': 'la folie a plusieurs',
  fragrifert: 'fragrifert parfumeur',
  'frederic malle': 'frederic malle editions de parfums',
  gandini: 'gandini 1896',
  'goldfield and banks': 'goldfield and banks australia',
  'gustav lohse': 'lohse',
  'happyland studio': 'happyland',
  'haute fragrance company': 'haute fragrance company hfc',
  heeley: 'james heeley',
  initio: 'initio parfums prives',
  'j g mouson and co': 'mouson',
  jinx: 'jinx smells',
  'johann maria farina gegenuber dem julichs platz': 'farina',
  'kelly jones': 'kelly and jones',
  kemi: 'kemi blending magic',
  kilian: 'by kilian',
  'la via del profumo': 'abdes salaam attars perfumes',
  layered: 'be layered',
  'le couvent': 'le couvent maison de parfum',
  'lm parfums': 'laurent mazzone parfums',
  'maison margiela': 'maison martin margiela',
  'maison mona di orio': 'mona di orio',
  'maison tahite': 'maison tahite officine creative profumi',
  'massimiliano torti il profumiere': 'il profumiere',
  michalsky: 'michael michalsky',
  'mirko buffini': 'mirko buffini firenze',
  monotheme: 'monotheme venezia',
  nicolai: 'nicolai parfumeur createur',
  'nicolas de barry': 'maison nicolas de barry',
  olivine: 'olivine atelier',
  ortigia: 'ortigia sicilia',
  pacha: 'pacha ibiza',
  'paco rabanne': 'rabanne',
  pantheon: 'pantheon roma',
  'parfum individual harry lehmann': 'harry lehmann',
  'parfums sven pritzkoleit': 'sp parfums sven pritzkoleit',
  'pink sugar': 'aquolina',
  'providence perfume': 'providence perfume co',
  puig: 'antonio puig',
  reclassified: 'reclassified re调香室',
  'reghen s': 'reghen s masters perfumers',
  'richard maison de parfum': 'richard',
  'roja parfums': 'roja dove',
  'samourai woman': 'samourai',
  'schlossparfumerie wolff and sohn stuttgart': 'schlossparfumerie',
  scentstory: '24',
  shulton: 'shulton company',
  'skinn by titan': 'skinn',
  'sorcellerie apothecary': 'sorce',
  'speziali fiorentini': 'derbe',
  'stephane humbert lucas': 'stephane humbert lucas 777',
  'stephanie de bruijn': 'stephanie de bruijn parfum sur mesure',
  'stirling soap': 'stirling soap company',
  'sugar milk': 'sugar milk co',
  'teone reinthal natural perfume': 'teone reinthal',
  'the perfumist us': 'the perfumist',
  'tiffany and co': 'tiffany',
  uroda: 'pollena uroda',
  victorinox: 'victorinox swiss army',
  violet: 'maison violet',
  'western valley': 'western valley avenue london',
  yanfrolov: 'yanfroloff',
};

/** Proposals the review turned down (different companies, or only generic names in common). */
export const HOUSE_LINKS_REJECTED: Record<string, string> = {
  '2 note': 'note fragrances',
  'abaq al kuwait': 'abaq',
  'adam and eve': 'adam',
  'ahom world': 'fragrance world',
  'alessandro serpico': 'alessandro',
  'charley stone': 'guy bouchara',
  'eternal scents': 'eternal fragrance',
  'fresh n geeky': 'fresh',
  'froggy s fog': 'star nature',
  'general cosmetics': 'portland general store',
  'ghost ship': 'ghost',
  'k hall designs': 'commodity',
  kappus: 'alexandria fragrances',
  'le parfumoir de grasse lynne de r': 'guy bouchara',
  'lou pre': 'lou de pre',
  'maison de senteurs': 'l occitane en provence',
  'mojo spa': 'mojo',
  'natural wisdom': 'al jazeera perfumes',
  naunau: 'cosmic earth wellness',
  'parterre gardens': 'parterre',
  'prestige de menton': 'prestige cosmetics',
  'river island': 'mith',
  sansiro: 'zernell gillie',
  'shop lavana': 'the perfume shop',
  sirykid: 'fruits and passion',
  'the parlor company': 'roberta andrade',
  'venetian master perfumer': 'the master perfumer',
  'violet apothic': 'maison violet',
};

/** Catalog house key -> Fragrantica house keys: same fold, generic words, then HOUSE_LINKS. */
export function mapHouses(catalogHouses: Iterable<string>, fragranticaHouses: Iterable<string>): Map<string, string[]> {
  const fkeys = new Set([...fragranticaHouses].map(houseKey));
  const byGeneric = new Map<string, string[]>();
  for (const k of [...fkeys].sort()) {
    const g = generic(k);
    if (g) byGeneric.set(g, [...(byGeneric.get(g) ?? []), k]);
  }
  const out = new Map<string, string[]>();
  for (const h of catalogHouses) {
    const k = houseKey(h);
    if (out.has(k)) continue;
    if (fkeys.has(k)) out.set(k, [k]);
    else if (HOUSE_LINKS[k] && fkeys.has(HOUSE_LINKS[k])) out.set(k, [HOUSE_LINKS[k]]);
    else if (!HOUSE_LINKS_REJECTED[k] && generic(k) && byGeneric.has(generic(k))) out.set(k, byGeneric.get(generic(k))!);
    else out.set(k, []);
  }
  return out;
}

// ---- names ----------------------------------------------------------------------------------

const MALE = /\b(pour homme|for men|for him|pour lui|homme|men|man|uomo|monsieur|hombre)\b/g;
const FEMALE = /\b(pour femme|for women|for her|pour elle|femme|women|woman|donna|mujer|lady)\b/g;
const NAME_YEAR = /\b(19\d\d|20\d\d)\b/g;
const YEAR_TAG = /\b(19|20)\d\d\b/;
const STOP = new Set(['by', 'and', 'the', 'pour', 'for']);
/** Words whose presence on one side only doesn't make a different perfume. */
const NOISE = new Set(['m', 'f', 'edition', 'spray', 'original', 'classic', 'no', 'n']);

/** Identifying words within a house: no year tags, concentration tail or house name; gender folded to m / f. */
export function cleanWords(name: string, houseK: string): string[] {
  const folded = fold(splitConcentration(name).name);
  let out = folded.replace(NAME_YEAR, ' ').replace(/\s+/g, ' ').trim();
  out = ` ${out} `.replace(` by ${houseK} `, ' ').replace(` ${houseK} `, ' ');
  for (const t of houseK.replace(GENERIC_BRAND, ' ').split(' ')) {
    if (t.length > 2) out = out.replace(new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'), ' ');
  }
  out = out.replace(MALE, ' m ').replace(FEMALE, ' f ');
  const words = out.split(/\s+/).filter((w) => w && !STOP.has(w));
  return words.length ? words : folded.split(' ').filter(Boolean);
}

/** difflib.SequenceMatcher(None, a, b).ratio() for short strings (no junk heuristics). */
export function ratio(a: string, b: string): number {
  if (!a.length && !b.length) return 1;
  const matches = (alo: number, ahi: number, blo: number, bhi: number): number => {
    let best = 0;
    let bi = 0;
    let bj = 0;
    let prev = new Map<number, number>();
    for (let i = alo; i < ahi; i++) {
      const cur = new Map<number, number>();
      for (let j = blo; j < bhi; j++) {
        if (a[i] !== b[j]) continue;
        const k = (prev.get(j - 1) ?? 0) + 1;
        cur.set(j, k);
        if (k > best) { best = k; bi = i - k + 1; bj = j - k + 1; }
      }
      prev = cur;
    }
    if (!best) return 0;
    return best + matches(alo, bi, blo, bj) + matches(bi + best, ahi, bj + best, bhi);
  };
  return (2 * matches(0, a.length, 0, b.length)) / (a.length + b.length);
}

// ---- linking --------------------------------------------------------------------------------

interface Indexed extends LinkTarget {
  fn: string;
  base: string;
  conc: Concentration | null;
  hk: string;
  words: string[];
}

export interface LinkStats {
  exact: number;
  normalised: number;
  fuzzy: number;
  override: number;
  held: number;
  ambiguous: number;
  unmatched: number;
  blocked: number;
  housesWithoutMatch: number;
}

export function linkCatalog(
  entries: LinkSource[],
  targets: LinkTarget[],
  overrides: Record<string, number | null> = {},
): { links: Link[]; houses: Map<string, string[]>; stats: LinkStats } {
  const houses = mapHouses(entries.map((e) => e.brand), targets.map((t) => t.brand));
  const wanted = new Set([...houses.values()].flat());
  const byHouse = new Map<string, Indexed[]>();
  const byId = new Map<number, LinkTarget>();
  for (const t of targets) {
    byId.set(t.id, t);
    const hk = houseKey(t.brand);
    if (!wanted.has(hk)) continue;
    const split = splitConcentration(t.name);
    const row: Indexed = { ...t, fn: fold(t.name), base: fold(split.name), conc: split.concentration, hk, words: cleanWords(t.name, hk) };
    byHouse.set(hk, [...(byHouse.get(hk) ?? []), row]);
  }
  for (const rows of byHouse.values()) rows.sort((a, b) => a.id - b.id);

  // Lookup maps per Fragrantica house, built on first use.
  type Index = Record<'fn' | 'baseConc' | 'base' | 'sq' | 'nk' | 'set', Map<string, Indexed[]>>;
  const indexes = new Map<string, Index>();
  const indexOf = (fk: string): Index => {
    let idx = indexes.get(fk);
    if (!idx) {
      idx = { fn: new Map(), baseConc: new Map(), base: new Map(), sq: new Map(), nk: new Map(), set: new Map() };
      const add = (m: Map<string, Indexed[]>, k: string, r: Indexed) => m.set(k, [...(m.get(k) ?? []), r]);
      for (const r of byHouse.get(fk) ?? []) {
        add(idx.fn, r.fn, r);
        add(idx.baseConc, `${r.base}|${r.conc ?? ''}`, r);
        add(idx.base, r.base, r);
        add(idx.sq, squash(r.fn), r);
        add(idx.nk, r.words.join(''), r);
        add(idx.set, [...r.words].sort().join(' '), r);
      }
      indexes.set(fk, idx);
    }
    return idx;
  };

  const pick = (cands: Indexed[], e: LinkSource): { row: Indexed | null; why: string } => {
    let c = [...new Map(cands.map((r) => [r.id, r])).values()];
    if (c.length === 1) return { row: c[0], why: 'unique' };
    if (e.year) {
      const same = c.filter((r) => r.year === e.year);
      if (same.length === 1) return { row: same[0], why: 'year' };
      const near = c.filter((r) => r.year && Math.abs(r.year - e.year!) <= 1);
      if (near.length === 1) return { row: near[0], why: 'year±1' };
      if (same.length) c = same;
      else if (near.length) c = near;
    }
    if (e.concentration) {
      const same = c.filter((r) => r.conc === e.concentration);
      if (same.length === 1) return { row: same[0], why: 'conc' };
    }
    // Fragrantica keeps duplicate pages; the one people actually vote on is the real one.
    const byVotes = [...c].sort((a, b) => b.votes - a.votes || a.id - b.id);
    if (byVotes.length > 1 && byVotes[0].votes >= 3 * Math.max(byVotes[1].votes, 1)) return { row: byVotes[0], why: 'votes' };
    return { row: null, why: 'ambiguous' };
  };

  const links: Link[] = entries.map((e): Link => {
    const key = linkKey(e);
    if (key in overrides) {
      const fid = overrides[key];
      return fid === null ? { fid: null, stage: 'blocked', why: 'override: no link', candidates: [] } : { fid, stage: 'override', why: 'override', candidates: [] };
    }
    const hk = houseKey(e.brand);
    const fks = houses.get(hk) ?? [];
    const pool = fks.flatMap((k) => byHouse.get(k) ?? []);
    const look = (m: keyof Index, k: string) => fks.flatMap((fk) => indexOf(fk)[m].get(k) ?? []);
    if (!pool.length) return { fid: null, stage: 'unmatched', why: 'house not on Fragrantica', candidates: [] };
    const en = fold(e.name);
    const words = cleanWords(e.name, hk);
    const nk = words.join('');
    const setKey = [...words].sort().join(' ');
    // A year in either name ("N°5 L'Eau Limited Edition 2018") names one edition: years must agree.
    const tagged = YEAR_TAG.test(e.name);
    const concOk = (r: Indexed) =>
      (!e.concentration || !r.conc || r.conc === e.concentration) &&
      (!(tagged || YEAR_TAG.test(r.name)) || !e.year || !r.year || Math.abs(e.year - r.year) <= 1);
    const stages: Array<[LinkStage, string, Indexed[]]> = [];
    if (e.concentration) stages.push(['exact', 'name+conc', look('baseConc', `${en}|${e.concentration}`)]);
    stages.push(['exact', 'name', look('fn', en)]);
    stages.push(['normalised', 'spacing', look('sq', squash(en)).filter(concOk)]);
    if (e.name.includes(' - ')) {
      const tail = fold(e.name.split(' - ').slice(1).join(' - '));
      stages.push(['normalised', 'line prefix', [...look('fn', tail), ...look('base', tail)].filter(concOk)]);
    }
    for (const sep of [' - ', ', ', ' / ']) {
      if (!e.name.includes(sep)) continue;
      const head = fold(e.name.split(sep)[0]);
      if (head) stages.push(['normalised', 'subtitle', look('fn', head).filter(concOk)]);
    }
    stages.push(['normalised', 'house/year/gender words', look('nk', nk).filter(concOk)]);
    stages.push(['normalised', 'word order', look('set', setKey).filter(concOk)]);

    for (const [stage, how, cands] of stages) {
      if (!cands.length) continue;
      const { row, why } = pick(cands, e);
      if (!row) return { fid: null, stage: 'ambiguous', why: `${stage} ${how}`, candidates: cands.map((r) => r.id).slice(0, 8) };
      // Same name, other edition: "Dior Homme" 2020 must not take the 2011 page when a
      // year-tagged "Dior Homme 2020" page exists.
      if (e.year && row.year && Math.abs(row.year - e.year) > 2) {
        const editions = look('nk', nk).filter((r) => concOk(r) && r.year && Math.abs(r.year - e.year!) <= 1);
        if (editions.length === 1) return { fid: editions[0].id, stage: 'normalised', why: 'edition by year', candidates: [] };
      }
      return { fid: row.id, stage, why: `${how}; ${why}`, candidates: [] };
    }

    // Fuzzy, within the house.
    const scored: Array<[number, Indexed]> = [];
    const ta = new Set(words);
    for (const r of pool) {
      let s = ratio(nk, r.words.join(''));
      const tb = new Set(r.words);
      const sub = [...ta].every((w) => tb.has(w)) || [...tb].every((w) => ta.has(w));
      const diff = [...ta].filter((w) => !tb.has(w)).concat([...tb].filter((w) => !ta.has(w)));
      if (sub && diff.every((w) => NOISE.has(w))) s = Math.max(s, 0.9);
      // Fragrantica puts the house or line in front: "Blu Mediterraneo Arancia di Capri".
      if (r.words.length > words.length && r.words.slice(-words.length).join(' ') === words.join(' ') && words.join('').length >= 6) s = Math.max(s, 0.9);
      if (e.year && r.year) s += r.year === e.year ? 0.05 : Math.abs(r.year - e.year) <= 1 ? 0 : -0.1;
      if (e.concentration && r.conc && r.conc !== e.concentration) s -= 0.1;
      scored.push([s, r]);
    }
    scored.sort((a, b) => b[0] - a[0] || a[1].id - b[1].id);
    const [best, second] = scored;
    if (!best || best[0] < 0.88) return { fid: null, stage: 'unmatched', why: best ? `best fuzzy ${best[0].toFixed(2)}` : 'empty house', candidates: scored.slice(0, 3).map(([, r]) => r.id) };
    if (second && second[0] >= best[0] - 0.05) return { fid: null, stage: 'ambiguous', why: `fuzzy tie ${best[0].toFixed(2)}`, candidates: scored.slice(0, 4).map(([, r]) => r.id) };
    const r = best[1];
    if (!(e.year && r.year && Math.abs(r.year - e.year) <= 1)) {
      return { fid: null, stage: 'held', why: `fuzzy ${best[0].toFixed(2)}, year unconfirmed`, candidates: [r.id] };
    }
    return { fid: r.id, stage: 'fuzzy', why: `score ${best[0].toFixed(2)}`, candidates: [] };
  });

  // One-to-one guard: a fuzzy hit on an id an exact/normalised link of a DIFFERENT name owns
  // is almost always a flanker Fragrantica doesn't list.
  const owners = new Map<number, Set<string>>();
  links.forEach((l, i) => {
    if (l.fid && (l.stage === 'exact' || l.stage === 'normalised' || l.stage === 'override')) {
      owners.set(l.fid, new Set([...(owners.get(l.fid) ?? []), fold(entries[i].name)]));
    }
  });
  links.forEach((l, i) => {
    if (l.stage === 'fuzzy' && l.fid && owners.get(l.fid) && !owners.get(l.fid)!.has(fold(entries[i].name))) {
      links[i] = { fid: null, stage: 'unmatched', why: `fuzzy hit taken by another name (${l.why})`, candidates: [l.fid] };
    }
  });
  // Overrides may only point at ids that exist.
  links.forEach((l, i) => {
    if (l.stage === 'override' && l.fid && !byId.has(l.fid)) throw new Error(`Override for "${linkKey(entries[i])}" points at unknown id ${l.fid}`);
  });

  const stats: LinkStats = { exact: 0, normalised: 0, fuzzy: 0, override: 0, held: 0, ambiguous: 0, unmatched: 0, blocked: 0, housesWithoutMatch: 0 };
  for (const l of links) stats[l.stage]++;
  stats.housesWithoutMatch = [...houses.values()].filter((v) => !v.length).length;
  return { links, houses, stats };
}
