import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { entryForRow, parseFid, prefillFor, resolvePrefill, rowKey, searchTable, sizeLabel, votesLabel } from './addflow';
import { decodeCatalog, type CatalogFile } from './catalog';
import { applyEntry, draftToFragrance, EMPTY_DRAFT } from './details';
import type { ProfileCompositionFile, ProfileCoreFile } from './fragrantica-format';
import { decodeProfiles, entryForFid, entryFromRow, rowForBottle } from './profiles';
import type { Fragrance } from './types';

const read = <T,>(name: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8')) as T;
const catalog = decodeCatalog(read<CatalogFile>('catalog-fixture.json'));
const profiles = decodeProfiles(read<ProfileCoreFile>('table-core-fixture.json'), read<ProfileCompositionFile>('table-composition-fixture.json'));
const t = profiles.table;
const rowOf = (name: string, brand: string) => t.name.findIndex((n, r) => n === name && t.brands[t.brand[r]] === brand);

/** What the Add form saves for an entry, as the row the database hands back. */
function saved(entry: Parameters<typeof applyEntry>[1]): Fragrance {
  return { id: 'x', room_id: 'r', added_by: null, created_at: '', ...draftToFragrance(applyEntry(EMPTY_DRAFT, entry, null)) };
}

describe('parseFid', () => {
  it('takes positive whole numbers only', () => {
    expect(parseFid('900004')).toBe(900004);
    expect(parseFid(' 42 ')).toBe(42);
    for (const bad of [null, '', '0', '-3', '12a', '1e5', '9999999999', '3.5']) expect(parseFid(bad)).toBeNull();
  });
});

describe('prefill for ?fid=', () => {
  const catalogOnly = catalog.entries.find((e) => e.fid && !profiles.byId.has(e.fid));
  const tableOnly = t.id[rowOf('Night Garden', 'Maison Exemple')];

  it('uses the catalog entry without waiting for the table', () => {
    const p = prefillFor(catalog, 900004, null);
    expect(p.kind === 'entry' && p.entry).toBe(catalog.byFid.get(900004)![0]);
    expect(resolvePrefill('900004', catalog, 'ready', null, 'idle')).toMatchObject({ kind: 'entry' });
    if (catalogOnly) expect(prefillFor(catalog, catalogOnly.fid!, 'failed')).toMatchObject({ kind: 'entry' });
  });

  it('waits for the table when only the table can know the id', () => {
    expect(catalog.byFid.has(tableOnly)).toBe(false);
    expect(prefillFor(catalog, tableOnly, null)).toEqual({ kind: 'needs-table' });
    expect(resolvePrefill(String(tableOnly), catalog, 'ready', null, 'loading')).toEqual({ kind: 'loading' });
    // The catalog's entry would win, so nothing is decided before the catalog is in.
    expect(resolvePrefill('900004', null, 'loading', profiles, 'ready')).toEqual({ kind: 'loading' });
  });

  it('builds the entry from the table row', () => {
    const p = resolvePrefill(String(tableOnly), catalog, 'ready', profiles, 'ready');
    expect(p).toMatchObject({ kind: 'entry', entry: { name: 'Night Garden', brand: 'Maison Exemple', fid: tableOnly, source: 'fragrantica' } });
  });

  it('works without a catalog, as when the catalog failed to load', () => {
    expect(resolvePrefill(String(tableOnly), null, 'failed', profiles, 'ready')).toMatchObject({ kind: 'entry', entry: { fid: tableOnly } });
  });

  it('says unknown for ids nobody knows, bad ids, and a table that failed', () => {
    expect(resolvePrefill('123', catalog, 'ready', profiles, 'ready')).toEqual({ kind: 'unknown' });
    expect(resolvePrefill('abc', null, 'loading', null, 'idle')).toEqual({ kind: 'unknown' });
    expect(resolvePrefill(String(tableOnly), catalog, 'ready', null, 'failed')).toEqual({ kind: 'unknown' });
    expect(resolvePrefill(null, catalog, 'ready', profiles, 'ready')).toEqual({ kind: 'none' });
  });
});

describe('entryForRow', () => {
  it('uses the linked catalog entry when there is one', () => {
    const r = profiles.byId.get(900004)!;
    const e = entryForRow(catalog, profiles, r);
    expect(e).toBe(catalog.byFid.get(900004)![0]);
    expect(e.source).toBe('parfumo');
  });

  it('falls back to the table row when the catalog has no entry for it, or no catalog loaded', () => {
    const r = rowOf('Night Garden', 'Maison Exemple');
    expect(catalog.byFid.has(t.id[r])).toBe(false);
    expect(entryForRow(catalog, profiles, r)).toEqual(entryFromRow(t, r));
    expect(entryForRow(null, profiles, profiles.byId.get(900004)!)).toEqual(entryFromRow(t, profiles.byId.get(900004)!));
  });
});

describe('searchTable', () => {
  const names = (q: string, skip?: (r: number) => boolean) => searchTable(t, q, 8, skip).map((r) => `${t.name[r]} / ${t.brands[t.brand[r]]}`);

  it('matches names and brands through accents and case, every word', () => {
    expect(names('velvet etude')).toEqual(['Velvet Étude / Casa Prueba']);
    expect(names('temoin black')).toEqual(['Black Crown / Éditions Témoin']);
    expect(names('ZZZ')).toEqual([]);
    expect(names('  ')).toEqual([]);
  });

  it('ranks exact names, then prefixes, then by votes', () => {
    expect(names('amber orbit')).toEqual(['Amber Orbit / Atelier Fixture', 'Amber Orbit Eau de Parfum / Atelier Fixture']);
    // Both are exact names; the one with more votes comes first.
    expect(names('black crown')).toEqual(['Black Crown / Haus Muster', 'Black Crown / Éditions Témoin']);
  });

  it('leaves out skipped rows and respects the limit', () => {
    expect(names('black crown', (r) => t.brands[t.brand[r]] === 'Haus Muster')).toEqual(['Black Crown / Éditions Témoin']);
    expect(searchTable(t, 'e', 3)).toHaveLength(3);
  });

  it('keys rows the way they are saved, concentration split off', () => {
    expect(rowKey(t, rowOf('Amber Orbit Eau de Parfum', 'Atelier Fixture'))).toBe(rowKey(t, rowOf('Amber Orbit', 'Atelier Fixture')));
  });
});

describe('round trip: table row → entry → draft → saved bottle → row', () => {
  it('every Fragrantica-only row resolves back to itself', () => {
    const fragranticaOnly = [...Array(t.size).keys()].filter((r) => !catalog.byFid.has(t.id[r]));
    expect(fragranticaOnly.length).toBeGreaterThan(5);
    for (const r of fragranticaOnly) {
      const bottle = saved(entryFromRow(t, r));
      expect([t.name[r], rowForBottle(catalog, profiles, bottle)]).toEqual([t.name[r], r]);
    }
  });

  it('keeps what the row says through the save', () => {
    const r = rowOf('Amber Orbit Eau de Parfum', 'Atelier Fixture');
    const bottle = saved(entryFromRow(t, r));
    expect(bottle).toMatchObject({ name: 'Amber Orbit', house: 'Atelier Fixture', concentration: 'EDP', release_year: 2019 });
    expect(bottle.notes.length).toBeGreaterThan(0);
    expect(rowForBottle(catalog, profiles, bottle)).toBe(r);
    expect(rowForBottle(null, profiles, bottle)).toBe(r);
  });

  it('Fragrantica-only catalog entries resolve to their row too', () => {
    const entries = catalog.entries.filter((e) => e.source === 'fragrantica');
    expect(entries.length).toBeGreaterThan(0);
    for (const e of entries) {
      expect(rowForBottle(catalog, profiles, saved(e))).toBe(profiles.byId.get(e.fid!));
      expect(saved(entryForFid(catalog, e.fid!, profiles)!)).toMatchObject({ name: e.name });
    }
  });
});

describe('labels', () => {
  it('formats votes and table size', () => {
    expect(votesLabel(1)).toBe('1 vote');
    expect(votesLabel(12400)).toBe('12,400 votes');
    expect(sizeLabel(null)).toBe('56k');
    expect(sizeLabel(56123)).toBe('56k');
    expect(sizeLabel(32)).toBe('32');
  });
});
