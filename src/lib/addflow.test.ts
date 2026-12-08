import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { entryForHit, entryForRow, fragranticaHits, hitDetail, hitName, parseFid, prefillFor, resolvePrefill, rowKey, searchTable, tailKey, votesLabel } from './addflow';
import { decodeCatalog, type CatalogFile } from './catalog';
import { applyEntry, draftToFragrance, EMPTY_DRAFT } from './details';
import type { ProfileCompositionFile, ProfileCoreFile } from './fragrantica-format';
import { decodeLongTail, tailRowForBottle, type LongTailFile } from './longtail';
import { decodeProfiles, entryForFid, entryFromRow, rowForBottle } from './profiles';
import { looseKey } from './reference';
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
  it('formats votes', () => {
    expect(votesLabel(1)).toBe('1 vote');
    expect(votesLabel(12400)).toBe('12,400 votes');
  });
});

describe('the long tail in the Add form', () => {
  const lt = decodeLongTail(read<LongTailFile>('longtail-fixture.json'));
  const lateSupper = 900100;

  it('prefills ?fid= from the long tail, marked few votes', () => {
    expect(resolvePrefill(String(lateSupper), catalog, 'ready', profiles, 'ready', null, 'loading')).toEqual({ kind: 'loading' });
    // Found as soon as the long tail is in, even while the table still loads.
    expect(resolvePrefill(String(lateSupper), catalog, 'ready', null, 'loading', lt, 'ready')).toMatchObject({
      kind: 'entry', fewVotes: true, entry: { name: 'Late Supper', fid: lateSupper, source: 'fragrantica', flat: ['fig', 'cedar'] },
    });
    expect(resolvePrefill('123', catalog, 'ready', profiles, 'ready', lt, 'ready')).toEqual({ kind: 'unknown' });
    expect(resolvePrefill(String(lateSupper), catalog, 'ready', profiles, 'ready', null, 'failed')).toEqual({ kind: 'unknown' });
  });

  it('merges table and long-tail hits: tier first, table before long tail, then votes', () => {
    const hits = fragranticaHits(profiles, lt, 'night garden', 6);
    expect(hits.map((h) => h.kind)).toEqual(['table', 'tail']);
    expect(hits.map((h) => (h.kind === 'table' ? t.id[h.row] : lt.id[h.row]))).toEqual([t.id[rowOf('Night Garden', 'Maison Exemple')], 900101]);
    expect(hitDetail(profiles, lt, hits[1])).toBe('Maison Exemple · EDP · 2026 · 8 votes · few votes');
    expect(hitName(profiles, lt, hits[1])).toBe('Night Garden');
    // Only one source loaded: just its hits.
    expect(fragranticaHits(null, lt, 'late').map((h) => lt.id[h.row])).toEqual([lateSupper]);
    expect(fragranticaHits(profiles, null, 'late supper')).toEqual([]);
    expect(fragranticaHits(profiles, lt, 'garden', 1)).toHaveLength(1);
    // Rows already in the room are skipped.
    expect(fragranticaHits(null, lt, 'late supper', 6, undefined, (r) => tailKey(lt, r) === looseKey('Late Supper', 'Maison Exemple'))).toEqual([]);
  });

  it('narrowing while typing gives the same hits as a fresh search', () => {
    const fresh = (q: string) => {
      fragranticaHits(profiles, lt, '\u0000'); // matches nothing; the next call starts over
      return fragranticaHits(profiles, lt, q, 50);
    };
    for (const word of ['night garden', 'maison exemple', 'ombre  neuve', 'e x']) {
      fragranticaHits(profiles, lt, '\u0000');
      for (let i = 1; i <= word.length; i++) expect(fragranticaHits(profiles, lt, word.slice(0, i), 50)).toEqual(fresh(word.slice(0, i)));
    }
    // A different table or long tail never reuses the last matches.
    fragranticaHits(profiles, lt, 'garden');
    expect(fragranticaHits(null, lt, 'garden').every((h) => h.kind === 'tail')).toBe(true);
  });

  it('round trip: a bottle saved from a long-tail row resolves back to it', () => {
    for (const id of [900100, 900101, 900103, 900104]) {
      const row = lt.byId.get(id)!;
      const bottle = saved(entryForHit(catalog, profiles, lt, { kind: 'tail', row, tier: 0, votes: lt.votes[row] }));
      expect(tailRowForBottle(lt, bottle)).toBe(row);
      // The "already in this room" check keys the same way.
      expect(looseKey(bottle.name, bottle.house)).toBe(tailKey(lt, row));
      // No profile for it: taste and smells-like don't see it. (The fixture's long-tail Night
      // Garden shares its name and house with a table row on purpose, for the merge test.)
      if (id !== 900101) expect(rowForBottle(catalog, profiles, bottle)).toBeNull();
    }
  });
});
