// The Fragrantica long tail: build (scripts/lib/fragrantica-longtail.ts) and decoder. Fixtures are fictional.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { encodeLongTail, readLongTail } from '../../scripts/lib/fragrantica-longtail';
import { readTableRows } from '../../scripts/lib/fragrantica-table';
import { parseCsv } from '../../scripts/lib/parfumo';
import fixtureFile from './__fixtures__/longtail-fixture.json';
import {
  decodeLongTail,
  entryFromTail,
  loadLongTail,
  resetLongTail,
  searchTail,
  tailRowForBottle,
  tailSlugRule,
  tailUrl,
  type LongTailFile,
} from './longtail';

const fixture = (name: string) => new URL(`./__fixtures__/${name}`, import.meta.url);
const lt = decodeLongTail(fixtureFile as LongTailFile);
const rowOf = (id: number) => lt.byId.get(id)!;

describe('readLongTail', () => {
  const csv = parseCsv(readFileSync(fixture('fragrantica-table-sample.csv'), 'utf8'));
  const tableIds = new Set(readTableRows(csv, 20).rows.map((r) => r.id));
  const { rows, stats } = readLongTail(csv, tableIds);

  it('keeps exactly the readable rows the table leaves out', () => {
    // 700005: 19 votes; 700008: no voted notes. 700006 has a bad slug, 700007 a bad weight.
    expect(rows.map((r) => r.id)).toEqual([700005, 700008]);
    expect(stats).toMatchObject({ candidates: 4, badSlug: 1, malformed: 1, kept: 2 });
  });

  it('stores what a bottle stores: names only, mapped notes and accords', () => {
    const r = rows.find((x) => x.id === 700005)!;
    expect(r).toMatchObject({ name: "Café d'Or", brand: 'Haus Muster', year: 2019, gender: 2, votes: 19 });
    expect(r.notes).toEqual([['bergamot'], ['rose'], ['oud', 'musk'], []]);
    expect(r.accords).toEqual(['woody', 'oriental']); // musky has no catalog accord
    expect(r.perfumers).toEqual(['A. Fixture', 'B. Muster']);
  });

  it('skips products that are not perfume and drops supplier companies', () => {
    const header = csv[0];
    const make = (id: number, name: string, perfumers = '') => {
      const r = [...csv.find((x) => x[0] === '700005')!];
      r[header.indexOf('id')] = String(id);
      r[header.indexOf('name')] = name;
      r[header.indexOf('slug')] = `Haus-Muster/X-${id}`;
      r[header.indexOf('perfumers')] = perfumers;
      return r;
    };
    const bare = make(3, 'Nothing Known');
    for (const c of ['year', 'notes_top', 'notes_middle', 'notes_base', 'notes_flat']) bare[header.indexOf(c)] = '';
    const yearOnly = [...bare];
    yearOnly[header.indexOf('id')] = '4';
    yearOnly[header.indexOf('year')] = '2026';
    const out = readLongTail([header, make(1, 'Velvet Body Mist'), make(2, 'Velvet Eau de Parfum', 'Givaudan|C. Nose'), bare, yearOnly], new Set());
    expect(out.stats).toMatchObject({ notFragrance: 1, empty: 1, kept: 2 });
    expect(out.rows.map((r) => r.id)).toEqual([2, 4]); // a year alone is enough
    out.rows.pop();
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]).toMatchObject({ name: 'Velvet', conc: 1, perfumers: ['C. Nose'] });
  });

  it('encodes deterministically and round-trips through the decoder', () => {
    const a = JSON.stringify(encodeLongTail(rows, { generated: 'd', tableMinVotes: 20 }));
    expect(JSON.stringify(encodeLongTail([...rows].reverse().sort((x, y) => x.id - y.id), { generated: 'd', tableMinVotes: 20 }))).toBe(a);
    const back = decodeLongTail(JSON.parse(a));
    const e = entryFromTail(back, back.byId.get(700005)!);
    expect(e).toMatchObject({ name: "Café d'Or", top: ['bergamot'], base: ['oud', 'musk'], fid: 700005, source: 'fragrantica' });
    expect(tailUrl(back, back.byId.get(700005)!)).toBe('https://www.fragrantica.com/perfume/Haus-Muster/Cafe-d-Or-2-700005.html');
  });
});

describe('decodeLongTail', () => {
  it('decodes the fixture', () => {
    expect(lt.size).toBe(6);
    expect([...lt.id]).toEqual([900100, 900101, 900102, 900103, 900104, 900105]);
  });

  it('rejects files whose columns disagree', () => {
    expect(() => decodeLongTail({ ...(fixtureFile as LongTailFile), year: [] })).toThrow();
    expect(() => decodeLongTail({ ...(fixtureFile as LongTailFile), version: 2 } as unknown as LongTailFile)).toThrow();
  });

  it('builds entries the Add form can use', () => {
    expect(entryFromTail(lt, rowOf(900101))).toMatchObject({
      name: 'Night Garden', concentration: 'EDP', year: 2026, top: ['bergamot'], heart: ['rose', 'jasmine'], base: ['vanilla'],
      accords: ['floral'], fid: 900101, source: 'fragrantica',
    });
    const flat = entryFromTail(lt, rowOf(900100));
    expect(flat).toMatchObject({ flat: ['fig', 'cedar'], top: [], perfumers: ['A. Fixture'] });
    expect(entryFromTail(lt, rowOf(900102))).toMatchObject({ year: null, concentration: null });
  });

  it('rebuilds URLs, with slug and brand exceptions', () => {
    expect(tailSlugRule('Night Garden', 1)).toBe('Night-Garden-Eau-de-Parfum');
    expect(tailUrl(lt, rowOf(900101))).toBe('https://www.fragrantica.com/perfume/Maison-Exemple/Night-Garden-Eau-de-Parfum-900101.html');
    expect(tailUrl(lt, rowOf(900102))).toBe('https://www.fragrantica.com/perfume/Haus-Muster/Ombre-Neuve-Edition-1-900102.html');
    expect(tailUrl(lt, rowOf(900104))).toBe('https://www.fragrantica.com/perfume/Editions-Temoin/Cafe-Lune-900104.html');
    expect(tailUrl(lt, rowOf(900105))).toBe('https://www.fragrantica.com/perfume/Casa-Prueba-Parfums/Garden-Study-900105.html');
  });
});

describe('searchTail', () => {
  const names = (q: string) => searchTail(lt, q).map((h) => lt.id[h.row]);

  it('ranks like the table: exact, prefix, word starts, brand words, substring', () => {
    expect(names('late supper')).toEqual([900100]);
    expect(names('garden')).toEqual([900105, 900101]); // word start in both; 900105 is the name prefix
    expect(names('cafe')).toEqual([900104]); // accents folded
    expect(names('exemple')).toEqual([900100, 900101]); // brand words, most votes first
    expect(names('arden')).toEqual([900101, 900105]); // substring, most votes first
    expect(names('ombre neuve')).toEqual([900103, 900102]);
    expect(names('nothing like it')).toEqual([]);
    expect(names(' ')).toEqual([]);
  });

  it('honours the limit and skip', () => {
    expect(searchTail(lt, 'e', 2)).toHaveLength(2);
    expect(searchTail(lt, 'garden', 8, (r) => lt.id[r] === 900105).map((h) => lt.id[h.row])).toEqual([900101]);
  });
});

describe('tailRowForBottle', () => {
  const bottle = (name: string, house: string, concentration: 'EDT' | 'EDP' | null = null, release_year: number | null = null) => ({ name, house, concentration, release_year });

  it('finds a bottle saved from a long-tail row', () => {
    const e = entryFromTail(lt, rowOf(900101));
    expect(tailRowForBottle(lt, bottle(e.name, e.brand, e.concentration as 'EDP', e.year))).toBe(rowOf(900101));
    expect(tailRowForBottle(lt, bottle('Late Supper', 'maison exemple'))).toBe(rowOf(900100));
    expect(tailRowForBottle(lt, bottle('Night Garden Eau de Parfum', 'Maison Exemple'))).toBe(rowOf(900101));
  });

  it('needs concentration or year to tell same-named rows apart', () => {
    expect(tailRowForBottle(lt, bottle('Ombre Neuve', 'Haus Muster'))).toBeNull();
    expect(tailRowForBottle(lt, bottle('Ombre Neuve', 'Haus Muster', 'EDT'))).toBe(rowOf(900103));
    expect(tailRowForBottle(lt, bottle('Ombre Neuve', 'Haus Muster', null, 2025))).toBe(rowOf(900103));
    expect(tailRowForBottle(lt, bottle('Unknown', 'Haus Muster'))).toBeNull();
  });
});

describe('loadLongTail', () => {
  it('fetches once, shares, and retries after a failure', async () => {
    resetLongTail();
    let calls = 0;
    const failing = (async () => {
      calls++;
      return new Response('', { status: 500 });
    }) as typeof fetch;
    await expect(loadLongTail(failing, 'longtail-x.json')).rejects.toThrow();
    const ok = (async (url: string) => {
      calls++;
      expect(url).toBe('/catalog/longtail-x.json');
      return new Response(JSON.stringify(fixtureFile));
    }) as unknown as typeof fetch;
    const [a, b] = await Promise.all([loadLongTail(ok, 'longtail-x.json'), loadLongTail(ok, 'longtail-x.json')]);
    expect(a).toBe(b);
    expect(a.size).toBe(6);
    expect(calls).toBe(2);
    resetLongTail();
    await expect(loadLongTail(ok, null)).rejects.toThrow();
    resetLongTail();
  });
});
