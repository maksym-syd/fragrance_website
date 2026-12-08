// The catalog + Fragrantica table build (scripts/lib/link.ts, fragrantica-table.ts,
// fragrantica-catalog.ts) and the accord mapping. Fixtures are fictional.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { encodeTable, readSimilar, readTableRows, SAFE_SLUG, type TableRow } from '../../scripts/lib/fragrantica-table';
import { fragranticaOnlyRows, popScale } from '../../scripts/lib/fragrantica-catalog';
import { cleanWords, HOUSE_LINKS, HOUSE_LINKS_REJECTED, linkCatalog, linkKey, mapHouses, ratio, type LinkSource, type LinkTarget } from '../../scripts/lib/link';
import { encodeCatalog, type SourceRow } from '../../scripts/lib/parfumo';
import { ACCORD_MAP, MAX_BOTTLE_ACCORDS, PARFUMO_ACCORDS, toParfumoAccords } from './accord-map';
import { decodeCatalog } from './catalog';
import { decodeProfiles, profileById, slugAt } from './profiles';

const fixture = (name: string) => new URL(`./__fixtures__/${name}`, import.meta.url);
const csv = readFileSync(fixture('fragrantica-table-sample.csv'), 'utf8');

describe('readTableRows', () => {
  const { rows, targets, stats } = readTableRows(csv, 20);
  const byId = new Map(rows.map((r) => [r.id, r]));

  it('keeps valid rows and counts the rest', () => {
    expect(rows.map((r) => r.id)).toEqual([700001, 700002, 700003, 700004, 700009]);
    expect(stats).toMatchObject({ rows: 10, badSlug: 1, belowVotes: 1, unvoted: 1, malformed: 2, kept: 5 });
  });

  it('offers every readable row as a link target, whatever its votes', () => {
    expect(targets.map((t) => t.id)).toContain(700005);
    expect(targets.find((t) => t.id === 700005)!.name).toBe("Café d'Or"); // control character gone
  });

  it('cleans and orders fields', () => {
    const r = byId.get(700001)!;
    expect(r.notes[0]).toEqual(['Agarwood (Oud)', 100, 2]);
    expect(r.notes.map(([, w]) => w)).toEqual([100, 70, 40, 30]);
    expect(r).toMatchObject({ rating: 410, longevity: 350, sillage: 250, gender: 2, collection: 'Atlas', perfumers: ['A. Fixture', 'B. Muster'] });
    expect(byId.get(700002)!.accords).toEqual([['amber', 100], ['white floral', 55], ['vanilla', 40]]);
    expect(byId.get(700003)).toMatchObject({ longevity: 0, people: 0, day: 0, night: 0 });
  });

  it('only accepts Brand/Name slugs that are safe in a URL path', () => {
    for (const ok of ['Creed/Aventus', 'Dior/J-adore-L-Or-2017', 'D-G/N-5-(Vintage)']) expect(SAFE_SLUG.test(ok)).toBe(true);
    for (const bad of ['Creed/', '/Aventus', 'Creed/Aven tus', 'Creed/A?x=1', 'Creed/A#b', 'a/b/c', 'Creed/"x"']) expect(SAFE_SLUG.test(bad)).toBe(false);
  });
});

describe('readSimilar + encodeTable', () => {
  const { rows } = readTableRows(csv, 20);
  const keep = new Set(rows.map((r) => r.id));

  it('filters "reminds me of" to table rows with enough votes, strongest first', async () => {
    const sim = await readSimilar(fileURLToPath(fixture('fragrantica-table-sample.jsonl')), keep, { minUp: 5, minRatio: 1, max: 10 });
    // 700004 has fewer up than down votes, 700005 isn't in the table, 700001 is itself,
    // 999999 is unknown, 700003 has too few up votes.
    expect(sim.get(700001)).toEqual([[700002, 120, 10], [700009, 30, 5]]);
    expect(sim.get(700004)).toEqual([[700001, 60, 3]]);
    expect(sim.get(700001)!.length).toBeLessThanOrEqual(10);
    const capped = await readSimilar(fileURLToPath(fixture('fragrantica-table-sample.jsonl')), keep, { minUp: 5, minRatio: 1, max: 1 });
    expect(capped.get(700001)).toEqual([[700002, 120, 10]]);
  });

  it('round-trips through decodeProfiles', async () => {
    const sim = await readSimilar(fileURLToPath(fixture('fragrantica-table-sample.jsonl')), keep);
    const { core, comp } = encodeTable(rows, sim, { generated: '2026-09-20', minVotes: 20, similar: { minUp: 5, minRatio: 1, max: 10 } });
    const p = decodeProfiles(JSON.parse(JSON.stringify(core)), JSON.parse(JSON.stringify(comp)));
    for (const r of rows) expect(slugAt(p.table, p.byId.get(r.id)!)).toBe(r.slug);
    expect(core.slugFix.map(([row]) => p.table.id[row])).toEqual([700009]); // "N°5" vs "N05"
    const a = profileById(p, 700001)!;
    expect(a).toMatchObject({ name: 'Smoke Atlas', brand: 'Casa Prueba', year: 2010, collection: 'Atlas', gender: 'u', rating: 4.1, longevity: 3.5, day: 30 });
    expect(a.communityGender).toEqual([10, 10, 60, 10, 10]);
    expect(a.seasons).toEqual([40, 20, 10, 30]);
    expect(a.similar).toEqual([[700002, 120, 10], [700009, 30, 5]]);
    expect(a.notes[0]).toEqual(['Agarwood (Oud)', 100, 'b']);
    const c = profileById(p, 700003)!;
    expect(c).toMatchObject({ longevity: null, communityGender: null, seasons: null, day: null });
    expect(profileById(p, 700002)!.notes.map(([, , pos]) => pos)).toEqual(['f', 'f']);
  });

  it('is deterministic', () => {
    const one = JSON.stringify(encodeTable(rows, new Map(), { generated: 'x', minVotes: 20, similar: { minUp: 5, minRatio: 1, max: 10 } }));
    const two = JSON.stringify(encodeTable([...rows].reverse().sort((a, b) => a.id - b.id), new Map(), { generated: 'x', minVotes: 20, similar: { minUp: 5, minRatio: 1, max: 10 } }));
    expect(one).toBe(two);
  });
});

describe('accord mapping', () => {
  it('maps only to catalog accords', () => {
    for (const v of Object.values(ACCORD_MAP)) if (v) expect(PARFUMO_ACCORDS).toContain(v);
  });

  it('keeps strength order, merges duplicates, drops the unmappable, caps at five', () => {
    expect(toParfumoAccords(['rose', 'Champagne', 'musky', 'woody', 'leather', 'smoky', 'amber'])).toEqual(['floral', 'woody', 'leathery', 'smoky', 'oriental']);
    expect(toParfumoAccords(['white floral', 'rose', 'iris', 'fresh spicy', 'warm spicy'])).toEqual(['floral', 'spicy']);
    expect(toParfumoAccords(['made up', 'musky'])).toEqual([]);
    expect(toParfumoAccords(['woody', 'sweet', 'citrus', 'fruity', 'green', 'aquatic', 'earthy']).length).toBe(MAX_BOTTLE_ACCORDS);
  });
});

describe('link helpers', () => {
  it('ratio() is difflib.SequenceMatcher.ratio()', () => {
    expect(ratio('abcd', 'bcde')).toBeCloseTo(0.75);
    expect(ratio('patchoulight', 'patchoulilight')).toBeCloseTo(0.9230769);
    expect(ratio('million', '1million')).toBeCloseTo(0.9333333);
    expect(ratio('aoudrosespetals', 'aoudrosepetals')).toBeCloseTo(0.9655172);
    expect(ratio('', '')).toBe(1);
    expect(ratio('abc', '')).toBe(0);
  });

  it('cleanWords drops house, year tags and concentration, folds gender', () => {
    expect(cleanWords('K by Dolce & Gabbana Eau de Parfum', 'dolce and gabbana')).toEqual(['k']);
    expect(cleanWords('Dolce&Gabbana pour Homme (1994)', 'dolce and gabbana')).toEqual(['m']);
    expect(cleanWords('Ambassador for Men', 'gisada')).toEqual(['ambassador', 'm']);
    expect(cleanWords('Ciel Pour Femme', 'amouage')).toEqual(['ciel', 'f']);
  });

  it('maps houses: same name, generic words, the reviewed table, never a rejected one', () => {
    const m = mapHouses(['Paco Rabanne', 'Kayali', 'Hermès', 'River Island', 'Nobody'], ['Rabanne', 'Kayali Fragrances', 'Hermès', 'Mith']);
    expect(m.get('paco rabanne')).toEqual(['rabanne']);
    expect(m.get('kayali')).toEqual(['kayali fragrances']);
    expect(m.get('hermes')).toEqual(['hermes']);
    expect(m.get('river island')).toEqual([]);
    expect(m.get('nobody')).toEqual([]);
    for (const k of Object.keys(HOUSE_LINKS)) expect(HOUSE_LINKS_REJECTED[k]).toBeUndefined();
  });
});

describe('linkCatalog', () => {
  const T = (id: number, name: string, brand: string, year: number | null, votes = 100): LinkTarget => ({ id, name, brand, year, votes });
  const E = (name: string, brand: string, year: number | null, concentration: LinkSource['concentration'] = null): LinkSource => ({ name, brand, year, concentration });
  const targets = [
    T(1, 'Sauvage', 'Dior', 2015), T(2, 'Sauvage Eau de Parfum', 'Dior', 2018), T(3, 'Sauvage Elixir', 'Dior', 2021),
    T(4, 'Jazz Club', 'Maison Martin Margiela', 2013), T(5, 'Dior Homme', 'Dior', 2011), T(6, 'Dior Homme 2020', 'Dior', 2020),
    T(7, 'Patchoulilight', 'Hermetica', 2018), T(8, 'Persian', 'Swiss Arabian', null),
    T(9, "N°5 L'Eau Limited Edition", 'Chanel', 2024), T(10, 'Pink Chiffon', 'Bath & Body Works', 2012, 700), T(11, 'Pink Chiffon', 'Bath & Body Works', 2012, 90),
    T(12, 'Million', 'Rabanne', 2008), T(13, 'Saffron Hamra', 'Amouage', 2021), T(14, 'Saffron', 'Amouage', 2021),
  ];
  const entries = [
    E('Sauvage', 'Dior', 2015, 'EDT'), E('Sauvage', 'Dior', 2018, 'EDP'), E('Replica - Jazz Club', 'Maison Margiela', 2013),
    E('Dior Homme', 'Dior', 2020), E('Patchoulight', 'Hermetica', 2018), E('Persia', 'Swiss Arabian', null),
    E("N°5 L'Eau Limited Edition 2018", 'Chanel', 2018), E('Pink Chiffon', 'Bath & Body Works', 2012, 'EDT'),
    E('Unknown', 'Nobody', 2000), E('Million', 'Paco Rabanne', 2008), E('Saffron', 'Amouage', 2021),
  ];
  const { links, stats } = linkCatalog(entries, targets, {});
  const at = (i: number) => links[i];

  it('takes the concentration page first, the bare name otherwise', () => {
    expect(at(0)).toMatchObject({ fid: 1, stage: 'exact' });
    expect(at(1)).toMatchObject({ fid: 2, stage: 'exact' });
  });

  it('drops Parfumo line prefixes and resolves house aliases', () => {
    expect(at(2)).toMatchObject({ fid: 4, stage: 'normalised' });
    expect(at(9)).toMatchObject({ fid: 12, stage: 'exact' });
  });

  it('prefers the edition with the right year', () => {
    expect(at(3)).toMatchObject({ fid: 6, stage: 'normalised', why: 'edition by year' });
  });

  it('ships fuzzy matches only with agreeing years', () => {
    expect(at(4)).toMatchObject({ fid: 7, stage: 'fuzzy' });
    expect(at(5)).toMatchObject({ fid: null, stage: 'held', candidates: [8] });
  });

  it('never links a year-tagged edition to another year', () => {
    expect(at(6).fid).toBeNull();
  });

  it('settles duplicate pages by votes, and leaves unknown houses alone', () => {
    expect(at(7)).toMatchObject({ fid: 10 });
    expect(at(8)).toMatchObject({ fid: null, stage: 'unmatched', why: 'house not on Fragrantica' });
  });

  it('never lets a flanker take the base name', () => {
    expect(at(10)).toMatchObject({ fid: 14, stage: 'exact' });
    expect(stats.exact + stats.normalised + stats.fuzzy + stats.held + stats.ambiguous + stats.unmatched).toBe(entries.length);
  });

  it('applies overrides first, and refuses unknown ids', () => {
    const o = linkCatalog(entries, targets, { [linkKey(entries[5])]: 8, [linkKey(entries[0])]: null }).links;
    expect(o[5]).toMatchObject({ fid: 8, stage: 'override' });
    expect(o[0]).toMatchObject({ fid: null, stage: 'blocked' });
    expect(() => linkCatalog(entries, targets, { [linkKey(entries[5])]: 424242 })).toThrow(/unknown id/);
  });
});

describe('Fragrantica-only catalog rows', () => {
  const row = (over: Partial<TableRow>): TableRow => ({
    id: 1, slug: 'Tom-Ford/Lost-Cherry', name: 'Lost Cherry', brand: 'Tom Ford', year: 2018, collection: '', gender: 2, rating: 400, votes: 1000,
    longevity: 0, sillage: 0, priceValue: 0, people: 0, genderVotes: [0, 0, 0, 0, 0], seasons: [0, 0, 0, 0], day: 0, night: 0, have: 0, had: 0, want: 0,
    perfumers: ['Louise Turner', 'Givaudan'], accords: [['cherry', 100], ['sweet', 80], ['musky', 50]], notes: [['Black Cherry', 100, 0], ['Tonka Bean', 60, 2], ['Rose', 0, 3]], ...over,
  });
  const src = (over: Partial<SourceRow>): SourceRow => ({
    name: 'Ombré Leather', brand: 'Tom Ford', year: 2018, concentration: 'EDP', ratings: 50, accords: [], top: [], heart: [], base: [], perfumers: [], url: '', ...over,
  });
  const houses = new Map([['tom ford', ['tom ford']], ['paco rabanne', ['rabanne']]]);

  it('adds unlinked, voted perfumes with split concentration, mapped accords, comparable pop', () => {
    const table = [row({}), row({ id: 2, name: 'Noir Extreme Eau de Parfum', votes: 400 }), row({ id: 3, name: 'Ombré Leather Eau de Parfum' }),
      row({ id: 4, name: 'Small', votes: 99 }), row({ id: 5, name: 'Linked' }), row({ id: 6, name: 'Hair Mist', votes: 500 }),
      row({ id: 7, name: '1 Million Royal', brand: 'Rabanne' })];
    const { rows, stats } = fragranticaOnlyRows(table, [src({}), src({ name: 'X', brand: 'Paco Rabanne' })], new Set([5]), houses, 0.15, 100);
    expect(rows.map((r) => [r.name, r.brand, r.concentration])).toEqual([
      ['Lost Cherry', 'Tom Ford', null], ['Noir Extreme', 'Tom Ford', 'EDP'], ['1 Million Royal', 'Paco Rabanne', null],
    ]);
    expect(stats).toMatchObject({ linkedAlready: 1, duplicateOfCatalog: 1, added: 3 });
    expect(rows[0]).toMatchObject({ fid: 1, source: 'fragrantica', ratings: 150, perfumers: ['Louise Turner'], accords: ['fruity', 'sweet'], top: ['black cherry'], base: ['tonka bean'], flat: ['rose'] });
    // Hair mists are not perfumes (NON_FRAGRANCE_NAME), and 99 votes is below the floor.
    expect(rows.find((r) => r.name === 'Hair Mist' || r.name === 'Small')).toBeUndefined();
  });

  it('scales popularity by the median ratio over linked pairs', () => {
    const rows = [src({ ratings: 10 }), src({ ratings: 30 }), src({ ratings: 100 }), src({ ratings: null })];
    const links = [1, 2, 3, 4].map((fid) => ({ fid, stage: 'exact' as const, why: '', candidates: [] }));
    expect(popScale(rows, links, new Map([[1, 100], [2, 100], [3, 200], [4, 100]]))).toBe(0.3);
  });

  it('round-trips through encodeCatalog as v2', () => {
    const c = decodeCatalog(encodeCatalog([src({ fid: 42 }), { ...src({ name: 'Only' }), source: 'fragrantica', fid: 7, flat: ['rose'] }], 'x'));
    expect(c.entries.map((e) => [e.name, e.fid, e.source, e.flat])).toEqual([
      ['Ombré Leather', 42, 'parfumo', undefined], ['Only', 7, 'fragrantica', ['rose']],
    ]);
  });
});
