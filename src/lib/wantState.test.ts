import { describe, expect, it } from 'vitest';
import {
  afterBottleRemoved,
  afterMemberRemoved,
  afterRanked,
  findWant,
  newWant,
  unwantedLabel,
  upsertWant,
  wantFailLabel,
} from './wantState';
import type { Want } from './wants';

const w = (id: string, member_id: string, fid: number | null, fragrance_id: string | null): Want => ({
  id, room_id: 'room', member_id, fid, fragrance_id, name: id, house: 'H', created_at: '2026-01-01T00:00:00Z',
});

const list = [
  w('cat', 'me', 10, null), // catalog only
  w('linked', 'me', 20, 'b2'), // catalog, bottle added since
  w('bottle', 'me', null, 'b3'), // made from a bottle
  w('theirs', 'you', null, 'b3'),
];

describe('findWant', () => {
  it('matches a fid target by fid, linked or not', () => {
    expect(findWant(list, { kind: 'fid', fid: 10, name: '', house: '' }, 'me')?.id).toBe('cat');
    expect(findWant(list, { kind: 'fid', fid: 20, name: '', house: '' }, 'me')?.id).toBe('linked');
  });

  it('matches a bottle target by fragrance_id, including a linked catalog entry', () => {
    expect(findWant(list, { kind: 'bottle', fragrance_id: 'b2', name: '', house: '' }, 'me')?.id).toBe('linked');
    expect(findWant(list, { kind: 'bottle', fragrance_id: 'b3', name: '', house: '' }, 'you')?.id).toBe('theirs');
  });

  it('never guesses across kinds, and needs a member', () => {
    expect(findWant(list, { kind: 'fid', fid: 99, name: '', house: '' }, 'me')).toBeUndefined();
    expect(findWant(list, { kind: 'bottle', fragrance_id: 'b3', name: '', house: '' }, null)).toBeUndefined();
  });
});

describe('newWant', () => {
  it('fills exactly one target column and trims to the column limits', () => {
    const now = new Date('2026-02-03T04:05:06Z');
    const a = newWant({ kind: 'fid', fid: 7, name: ' Aventus ', house: 'Creed ' }, 'r', 'm', 'id1', now);
    expect(a).toEqual({ id: 'id1', room_id: 'r', member_id: 'm', fid: 7, fragrance_id: null, name: 'Aventus', house: 'Creed', created_at: now.toISOString() });
    const b = newWant({ kind: 'bottle', fragrance_id: 'b', name: 'x'.repeat(100), house: 'y'.repeat(100) }, 'r', 'm', 'id2');
    expect(b.fid).toBeNull();
    expect(b.fragrance_id).toBe('b');
    expect(b.name).toHaveLength(80);
    expect(b.house).toHaveLength(60);
  });
});

describe('afterRanked', () => {
  it("removes only the ranker's entry for that bottle", () => {
    expect(afterRanked(list, 'me', 'b3').map((x) => x.id)).toEqual(['cat', 'linked', 'theirs']);
    expect(afterRanked(list, 'me', 'b2').map((x) => x.id)).toEqual(['cat', 'bottle', 'theirs']);
  });

  it('returns the same array when nothing changes', () => {
    expect(afterRanked(list, 'me', 'nope')).toBe(list);
  });
});

describe('afterBottleRemoved', () => {
  it('unlinks entries with a fid and drops entries without one', () => {
    const b2 = afterBottleRemoved(list, 'b2');
    expect(b2.find((x) => x.id === 'linked')).toMatchObject({ fid: 20, fragrance_id: null });
    expect(b2).toHaveLength(4);
    expect(afterBottleRemoved(list, 'b3').map((x) => x.id)).toEqual(['cat', 'linked']);
    expect(afterBottleRemoved(list, 'other')).toBe(list);
  });
});

describe('afterMemberRemoved / upsertWant', () => {
  it("drops a departed member's list", () => {
    expect(afterMemberRemoved(list, 'me').map((x) => x.id)).toEqual(['theirs']);
  });

  it('replaces by id in place, or appends', () => {
    const linked = { ...list[0], fragrance_id: 'b1' };
    expect(upsertWant(list, linked)[0]).toBe(linked);
    expect(upsertWant(list, w('new', 'me', 5, null)).map((x) => x.id)).toEqual(['cat', 'linked', 'bottle', 'theirs', 'new']);
  });
});

describe('labels', () => {
  it('say what happened', () => {
    expect(wantFailLabel('Aventus', true)).toBe('Couldn’t add Aventus to your list');
    expect(wantFailLabel(undefined, false)).toBe('Couldn’t remove that fragrance from your list');
    expect(unwantedLabel('Aventus')).toBe('Removed Aventus from your list');
  });
});
