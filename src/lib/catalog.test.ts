import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeCatalog, type SourceRow } from '../../scripts/lib/parfumo';
import { CATALOG_FILE } from './catalog-manifest';
import { NOTE_MAP } from './note-map';
import {
  buildCatalog, decodeCatalog, indexByKey, loadCatalog, matchExact, resetCatalog, searchCatalog, suggestTerms,
  type CatalogEntry, type CatalogFile,
} from './catalog';
import { canonicalHouse, fold, looseKey } from './reference';

const entry = (name: string, brand: string, pop = 0, extra: Partial<CatalogEntry> = {}): CatalogEntry => ({
  name, brand, year: null, concentration: null, pop, accords: [], top: [], heart: [], base: [], perfumers: [], fid: null, source: 'parfumo', ...extra,
});
const vocab = { brands: [], notes: [], accords: [], perfumers: [] };

const catalog = buildCatalog([
  entry("Terre d'Hermès", 'Hermès', 900),
  entry("Terre d'Hermès Eau Givrée", 'Hermès', 774),
  entry('Un Jardin sur le Nil', 'Hermès', 500),
  entry('Terre', 'Obscure House', 1),
  entry("L'Eau d'Issey", 'Issey Miyake', 400),
  entry('The One', 'Dolce & Gabbana', 300),
  entry('Sauvage', 'Dior', 950),
  entry('Eau Sauvage', 'Dior', 200),
], vocab);
const names = (q: string) => searchCatalog(catalog, q).map((e) => e.name);

describe('fold', () => {
  it('ignores accents, case and punctuation', () => {
    expect(fold("Terre d'Hermès")).toBe('terre d hermes');
    expect(fold('Terre d’Hermes')).toBe('terre d hermes');
    expect(fold('Kirkè')).toBe('kirke');
    expect(fold('Dolce & Gabbana')).toBe('dolce and gabbana');
    expect(fold('Ÿ  Œuvre')).toBe('y oeuvre');
  });

  it('keeps non-Latin text instead of erasing it', () => {
    expect(fold('لطافة')).not.toBe('');
  });
});

describe('searchCatalog', () => {
  it('finds accented names from plain text', () => {
    expect(names('Hermes')).toContain("Terre d'Hermès");
    expect(names('Terre d Hermes')[0]).toBe("Terre d'Hermès");
    expect(names("terre d'hermès")[0]).toBe("Terre d'Hermès");
  });

  it('matches the house too, in any word order', () => {
    expect(names('hermes terre')).toContain("Terre d'Hermès Eau Givrée");
    expect(names('dolce one')).toEqual(['The One']);
    expect(names('dolce and gabbana')).toEqual(['The One']);
  });

  it('prefers the exact name, then prefixes, then popularity', () => {
    expect(names('terre')).toEqual(['Terre', "Terre d'Hermès", "Terre d'Hermès Eau Givrée"]);
    expect(names('sauv')).toEqual(['Sauvage', 'Eau Sauvage']);
  });

  it('survives missing spaces', () => {
    expect(names('leau')).toContain("L'Eau d'Issey");
  });

  it('returns nothing for empty or punctuation-only input, and respects the limit', () => {
    expect(names('')).toEqual([]);
    expect(names(" ' ")).toEqual([]);
    expect(searchCatalog(catalog, 'e', 2)).toHaveLength(2);
  });
});

describe('suggestTerms', () => {
  it('puts room terms first, then catalog terms, without repeats', () => {
    expect(suggestTerms('van', ['vanilla caviar'], ['vanilla', 'Vanilla Caviar', 'madagascar vanilla'])).toEqual([
      'vanilla caviar', 'vanilla', 'madagascar vanilla',
    ]);
  });

  it('prefers word starts over substrings, and leaves out chosen terms', () => {
    expect(suggestTerms('rose', [], ['primrose', 'rose', 'tea rose'], ['ROSE'])).toEqual(['tea rose', 'primrose']);
  });

  it('with no query offers room terms first, so an empty field is still useful', () => {
    expect(suggestTerms('', ['oud'], ['musk'], [], 2)).toEqual(['oud', 'musk']);
  });

  it('is accent-insensitive', () => {
    expect(suggestTerms('frederic', [], ['Frédéric Malle'])).toEqual(['Frédéric Malle']);
  });
});

describe('matchExact', () => {
  const index = indexByKey([
    entry('Le Beau', 'Jean Paul Gaultier'),
    entry("Terre d'Hermès Eau Givrée", 'Hermès'),
    entry('Sauvage', 'Dior', 0, { concentration: 'EDT' }),
    entry('Sauvage', 'Dior', 0, { concentration: 'EDP' }),
    entry('Dior Homme Intense', 'Dior', 0, { year: 2007 }),
    entry('Dior Homme Intense', 'Dior', 0, { year: 2011 }),
    entry('Libre', 'Yves Saint Laurent', 0, { concentration: 'EDP' }),
  ]);

  it('never treats a prefix as a match', () => {
    expect(matchExact(index, 'Le Beau Narcisse', 'Jean Paul Gaultier', null).kind).toBe('none');
    expect(matchExact(index, "Terre d'Hermès", 'Hermès', 'EDT').kind).toBe('none');
  });

  it('matches through accents, case and house aliases', () => {
    expect(matchExact(index, 'LE BEAU', 'jean paul gaultier', null).kind).toBe('match');
    expect(matchExact(index, 'Libre', 'YSL', 'EDP').kind).toBe('match');
  });

  it('uses concentration to tell entries apart', () => {
    const m = matchExact(index, 'Sauvage', 'Dior', 'EDP');
    expect(m.kind === 'match' && m.entry.concentration).toBe('EDP');
  });

  it('calls it ambiguous when nothing tells entries apart', () => {
    expect(matchExact(index, 'Sauvage', 'Dior', null).kind).toBe('ambiguous');
    expect(matchExact(index, 'Dior Homme Intense', 'Dior', 'EDP').kind).toBe('ambiguous');
  });

  it('flags a concentration that disagrees with the only entry', () => {
    expect(matchExact(index, 'Libre', 'Yves Saint Laurent', 'EDT').kind).toBe('conflict');
  });
});

describe('earlier catalog names', () => {
  // Bottles added before the leading-number fix carry the old, cut-off names.
  const faubourg = entry('24, Faubourg', 'Hermès', 0, { concentration: 'EDP', aliases: [', Faubourg'] });
  const million = entry('1 Million', 'Paco Rabanne', 0, { concentration: 'EDT', aliases: ['Million'] });
  const index = indexByKey([faubourg, million, entry('1 Million Lucky', 'Paco Rabanne', 0, { aliases: ['Million Lucky'] })]);

  it('the folded key does not ignore the restored number, so an alias is needed', () => {
    expect(looseKey(', Faubourg', 'Hermès')).not.toBe(looseKey('24, Faubourg', 'Hermès'));
  });

  it('an old name still finds its entry, and so does the new one', () => {
    for (const name of [', Faubourg', '24, Faubourg', '24 Faubourg']) {
      const m = matchExact(index, name, 'Hermès', 'EDP');
      expect(m.kind === 'match' && m.entry).toBe(faubourg);
    }
    const m = matchExact(index, 'Million', 'Paco Rabanne', null);
    expect(m.kind === 'match' && m.entry.name).toBe('1 Million');
  });

  it('aliases are not searchable names', () => {
    const c = buildCatalog([faubourg], vocab);
    expect(searchCatalog(c, 'faubourg').map((e) => e.name)).toEqual(['24, Faubourg']);
  });

  it('round-trip through the catalog file', () => {
    const row: SourceRow = {
      name: '24, Faubourg', brand: 'Hermès', year: 1995, concentration: 'EDP', ratings: 1, url: 'u',
      accords: ['floral'], top: [], heart: [], base: [], perfumers: [], aliases: [', Faubourg'],
    };
    const file = encodeCatalog([row, { ...row, name: 'Kelly Calèche', aliases: undefined }], 'x');
    expect(file.alias).toEqual([[0, [', Faubourg']]]);
    const c = decodeCatalog(JSON.parse(JSON.stringify(file)) as CatalogFile);
    expect(c.byKey.get(looseKey(', Faubourg', 'Hermès'))?.map((e) => e.name)).toEqual(['24, Faubourg']);
    expect(c.entries.find((e) => e.name === 'Kelly Calèche')?.aliases).toBeUndefined();
  });
});

describe('house aliases', () => {
  it('unifies the known variants and leaves others alone', () => {
    expect(canonicalHouse('YSL')).toBe('Yves Saint Laurent');
    expect(canonicalHouse('Penhaligon’s')).toBe("Penhaligon's");
    expect(canonicalHouse('Etat Libre d’Orange')).toBe("Etat Libre d'Orange");
    expect(canonicalHouse('Arabiyat Prestige')).toBe('Arabiyat Prestige');
    expect(looseKey('Tuxedo', 'YSL')).toBe(looseKey('tuxedo', 'Yves Saint Laurent'));
  });
});

describe('encoding', () => {
  const row: SourceRow = {
    name: 'Aventus', brand: 'Creed', year: 2010, concentration: 'EDP', ratings: null, url: 'u',
    accords: ['fresh', 'fruity', 'citrus', 'woody', 'smoky'], top: ['apple'], heart: ['jasmine'], base: ['musk'], perfumers: ['Someone'],
  };

  it('round-trips every field', () => {
    const c = decodeCatalog(encodeCatalog([row, { ...row, name: 'Bare', year: null, concentration: null, accords: [] }], '2024-12-10'));
    const e = c.entries.find((x) => x.name === 'Aventus')!;
    expect(e).toMatchObject({ brand: 'Creed', year: 2010, concentration: 'EDP', top: ['apple'], heart: ['jasmine'], base: ['musk'], perfumers: ['Someone'] });
    expect(e.accords).toEqual(row.accords);
    expect(c.entries.find((x) => x.name === 'Bare')).toMatchObject({ year: null, concentration: null });
  });

  it('rejects an unknown format', () => {
    expect(() => decodeCatalog({ version: 2 } as unknown as CatalogFile)).toThrow(/Unknown catalog/);
  });
});

describe('loadCatalog', () => {
  beforeEach(resetCatalog);
  const file = encodeCatalog([], 'x');

  it('fetches once and shares the result', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify(file)));
    const [a, b] = await Promise.all([loadCatalog(fetcher), loadCatalog(fetcher)]);
    expect(a).toBe(b);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(`/catalog/${CATALOG_FILE}`);
  });

  it('rejects on HTTP errors and on the HTML fallback, then allows a retry', async () => {
    await expect(loadCatalog(async () => new Response('nope', { status: 500 }))).rejects.toThrow(/500/);
    await expect(loadCatalog(async () => new Response('<!doctype html>'))).rejects.toThrow();
    await expect(loadCatalog(async () => { throw new TypeError('offline'); })).rejects.toThrow(/offline/);
    await expect(loadCatalog(async () => new Response(JSON.stringify(file)))).resolves.toBeTruthy();
  });
});

describe('the shipped catalog file', () => {
  const body = readFileSync(resolve(__dirname, '../../public/catalog', CATALOG_FILE));
  const real = decodeCatalog(JSON.parse(body.toString()) as CatalogFile);
  const first = (q: string) => searchCatalog(real, q)[0];

  it('stays well under the size budget', () => {
    // 1.35 MB since v2: +11k Fragrantica-only entries and the fid column. The table shards are
    // separate files, loaded only by the features that need them.
    expect(gzipSync(body).length).toBeLessThan(1_500_000);
  });

  it('links to Fragrantica and carries Fragrantica-only entries', () => {
    const linked = real.entries.filter((e) => e.fid).length;
    expect(linked / real.entries.length).toBeGreaterThan(0.6);
    const only = real.entries.filter((e) => e.source === 'fragrantica');
    expect(only.length).toBeGreaterThan(5_000);
    expect(only.every((e) => e.fid)).toBe(true);
    // Stored accords stay in the Parfumo vocabulary (accord-map.ts).
    const parfumo = new Set(real.entries.filter((e) => e.source === 'parfumo').flatMap((e) => e.accords));
    expect(only.flatMap((e) => e.accords).filter((a) => !parfumo.has(a))).toEqual([]);
    expect(first('lost cherry')).toMatchObject({ name: 'Lost Cherry', brand: 'Tom Ford', source: 'fragrantica' });
  });

  it('maps Fragrantica note names only onto names Parfumo entries use (note-map.ts)', () => {
    const notes = (e: (typeof real.entries)[number]) => [...e.top, ...e.heart, ...e.base, ...(e.flat ?? [])];
    const parfumo = new Set(real.entries.filter((e) => e.source === 'parfumo').flatMap(notes));
    expect(Object.values(NOTE_MAP).filter((n) => !parfumo.has(n))).toEqual([]);
    expect(Object.keys(NOTE_MAP).filter((n) => parfumo.has(n))).toEqual([]);
    const stored = new Set(real.entries.filter((e) => e.source === 'fragrantica').flatMap(notes));
    expect(['oud', 'lily of the valley', 'blackcurrant', 'frankincense'].every((n) => stored.has(n))).toBe(true);
    expect(['agarwood (oud)', 'lily-of-the-valley', 'black currant', 'olibanum'].some((n) => stored.has(n))).toBe(false);
  });

  it('finds real bottles the way people type them', () => {
    expect(first('Terre d Hermes')).toMatchObject({ name: "Terre d'Hermès", brand: 'Hermès' });
    expect(first('aventus').name).toBe('Aventus');
    expect(first('mojave ghost')).toMatchObject({ name: 'Mojave Ghost', concentration: 'EDP', year: 2014 });
  });

  it('has the leading numbers the source dropped, and still answers to the old names', () => {
    const names = new Set(real.entries.map((e) => e.name));
    for (const n of ['24, Faubourg', '1 Million', '1,000 Lilies', '150: Contemporary', '9:00 PM Friday Night', '5th Avenue']) {
      expect(names).toContain(n);
    }
    expect(real.entries.filter((e) => /^[,:]/.test(e.name))).toEqual([]);
    const m = matchExact(real.byKey, 'Million', 'Paco Rabanne', 'EDT');
    expect(m.kind === 'match' && m.entry.name).toBe('1 Million');
    expect(real.byKey.get(looseKey(', Faubourg', 'Hermès'))?.every((e) => e.name.startsWith('24, Faubourg'))).toBe(true);
  });

  it('holds no junk accords and no non-fragrance products', () => {
    expect(real.accords).not.toContain('main accords');
    expect(real.perfumers.filter((p) => /^(Givaudan|Firmenich|IFF\b|Perfume maker)/i.test(p))).toEqual([]);
    expect(real.perfumers.filter((p) => /\s\/\s|Brand owner/.test(p))).toEqual([]);
    expect(real.entries.filter((e) => /\b(After ?Shave|Hair Perfume|Body Spray|Solid Perfume)\b/i.test(e.name))).toEqual([]);
  });

  it('returns exactly what a full scan returns', () => {
    // The sorted-name shortcut must never change a result. Reference: the scan alone.
    const scan = (q: string, limit = 8) => {
      const f = fold(q);
      const tokens = f.split(' ');
      const buckets: CatalogEntry[][] = [[], [], [], [], [], []];
      real.entries.forEach((e, i) => {
        const hay = real.hay[i];
        const name = real.names[i];
        let tier = -1;
        if (tokens.every((t) => hay.includes(t))) {
          tier = name === f ? 0 : name.startsWith(f) ? 1 : tokens.every((t) => ` ${name}`.includes(` ${t}`)) ? 2 : tokens.every((t) => hay.includes(` ${t}`)) ? 3 : 4;
        } else if (f.replace(/ /g, '').length >= 3 && real.squashed[i].includes(f.replace(/ /g, ''))) tier = 5;
        if (tier !== -1 && buckets[tier].length < limit) buckets[tier].push(e);
      });
      return buckets.flat().slice(0, limit);
    };
    const queries = ['a', 'e', 'z', '1', 'th', 'la', 'sau', 'sauvage', 'terre d', 'hermes', 'chanel n', 'lost ch', 'oud', 'x', 'q', 'no'];
    for (const q of queries) expect(searchCatalog(real, q).map((e) => `${e.name}|${e.brand}|${e.year}`), q).toEqual(scan(q).map((e) => `${e.name}|${e.brand}|${e.year}`));
  });

  it('is fast enough to run on every keystroke', () => {
    // Median of 9 runs per query after a warm-up, so a busy machine (the whole suite runs in
    // parallel) can't fail it with one slow run. Measured alone on a laptop: median query
    // ~0.2 ms, slowest ~2.7 ms; the budget is one 16 ms frame.
    const queries = ['a', 'e', 'th', 'sau', 'terre d', 'hermes', 'zzzzzz', 'chanel n', 'maison francis k', 'lost ch'];
    for (let i = 0; i < 3; i++) for (const q of queries) searchCatalog(real, q);
    const medians = queries.map((q) => {
      const times: number[] = [];
      for (let i = 0; i < 9; i++) {
        const start = performance.now();
        searchCatalog(real, q);
        times.push(performance.now() - start);
      }
      return times.sort((a, b) => a - b)[4];
    });
    expect(Math.max(...medians)).toBeLessThan(16);
  });
});
