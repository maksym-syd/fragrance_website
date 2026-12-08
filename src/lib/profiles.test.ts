import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeCatalog, type CatalogFile } from './catalog';
import type { ProfileCompositionFile, ProfileCoreFile } from './fragrantica-format';
import {
  decodeProfiles, entryForBottle, entryForFid, entryFromRow, loadProfiles, peekProfiles, profileAt, profileById, profileFor,
  resetProfiles, rowForBottle, slugAt, slugRule, splitConcentration,
} from './profiles';

const read = <T,>(name: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8')) as T;
const core = read<ProfileCoreFile>('table-core-fixture.json');
const comp = read<ProfileCompositionFile>('table-composition-fixture.json');
const catalog = decodeCatalog(read<CatalogFile>('catalog-fixture.json'));
const profiles = decodeProfiles(core, comp);
const t = profiles.table;
const bottle = (name: string, house: string, over: Partial<{ concentration: 'EDT' | 'EDP' | null; release_year: number | null }> = {}) => ({
  name, house, concentration: null, release_year: null, ...over,
});

describe('catalog v2', () => {
  it('decodes fid, source and flat notes', () => {
    expect(catalog.entries).toHaveLength(24);
    expect(catalog.entries.filter((e) => e.source === 'fragrantica').map((e) => e.name).sort()).toEqual(['Black Crown', 'Black Temple']);
    expect(catalog.entries.find((e) => e.name === 'Plain Water')).toMatchObject({ fid: null, source: 'parfumo' });
    expect(catalog.entries.find((e) => e.fid === 900037)!.flat).toEqual(['cambodian oud']);
  });

  it('indexes linked entries by fid, most popular first', () => {
    expect(catalog.byFid.get(900004)!.map((e) => e.concentration)).toEqual(['EDT', 'EDP']);
    expect(catalog.byFid.has(0)).toBe(false);
  });

  it('still reads v1 files: everything Parfumo and unlinked', () => {
    const v1: CatalogFile = {
      version: 1, generated: 'x', brands: ['B'], notes: ['rose'], accords: [], perfumers: [],
      name: ['N'], brand: [0], year: [0], conc: [-1], pop: [1], acc: [[]], top: [[0]], heart: [[]], base: [[]], perf: [[]],
    };
    expect(decodeCatalog(v1).entries[0]).toMatchObject({ fid: null, source: 'parfumo', top: ['rose'] });
    expect(decodeCatalog(v1).byFid.size).toBe(0);
  });
});

describe('decodeProfiles', () => {
  it('decodes the columns into typed arrays, ids ascending', () => {
    expect(t.size).toBe(32);
    expect(t.id).toBeInstanceOf(Int32Array);
    expect([...t.id]).toEqual([...t.id].sort((a, b) => a - b));
    expect(profiles.byId.get(t.id[5])).toBe(5);
    expect(t.noteStart[t.size]).toBe(t.noteId.length);
  });

  it('materialises a row with every field', () => {
    const p = profileById(profiles, 900004)!;
    expect(p).toMatchObject({ id: 900004, name: 'Café Atlas', brand: 'Maison Exemple', year: 2021, gender: 'u', rating: 3.38 });
    expect(p.url).toBe('https://www.fragrantica.com/perfume/Maison-Exemple/Cafe-Atlas-900004.html');
    expect(p.notes[0]).toEqual(['Cambodian Oud', 93, 'b']);
    expect(p.accords[0]).toEqual(['oud', 100]);
    expect(p.similar.map((s) => s[0])).toEqual([900009, 900028, 900012]);
    expect(p.communityGender!.length).toBe(5);
    expect(p.seasons!.length).toBe(4);
    expect(p.longevity).toBeGreaterThan(1);
  });

  it('reports missing aggregates as null', () => {
    const p = profileById(profiles, 900016)!;
    expect(p).toMatchObject({ people: 0, longevity: null, sillage: null, priceValue: null, communityGender: null, seasons: null, day: null });
    expect(profileById(profiles, 900022)!.gender).toBeNull();
    expect(profileById(profiles, 1)).toBeNull();
  });

  it('builds slugs from names, with listed exceptions', () => {
    expect(slugRule("Café d'Or N°5")).toBe('Cafe-d-Or-N-5');
    expect(slugAt(t, profiles.byId.get(900040)!)).toBe('Haus-Muster/Black-Crown-Haus-Edition');
  });

  it('only links similar perfumes that are rows of the table', () => {
    for (let r = 0; r < t.size; r++) for (const [fid] of profileAt(t, r).similar) expect(profiles.byId.has(fid)).toBe(true);
  });

  it('rejects unknown formats and mismatched shards', () => {
    expect(() => decodeProfiles({ ...core, version: 2 } as unknown as ProfileCoreFile, comp)).toThrow('Unknown profile table format');
    expect(() => decodeProfiles(core, { ...comp, size: 3 })).toThrow('shards disagree');
  });
});

describe('splitConcentration', () => {
  it.each([
    ['Sauvage Eau de Parfum', 'Sauvage', 'EDP'],
    ['Sauvage Parfum', 'Sauvage', 'Parfum'],
    ['Sauvage EDT', 'Sauvage', 'EDT'],
    ['Black Phantom Extrait de Parfum', 'Black Phantom', 'Extrait'],
    ['Lolita Lempicka Le Parfum', 'Lolita Lempicka Le Parfum', null],
    ['La Vie Est Belle Eau de Parfum Intense', 'La Vie Est Belle Eau de Parfum Intense', null],
    ['Eau de Parfum', 'Eau de Parfum', null],
    ['Sauvage Elixir', 'Sauvage Elixir', null],
  ])('%s', (input, name, concentration) => {
    expect(splitConcentration(input)).toEqual({ name, concentration });
  });
});

describe('bottle → row', () => {
  it('resolves through the catalog', () => {
    expect(entryForBottle(catalog, bottle('rouge mirage', 'CASA PRUEBA'))?.fid).toBe(900001);
    expect(rowForBottle(catalog, profiles, bottle('Rouge Mirage', 'Casa Prueba'))).toBe(profiles.byId.get(900001));
    expect(profileFor(entryForBottle(catalog, bottle('Rouge Mirage', 'Casa Prueba')), profiles)?.id).toBe(900001);
  });

  it('uses concentration, then year, to pick between rows of one name', () => {
    expect(entryForBottle(catalog, bottle('Café Atlas', 'Maison Exemple', { concentration: 'EDP' }))?.concentration).toBe('EDP');
    expect(entryForBottle(catalog, bottle('Café Atlas', 'Maison Exemple'))).toBeNull();
  });

  it('falls back to the table for perfumes the catalog lacks', () => {
    // Amber Orbit EDP is only in the table, under "Amber Orbit Eau de Parfum".
    const r = rowForBottle(catalog, profiles, bottle('Amber Orbit', 'Atelier Fixture', { concentration: 'EDP' }));
    expect(r).toBe(profiles.byId.get(900041));
    expect(rowForBottle(null, profiles, bottle('Velvet Garden', 'Casa Prueba'))).toBe(profiles.byId.get(900034));
    // Same name and house: Black Crown exists at two houses, Rouge Mirage Intense is a flanker.
    expect(rowForBottle(null, profiles, bottle('Black Crown', 'Haus Muster'))).toBe(profiles.byId.get(900040));
    expect(rowForBottle(null, profiles, bottle('Rouge Mirage Intense', 'Casa Prueba'))).toBe(profiles.byId.get(900042));
  });

  it('picks the flagship page when no concentration is given and the name has several', () => {
    // "Amber Orbit" and "Amber Orbit Eau de Parfum": the bare name means the flagship page.
    expect(rowForBottle(null, profiles, bottle('Amber Orbit', 'Atelier Fixture'))).toBe(profiles.byId.get(900002));
    expect(rowForBottle(null, profiles, bottle('Amber Orbit', 'Atelier Fixture', { concentration: 'EDP' }))).toBe(profiles.byId.get(900041));
  });

  it('is null for unknown or unlinked bottles', () => {
    expect(rowForBottle(catalog, profiles, bottle('Nope', 'Casa Prueba'))).toBeNull();
    expect(rowForBottle(catalog, profiles, bottle('Plain Water', 'Casa Prueba'))).toBeNull();
  });
});

describe('entryForFid / entryFromRow', () => {
  it('prefers the catalog entry', () => {
    expect(entryForFid(catalog, 900004, profiles)).toBe(catalog.byFid.get(900004)![0]);
  });

  it('turns a table-only row into an addable entry that resolves back to it', () => {
    const e = entryForFid(catalog, 900041, profiles)!;
    expect(e).toMatchObject({ name: 'Amber Orbit', brand: 'Atelier Fixture', concentration: 'EDP', fid: 900041, source: 'fragrantica' });
    expect(e.heart).toEqual(['bergamot']);
    expect(e.base).toEqual(['vanilla']);
    const saved = { name: e.name, house: e.brand, concentration: e.concentration, release_year: e.year };
    expect(rowForBottle(catalog, profiles, saved)).toBe(profiles.byId.get(900041));
  });

  it('is null without the table or for unknown ids', () => {
    expect(entryForFid(catalog, 900041)).toBeNull();
    expect(entryForFid(catalog, 1, profiles)).toBeNull();
    expect(entryFromRow(t, profiles.byId.get(900037)!).flat).toEqual(['cambodian oud']);
  });

  it('stores note names the Parfumo way where they clearly match (note-map.ts)', () => {
    const e = entryFromRow(t, profiles.byId.get(900012)!);
    expect(e.base).toEqual(['bergamot', 'oud', 'vanilla']);
    expect(e.heart).toEqual(['cambodian oud']);
  });
});

describe('loadProfiles', () => {
  beforeEach(resetProfiles);
  const files = { core: 'table-core-x.json', composition: 'table-composition-x.json' };
  const ok = () =>
    vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('core') ? core : comp), { status: 200 })) as unknown as typeof fetch;

  it('rejects before a table is built, without caching the failure', async () => {
    await expect(loadProfiles(ok(), null)).rejects.toThrow('No profile table built yet');
    await expect(loadProfiles(ok(), files)).resolves.toBeTruthy();
  });

  it('fetches both shards once and shares', async () => {
    const fetcher = ok();
    const [a, b] = await Promise.all([loadProfiles(fetcher, files), loadProfiles(fetcher, files)]);
    expect(a).toBe(b);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher).toHaveBeenCalledWith('/catalog/table-core-x.json');
    expect(fetcher).toHaveBeenCalledWith('/catalog/table-composition-x.json');
    expect(peekProfiles()).toBe(a);
  });

  it('does not cache a failed fetch', async () => {
    const bad = vi.fn(async () => new Response('', { status: 500 })) as unknown as typeof fetch;
    await expect(loadProfiles(bad, files)).rejects.toThrow('500');
    await expect(loadProfiles(ok(), files)).resolves.toBeTruthy();
  });
});

describe('the shipped perfume table', () => {
  // Imported lazily so the fixture tests above don't depend on a build having run.
  it('decodes, stays in budget and covers the catalog', async () => {
    const { PROFILE_FILES } = await import('./profiles-manifest');
    const { CATALOG_FILE } = await import('./catalog-manifest');
    const { ACCORD_MAP } = await import('./accord-map');
    const { gzipSync } = await import('node:zlib');
    expect(PROFILE_FILES).not.toBeNull();
    const file = (name: string) => readFileSync(new URL(`../../public/catalog/${name}`, import.meta.url));
    const coreBody = file(PROFILE_FILES!.core);
    const compBody = file(PROFILE_FILES!.composition);
    expect(gzipSync(coreBody).length + gzipSync(compBody).length).toBeLessThan(4_300_000);
    const p = decodeProfiles(JSON.parse(coreBody.toString()), JSON.parse(compBody.toString()));
    expect(p.table.size).toBeGreaterThan(50_000);
    expect(p.table.minVotes).toBe(20);

    const aventus = [...p.byId.keys()].map((id) => profileById(p, id)!).find((x) => x.name === 'Aventus' && x.brand === 'Creed')!;
    expect(aventus.url).toMatch(/^https:\/\/www\.fragrantica\.com\/perfume\/Creed\/Aventus-\d+\.html$/);
    expect(aventus.notes.length).toBeGreaterThan(5);
    expect(aventus.similar.length).toBeGreaterThan(0);

    // Every Fragrantica accord has a reviewed mapping entry (null counts: reviewed and dropped).
    expect(p.table.accords.filter((a) => !(a in ACCORD_MAP))).toEqual([]);

    // Every Fragrantica-only catalog entry has its table row; a bottle saved from one resolves back.
    const real = decodeCatalog(JSON.parse(file(CATALOG_FILE).toString()) as CatalogFile);
    const only = real.entries.filter((e) => e.source === 'fragrantica');
    expect(only.filter((e) => !p.byId.has(e.fid!))).toEqual([]);
    const misses = only.filter((e) => rowForBottle(real, p, { name: e.name, house: e.brand, concentration: e.concentration, release_year: e.year }) !== p.byId.get(e.fid!));
    expect(misses.length / only.length).toBeLessThan(0.01);
  });
});
