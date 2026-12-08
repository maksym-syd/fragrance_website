import { describe, expect, it } from 'vitest';
import { buildCatalog, type CatalogEntry } from './catalog';
import type { Owned, Wear } from './profile';
import {
  cleanBio,
  countsLine,
  dayKey,
  dayLabel,
  initialOf,
  previousDay,
  profileCounts,
  shelf,
  signatureOf,
  signatureOptions,
  topTiers,
  wearHistory,
} from './profile-view';
import type { Want } from './wants';
import { wantsIndex } from './wants-view';

const bottles = [
  { id: 'b-aventus', name: 'Aventus', house: 'Creed', fid: 9828 },
  { id: 'b-hand', name: 'Handmade', house: 'Nobody', fid: null },
  { id: 'b-santal', name: 'Santal 33', house: 'Le Labo', fid: 12201 },
];
const idx = wantsIndex(bottles, (f) => f.fid);

let n = 0;
const wear = (member_id: string, worn_at: string, p: Partial<Wear> = {}): Wear => ({
  id: `x${++n}`, room_id: 'r', member_id, fid: null, fragrance_id: 'b-aventus', name: 'Aventus', house: 'Creed', note: null, worn_at, ...p,
});
const owned = (member_id: string, kind: Owned['kind'], created_at: string, p: Partial<Owned> = {}): Owned => ({
  id: `o${++n}`, room_id: 'r', member_id, fid: null, fragrance_id: null, name: 'X', house: 'Y', kind, created_at, ...p,
});
const want = (member_id: string, p: Partial<Want>): Want => ({
  id: `w${++n}`, room_id: 'r', member_id, fid: null, fragrance_id: null, name: 'X', house: 'Y', created_at: '2026-01-01', ...p,
});

describe('days', () => {
  it('a day key is the calendar day in the given time zone', () => {
    // 23:30 UTC on 8 Dec is already 9 Dec in Tokyo and still 8 Dec in New York.
    expect(dayKey('2026-12-08T23:30:00Z', 'UTC')).toBe('2026-12-08');
    expect(dayKey('2026-12-08T23:30:00Z', 'Asia/Tokyo')).toBe('2026-12-09');
    expect(dayKey('2026-12-09T03:00:00Z', 'America/New_York')).toBe('2026-12-08');
  });

  it('previous day crosses months and years', () => {
    expect(previousDay('2026-03-01')).toBe('2026-02-28');
    expect(previousDay('2026-01-01')).toBe('2025-12-31');
  });

  it('labels: Today, Yesterday, a weekday date, and the year only when it differs', () => {
    expect(dayLabel('2026-12-09', '2026-12-09')).toBe('Today');
    expect(dayLabel('2026-12-08', '2026-12-09')).toBe('Yesterday');
    expect(dayLabel('2026-12-07', '2026-12-09')).toBe('Mon 7 Dec');
    expect(dayLabel('2025-12-20', '2026-01-02')).toBe('Sat 20 Dec 2025');
  });
});

describe('wearHistory', () => {
  const now = new Date('2026-12-09T10:00:00Z');

  it('today is the viewer’s day, not UTC’s', () => {
    const wears = [wear('me', '2026-12-08T23:30:00Z')];
    // In Tokyo that's this morning; in London it was last night.
    expect(wearHistory(wears, 'me', now, Infinity, 'Asia/Tokyo').today).toHaveLength(1);
    const london = wearHistory(wears, 'me', now, Infinity, 'Europe/London');
    expect(london.today).toHaveLength(0);
    expect(london.days.map((d) => d.label)).toEqual(['Yesterday']);
  });

  it('only that member, newest first, grouped by day', () => {
    const wears = [
      wear('me', '2026-12-07T09:00:00Z', { name: 'A' }),
      wear('dana', '2026-12-09T08:00:00Z'),
      wear('me', '2026-12-09T08:00:00Z', { name: 'T1' }),
      wear('me', '2026-12-07T18:00:00Z', { name: 'B' }),
      wear('me', '2026-12-09T09:00:00Z', { name: 'T2' }),
    ];
    const h = wearHistory(wears, 'me', now, Infinity, 'UTC');
    expect(h.today.map((w) => w.name)).toEqual(['T2', 'T1']);
    expect(h.days).toHaveLength(1);
    expect(h.days[0].label).toBe('Mon 7 Dec');
    expect(h.days[0].wears.map((w) => w.name)).toEqual(['B', 'A']);
    expect(h.hidden).toBe(0);
  });

  it('the limit caps earlier wears without splitting a day, and counts the rest', () => {
    const wears = [
      wear('me', '2026-12-08T10:00:00Z'),
      wear('me', '2026-12-08T09:00:00Z'),
      wear('me', '2026-12-06T09:00:00Z'),
      wear('me', '2026-12-05T09:00:00Z'),
      wear('me', '2026-12-09T09:00:00Z'), // today: never limited
    ];
    const h = wearHistory(wears, 'me', now, 1, 'UTC');
    expect(h.today).toHaveLength(1);
    expect(h.days.map((d) => d.wears.length)).toEqual([2]);
    expect(h.hidden).toBe(2);
  });
});

describe('counts', () => {
  it('ranked bottles still in the room, owned rows, and each wanted perfume once', () => {
    const c = profileCounts('me', {
      rankings: [
        { member_id: 'me', fragrance_id: 'b-aventus' },
        { member_id: 'me', fragrance_id: 'gone' },
        { member_id: 'dana', fragrance_id: 'b-hand' },
      ],
      fragranceIds: new Set(bottles.map((b) => b.id)),
      owned: [owned('me', 'bottle', '1'), owned('me', 'sample', '2'), owned('dana', 'decant', '3')],
      wants: [
        want('me', { fid: 9828 }),
        want('me', { fragrance_id: 'b-aventus' }), // the same perfume, from its bottle
        want('me', { fid: 555 }),
        want('dana', { fid: 777 }),
      ],
      idx,
    });
    expect(c).toEqual({ ranked: 1, owned: 2, wanted: 2 });
    expect(countsLine({ ranked: 95, owned: 12, wanted: 8 })).toBe('95 ranked · 12 owned · 8 wanted');
  });
});

describe('topTiers', () => {
  it('S then A, by name; other tiers, members and removed bottles left out', () => {
    const t = topTiers(
      'me',
      [
        { member_id: 'me', fragrance_id: 'b-santal', tier: 'A' },
        { member_id: 'me', fragrance_id: 'b-aventus', tier: 'A' },
        { member_id: 'me', fragrance_id: 'b-hand', tier: 'B' },
        { member_id: 'me', fragrance_id: 'gone', tier: 'S' },
        { member_id: 'dana', fragrance_id: 'b-hand', tier: 'S' },
      ],
      bottles,
    );
    expect(t.map((x) => [x.tier, x.bottles.map((b) => b.name)])).toEqual([['A', ['Aventus', 'Santal 33']]]);
  });
});

describe('shelf', () => {
  it('by kind in a fixed order, newest first, resolving room bottles', () => {
    const g = shelf(
      [
        owned('me', 'sample', '2026-01-01', { fid: 9828, name: 'Aventus (catalog)' }),
        owned('me', 'bottle', '2026-01-01', { fragrance_id: 'b-hand' }),
        owned('me', 'sample', '2026-02-01', { fid: 4242, name: 'Lira', house: 'Xerjoff' }),
        owned('dana', 'decant', '2026-01-01'),
      ],
      'me',
      idx,
    );
    expect(g.map((x) => x.kind)).toEqual(['bottle', 'sample']);
    expect(g[0].items[0]).toMatchObject({ name: 'Handmade', bottleId: 'b-hand', fid: null });
    expect(g[1].items.map((i) => [i.name, i.bottleId, i.fid])).toEqual([
      ['Lira', null, 4242],
      ['Aventus', 'b-aventus', 9828],
    ]);
  });
});

describe('header helpers', () => {
  it('initial, signature and bio', () => {
    expect(initialOf('  émile')).toBe('É');
    expect(initialOf('')).toBe('?');
    expect(signatureOf({ signature_fid: null, signature_fragrance_id: null })).toBeNull();
    expect(signatureOf({ signature_fragrance_id: 'b1', signature_fid: 5, signature_name: 'A', signature_house: 'B' })).toEqual({
      kind: 'bottle', fragrance_id: 'b1', name: 'A', house: 'B',
    });
    expect(signatureOf({ signature_fid: 5, signature_name: 'A', signature_house: 'B' })).toEqual({ kind: 'fid', fid: 5, name: 'A', house: 'B' });
    expect(cleanBio('   ')).toBeNull();
    expect(cleanBio(' hi ')).toBe('hi');
  });
});

describe('signatureOptions', () => {
  const entry = (name: string, brand: string, fid: number | null, pop: number): CatalogEntry => ({
    name, brand, fid, pop, year: null, concentration: null, accords: [], top: [], heart: [], base: [], perfumers: [], source: 'fragrantica',
  });
  const catalog = buildCatalog(
    [entry('Aventus', 'Creed', 9828, 100), entry('Aventus Cologne', 'Creed', 50000, 50), entry('Aventus Mystery', 'Creed', null, 10)],
    { brands: [], notes: [], accords: [], perfumers: [] },
  );

  it('room bottles first; catalog perfumes the room already has, or without an id, are left out', () => {
    const o = signatureOptions('aventus', bottles, catalog, idx);
    expect(o.map((x) => x.key)).toEqual(['b:b-aventus', 'f:50000']);
    expect(o[0].sub).toBe('Creed · in this room');
    expect(o[1].target).toEqual({ kind: 'fid', fid: 50000, name: 'Aventus Cologne', house: 'Creed' });
  });

  it('nothing for an empty query, and room bottles only while the catalog loads', () => {
    expect(signatureOptions('  ', bottles, catalog, idx)).toEqual([]);
    expect(signatureOptions('le labo', bottles, null, idx).map((x) => x.key)).toEqual(['b:b-santal']);
  });
});
