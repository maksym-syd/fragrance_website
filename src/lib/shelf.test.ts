import { describe, expect, it } from 'vitest';
import type { Owned, OwnedKind, Wear } from './profile';
import type { Tier } from './overlap';
import { localDay, matchmaking, matchText, ownersByKey, shelfState, todayStrip, wornToday } from './shelf';
import type { Want } from './wants';
import { wantsIndex } from './wants-view';

const idx = wantsIndex([{ id: 'b-aventus', name: 'Aventus', house: 'Creed', fid: 9828 }], (f) => f.fid);
const members = [
  { id: 'me', display_name: 'Max' },
  { id: 'dana', display_name: 'Dana' },
  { id: 'sam', display_name: 'Sam' },
  { id: 'lee', display_name: 'Lee' },
];
const aventusFid = { kind: 'fid' as const, fid: 9828, name: 'Aventus', house: 'Creed' };
const aventusBottle = { kind: 'bottle' as const, fragrance_id: 'b-aventus', name: 'Aventus', house: 'Creed' };

let n = 0;
const owned = (member_id: string, p: Partial<Owned>, kind: OwnedKind = 'bottle'): Owned =>
  ({ id: `o${++n}`, room_id: 'r', member_id, fid: null, fragrance_id: null, name: 'X', house: 'Y', kind, created_at: '2026-01-01', ...p });
const wear = (member_id: string, p: Partial<Wear>, worn_at: string): Wear =>
  ({ id: `x${++n}`, room_id: 'r', member_id, fid: null, fragrance_id: null, name: 'X', house: 'Y', note: null, worn_at, ...p });
const want = (member_id: string, p: Partial<Want>): Want =>
  ({ id: `w${++n}`, room_id: 'r', member_id, fid: null, fragrance_id: null, name: 'X', house: 'Y', created_at: '2026-01-01', ...p });
const rank = (member_id: string, fragrance_id: string, tier: Tier) => ({ member_id, fragrance_id, tier });

describe('localDay', () => {
  it('is the viewer’s calendar day, not UTC’s', () => {
    const at = '2026-12-09T03:30:00Z';
    expect(localDay(at, 'UTC')).toBe('2026-12-09');
    expect(localDay(at, 'America/Los_Angeles')).toBe('2026-12-08');
    expect(localDay(at, 'Asia/Tokyo')).toBe('2026-12-09');
  });
});

describe('todayStrip', () => {
  const wears = [
    wear('dana', { name: 'Aventus' }, '2026-12-09T08:00:00Z'),
    wear('dana', { name: 'Older today' }, '2026-12-09T07:00:00Z'),
    wear('sam', { name: 'Santal 33' }, '2026-12-09T09:00:00Z'),
    wear('lee', { name: 'Yesterday' }, '2026-12-08T20:00:00Z'),
    wear('gone', { name: 'Left the room' }, '2026-12-09T09:30:00Z'),
  ];
  const now = new Date('2026-12-09T12:00:00Z');

  it('newest wear per member today, newest first, skipping people who left', () => {
    const strip = todayStrip(wears, members, now, 'UTC');
    expect(strip.map((e) => `${e.member.display_name} – ${e.wear.name}`)).toEqual(['Sam – Santal 33', 'Dana – Aventus']);
  });

  it('“today” follows the viewer’s timezone', () => {
    // 20:00Z on the 8th is 05:00 on the 9th in Tokyo; noon UTC is 21:00 there, same day.
    expect(todayStrip(wears, members, now, 'Asia/Tokyo').map((e) => e.member.id)).toEqual(['sam', 'dana', 'lee']);
    // In Los Angeles it's 04:00 on the 9th: the 08:00Z/09:00Z wears were the 9th at 00:00/01:00.
    expect(todayStrip(wears, members, now, 'America/Los_Angeles').map((e) => e.member.id)).toEqual(['sam', 'dana']);
  });

  it('orders by instant, whatever the timestamp format', () => {
    const mixed = [wear('dana', { name: 'Earlier' }, '2026-12-09T09:00:00+00:00'), wear('dana', { name: 'Later' }, '2026-12-09T10:00:00Z')];
    expect(todayStrip(mixed, members, now, 'UTC')[0].wear.name).toBe('Later');
  });

  it('is empty when nobody wore anything today', () => {
    expect(todayStrip(wears, members, new Date('2026-12-11T12:00:00Z'), 'UTC')).toEqual([]);
  });
});

describe('shelfState', () => {
  const now = new Date('2026-12-09T12:00:00Z');
  it('matches a catalog row to the room bottle that stands for it (and back)', () => {
    const rows = {
      wants: [],
      owned: [owned('me', { fid: 9828 }, 'decant')],
      wears: [wear('me', { fragrance_id: 'b-aventus' }, '2026-12-09T10:00:00Z')],
      rankings: [],
    };
    const s = shelfState(aventusBottle, 'me', rows, idx, now, 'UTC');
    expect(s.owned?.kind).toBe('decant');
    expect(s.worn).toBeDefined();
    expect(shelfState(aventusFid, 'me', rows, idx, now, 'UTC').worn).toBeDefined();
  });

  it('hides Want once I own it or have ranked it', () => {
    const base = { wants: [want('me', { fid: 9828 })], owned: [], wears: [], rankings: [] };
    expect(shelfState(aventusFid, 'me', base, idx, now).showWant).toBe(true);
    expect(shelfState(aventusFid, 'me', { ...base, owned: [owned('me', { fid: 9828 })] }, idx, now).showWant).toBe(false);
    expect(shelfState(aventusFid, 'me', { ...base, rankings: [rank('me', 'b-aventus', 'B')] }, idx, now)).toMatchObject({ showWant: false, tier: 'B' });
    expect(shelfState(aventusFid, 'dana', base, idx, now).want).toBeUndefined();
  });

  it('a wear from yesterday is not “worn today”', () => {
    const wears = [wear('me', { fid: 9828 }, '2026-12-08T10:00:00Z')];
    expect(wornToday(wears, 'me', aventusFid, idx, now, 'UTC')).toBeUndefined();
  });
});

describe('matchmaking', () => {
  const rows = [
    owned('sam', { fid: 9828 }, 'sample'),
    owned('dana', { fragrance_id: 'b-aventus' }, 'bottle'),
    owned('lee', { fid: 42 }, 'decant'),
    owned('gone', { fid: 9828 }, 'bottle'),
  ];
  const owners = ownersByKey(rows, idx, members);

  it('groups owners by perfume, full bottles first, people who left skipped', () => {
    expect(owners.get('b:b-aventus')!.map((o) => `${o.name}:${o.kind}`)).toEqual(['Dana:bottle', 'Sam:sample']);
    expect(owners.get('f:42')!.map((o) => o.name)).toEqual(['Lee']);
  });

  it('ownership beats ranking; an owner who also ranked it is listed once, as an owner', () => {
    const rankedBy = [
      { memberId: 'dana', name: 'Dana', tier: 'S' as Tier },
      { memberId: 'lee', name: 'Lee', tier: 'A' as Tier },
    ];
    const m = matchmaking(owners.get('b:b-aventus')!, rankedBy);
    expect(matchText(m, 'me')).toBe('Dana has a full bottle, Sam has a sample, Lee ranked it A');
    expect(matchText(matchmaking([{ memberId: 'me', name: 'Max', kind: 'decant' }], []), 'me')).toBe('You have a decant');
    const twoRanked = [...rankedBy, { memberId: 'me', name: 'Max', tier: 'C' as Tier }];
    expect(matchText(matchmaking([], twoRanked), 'me')).toBe('Dana ranked it S, Lee A, you C');
  });
});
