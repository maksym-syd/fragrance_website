import { describe, expect, it } from 'vitest';
import type { Tier } from './overlap';
import type { Want } from './wants';
import { findWant, groupWants, joinNames, myWants, rankedText, targetKey, targetOf, tierFor, wantKey, wantsIndex } from './wants-view';

const bottles = [
  { id: 'b-aventus', name: 'Aventus', house: 'Creed', fid: 9828 },
  { id: 'b-hand', name: 'Handmade', house: 'Nobody', fid: null },
];
const idx = wantsIndex(bottles, (f) => f.fid);
const members = [
  { id: 'me', display_name: 'Max' },
  { id: 'dana', display_name: 'Dana' },
  { id: 'sam', display_name: 'Sam' },
];

let n = 0;
function want(member_id: string, p: Partial<Want>, created_at: string): Want {
  return { id: `w${++n}`, room_id: 'r', member_id, fid: null, fragrance_id: null, name: 'X', house: 'Y', created_at, ...p };
}
const rank = (member_id: string, fragrance_id: string, tier: Tier) => ({ member_id, fragrance_id, tier });

describe('keys', () => {
  it('a catalog want for a perfume that is now a room bottle has the bottle’s key', () => {
    expect(wantKey({ id: 'a', fid: 9828, fragrance_id: null }, idx)).toBe('b:b-aventus');
    expect(targetKey({ kind: 'fid', fid: 9828, name: 'Aventus', house: 'Creed' }, idx)).toBe('b:b-aventus');
    expect(targetKey({ kind: 'bottle', fragrance_id: 'b-aventus', name: 'Aventus', house: 'Creed' }, idx)).toBe('b:b-aventus');
  });

  it('a catalog perfume nobody added keeps its Fragrantica key; a removed bottle keeps its own', () => {
    expect(wantKey({ id: 'a', fid: 42, fragrance_id: null }, idx)).toBe('f:42');
    expect(wantKey({ id: 'a', fid: null, fragrance_id: 'gone' }, idx)).toBe('b:gone');
    expect(wantKey({ id: 'a', fid: 42, fragrance_id: 'gone' }, idx)).toBe('f:42');
  });

  it('findWant matches my want across catalog and bottle entries, and only mine', () => {
    const wants = [want('dana', { fid: 9828 }, '2026-01-01'), want('me', { fid: 9828 }, '2026-01-02')];
    const t = { kind: 'bottle' as const, fragrance_id: 'b-aventus', name: 'Aventus', house: 'Creed' };
    expect(findWant(wants, 'me', t, idx)?.id).toBe(wants[1].id);
    expect(findWant(wants, 'sam', t, idx)).toBeUndefined();
  });

  it('tierFor finds the ranking of the bottle behind a catalog target', () => {
    const rankings = [rank('me', 'b-aventus', 'A')];
    expect(tierFor({ kind: 'fid', fid: 9828, name: '', house: '' }, 'me', rankings, idx)).toBe('A');
    expect(tierFor({ kind: 'fid', fid: 42, name: '', house: '' }, 'me', rankings, idx)).toBeNull();
    expect(tierFor({ kind: 'bottle', fragrance_id: 'b-aventus', name: '', house: '' }, 'dana', rankings, idx)).toBeNull();
  });
});

describe('groupWants', () => {
  const wants = [
    want('me', { fid: 42, name: 'Lira', house: 'Xerjoff' }, '2026-03-01'),
    want('dana', { fid: 42, name: 'Lira', house: 'Xerjoff' }, '2026-02-01'),
    want('sam', { fid: 42, name: 'Lira', house: 'Xerjoff' }, '2026-02-15'),
    want('me', { fragrance_id: 'b-aventus', name: 'Aventus', house: 'Creed' }, '2026-04-01'),
    want('sam', { fid: 9828, name: 'Aventus', house: 'Creed' }, '2026-01-10'),
    want('dana', { fragrance_id: 'b-hand', name: 'Handmade', house: 'Nobody' }, '2026-05-01'),
    want('left-the-room', { fid: 7, name: 'Ghost', house: 'Z' }, '2026-06-01'),
  ];
  const rankings = [rank('dana', 'b-aventus', 'C'), rank('dana', 'b-hand', 'S'), rank('sam', 'b-hand', 'S'), rank('me', 'b-hand', 'A')];
  const groups = groupWants(wants, idx, rankings, members);

  it('one entry per perfume, most wanted first, then most recently wanted', () => {
    expect(groups.map((g) => g.key)).toEqual(['f:42', 'b:b-aventus', 'b:b-hand']);
    expect(groups[0].wanters.map((w) => w.memberId)).toEqual(['dana', 'sam', 'me']);
  });

  it('catalog and bottle wants for the same perfume share an entry, named after the bottle', () => {
    const g = groups[1];
    expect(g.wanters.map((w) => w.name)).toEqual(['Sam', 'Max']);
    expect(g).toMatchObject({ name: 'Aventus', bottleId: 'b-aventus', removed: false, fid: 9828 });
  });

  it('lists who ranked the room bottle, best tier first, then by name', () => {
    expect(groups[1].rankedBy).toEqual([{ memberId: 'dana', name: 'Dana', tier: 'C' }]);
    expect(groups[2].rankedBy.map((r) => r.name)).toEqual(['Dana', 'Sam', 'Max']);
    expect(groups[0].rankedBy).toEqual([]);
  });

  it('leaves out people who left the room', () => {
    expect(groups.some((g) => g.name === 'Ghost')).toBe(false);
  });

  it('a removed bottle still reads from the copied name, with no links', () => {
    const [g] = groupWants([want('me', { fragrance_id: 'gone', name: 'Old', house: 'House' }, '2026-01-01')], idx, [], members);
    expect(g).toMatchObject({ name: 'Old', house: 'House', bottleId: null, removed: true, fid: null });
  });

  it('a member counts once even with a catalog and a bottle want for the same perfume', () => {
    const [g] = groupWants([want('me', { fid: 9828 }, '2026-01-01'), want('me', { fragrance_id: 'b-aventus' }, '2026-01-02')], idx, [], members);
    expect(g.wanters).toHaveLength(1);
  });

  it('myWants: mine, newest first, with who else wants it', () => {
    const mine = myWants(groups, 'me');
    expect(mine.map((m) => m.group.key)).toEqual(['b:b-aventus', 'f:42']);
    expect(mine[1].others.map((o) => o.name)).toEqual(['Dana', 'Sam']);
    expect(myWants(groups, 'nobody')).toEqual([]);
  });
});

describe('text', () => {
  it('joins names', () => {
    expect(joinNames([])).toBe('');
    expect(joinNames(['Dana'])).toBe('Dana');
    expect(joinNames(['Dana', 'Sam'])).toBe('Dana and Sam');
    expect(joinNames(['Dana', 'Sam', 'Lee'])).toBe('Dana, Sam and Lee');
  });

  it('says who ranked it at what tier', () => {
    expect(rankedText([], 'me')).toBe('');
    expect(rankedText([{ memberId: 'dana', name: 'Dana', tier: 'A' }], 'me')).toBe('Dana ranked it A');
    expect(
      rankedText([{ memberId: 'me', name: 'Max', tier: 'S' }, { memberId: 'sam', name: 'Sam', tier: 'C' }], 'me'),
    ).toBe('You ranked it S, Sam C');
  });
});

describe('targetOf', () => {
  it('adds the room bottle, else the Fragrantica perfume, else nothing', () => {
    const [bottle, catalog, gone] = groupWants(
      [
        want('me', { fid: 9828 }, '2026-01-03'),
        want('me', { fid: 42, name: 'Lira', house: 'Xerjoff' }, '2026-01-02'),
        want('me', { fragrance_id: 'gone' }, '2026-01-01'),
      ],
      idx, [], members,
    );
    expect(targetOf(bottle)).toEqual({ kind: 'bottle', fragrance_id: 'b-aventus', name: 'Aventus', house: 'Creed' });
    expect(targetOf(catalog)).toEqual({ kind: 'fid', fid: 42, name: 'Lira', house: 'Xerjoff' });
    expect(targetOf(gone)).toBeNull();
  });
});
