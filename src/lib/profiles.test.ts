import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeCatalog, type CatalogFile } from './catalog';
import type { ProfilesFile } from './fragrantica-format';
import {
  decodeProfiles, entryForBottle, entryForFid, fragranticaUrl, loadProfiles, peekProfiles, profileFor, profileForBottle, resetProfiles,
} from './profiles';

const read = <T,>(name: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8')) as T;
const catalogFile = read<CatalogFile>('catalog-fixture.json');
const profilesFile = read<ProfilesFile>('profiles-fixture.json');
const catalog = decodeCatalog(catalogFile);
const profiles = decodeProfiles(profilesFile);
const bottle = (name: string, house: string, over: Partial<{ concentration: 'EDT' | 'EDP' | null; release_year: number | null }> = {}) => ({
  name, house, concentration: null, release_year: null, ...over,
});

describe('catalog v2', () => {
  it('decodes fid, source and flat notes', () => {
    expect(catalog.entries).toHaveLength(24);
    expect(catalog.entries.filter((e) => e.source === 'fragrantica').map((e) => e.name).sort()).toEqual(['Black Crown', 'Black Temple']);
    const plain = catalog.entries.find((e) => e.name === 'Plain Water')!;
    expect(plain).toMatchObject({ fid: null, source: 'parfumo' });
    const temple = catalog.entries.find((e) => e.fid === 900037)!;
    expect(temple.flat).toEqual(['cambodian oud']);
  });

  it('indexes linked entries by fid, most popular first', () => {
    const atlas = catalog.byFid.get(900004)!;
    expect(atlas.map((e) => e.concentration)).toEqual(['EDT', 'EDP']);
    expect(catalog.byFid.has(0)).toBe(false);
    expect(entryForFid(catalog, 900004)?.concentration).toBe('EDT');
    expect(entryForFid(catalog, 123)).toBeNull();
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
  it('decodes notes, accords, rating and gender', () => {
    expect(profiles.byId.size).toBe(22);
    const p = profiles.byId.get(900004)!;
    expect(p.notes[0]).toEqual(['Cambodian Oud', 93, 'b']);
    expect(p.notes.map((n) => n[1])).toEqual([...p.notes.map((n) => n[1])].sort((a, b) => b - a));
    expect(p.accords[0][0]).toBe('oud');
    expect(p.rating).toBe(3.38);
    expect(p.gender).toBe('u');
    expect(fragranticaUrl(p)).toBe('https://www.fragrantica.com/perfume/Maison-Exemple/Cafe-Atlas-900004.html');
  });

  it('only links similar perfumes that have a profile', () => {
    const links = [...profiles.byId.values()].flatMap((p) => p.similar);
    expect(links.length).toBeGreaterThan(0);
    for (const [fid, up, down] of links) {
      expect(profiles.byId.has(fid)).toBe(true);
      expect(up).toBeGreaterThanOrEqual(profilesFile.similarMinUp);
      expect(up).toBeGreaterThanOrEqual(profilesFile.similarMinRatio * down);
    }
  });

  it('rejects unknown formats', () => {
    expect(() => decodeProfiles({ version: 2 } as unknown as ProfilesFile)).toThrow('Unknown profiles format');
  });
});

describe('bottle → entry → profile', () => {
  it('resolves by exact name and house', () => {
    const e = entryForBottle(catalog, bottle('rouge mirage', 'CASA PRUEBA'));
    expect(e?.fid).toBe(900001);
    expect(profileForBottle(catalog, profiles, bottle('Rouge Mirage', 'Casa Prueba'))?.id).toBe(900001);
  });

  it('uses concentration to pick between rows of one name', () => {
    expect(entryForBottle(catalog, bottle('Café Atlas', 'Maison Exemple', { concentration: 'EDP' }))?.concentration).toBe('EDP');
    expect(entryForBottle(catalog, bottle('Café Atlas', 'Maison Exemple'))).toBeNull();
  });

  it('falls back to null for unknown or unlinked bottles', () => {
    expect(entryForBottle(catalog, bottle('Nope', 'Casa Prueba'))).toBeNull();
    const plain = entryForBottle(catalog, bottle('Plain Water', 'Casa Prueba'));
    expect(plain?.source).toBe('parfumo');
    expect(profileFor(plain, profiles)).toBeNull();
  });

  it('finds Fragrantica-only entries like any other', () => {
    expect(profileForBottle(catalog, profiles, bottle('Black Temple', 'Atelier Fixture', { concentration: 'EDP' }))?.similar).toEqual([[900005, 33, 4]]);
  });
});

describe('loadProfiles', () => {
  beforeEach(resetProfiles);
  const ok = () => vi.fn(async () => new Response(JSON.stringify(profilesFile), { status: 200 })) as unknown as typeof fetch;

  it('rejects before a file is built, without caching the failure', async () => {
    await expect(loadProfiles(ok(), null)).rejects.toThrow('No profiles file built yet');
    await expect(loadProfiles(ok(), 'profiles-x.json')).resolves.toBeTruthy();
  });

  it('fetches once and shares', async () => {
    const fetcher = ok();
    const [a, b] = await Promise.all([loadProfiles(fetcher, 'profiles-x.json'), loadProfiles(fetcher, 'profiles-x.json')]);
    expect(a).toBe(b);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith('/catalog/profiles-x.json');
    expect(peekProfiles()).toBe(a);
  });

  it('does not cache a failed fetch', async () => {
    const bad = vi.fn(async () => new Response('', { status: 500 })) as unknown as typeof fetch;
    await expect(loadProfiles(bad, 'profiles-x.json')).rejects.toThrow('500');
    await expect(loadProfiles(ok(), 'profiles-x.json')).resolves.toBeTruthy();
  });
});
