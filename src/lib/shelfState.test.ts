import { describe, expect, it } from 'vitest';
import type { Owned, Wear } from './profile';
import {
  cleanNote,
  findOwned,
  isMissingColumn,
  linkOwned,
  linkSignatures,
  linkWears,
  membersAfterBottleRemoved,
  newOwned,
  newWear,
  ownedAfterBottleRemoved,
  profileColumns,
  sortWears,
  upsertOwned,
  upsertWear,
  wantsAfterOwned,
  wearsAfterBottleRemoved,
  withoutMember,
  withProfile,
} from './shelfState';
import type { Member } from './types';
import type { Want } from './wants';

const o = (id: string, member_id: string, fid: number | null, fragrance_id: string | null): Owned => ({
  id, room_id: 'room', member_id, fid, fragrance_id, name: id, house: 'H', kind: 'bottle', created_at: '2026-01-01T00:00:00Z',
});
const wr = (id: string, member_id: string, fid: number | null, fragrance_id: string | null, worn_at = '2026-01-01T00:00:00Z'): Wear => ({
  id, room_id: 'room', member_id, fid, fragrance_id, name: id, house: 'H', note: null, worn_at,
});
const want = (id: string, member_id: string, fid: number | null, fragrance_id: string | null): Want => ({
  id, room_id: 'room', member_id, fid, fragrance_id, name: id, house: 'H', created_at: '2026-01-01T00:00:00Z',
});
const member = (id: string, signature_fid: number | null, signature_fragrance_id: string | null): Member => ({
  id, room_id: 'room', user_id: id, email: `${id}@x`, display_name: id, joined_at: '2026-01-01T00:00:00Z',
  bio: null, signature_fid, signature_fragrance_id, signature_name: signature_fid || signature_fragrance_id ? 'S' : null, signature_house: signature_fid || signature_fragrance_id ? 'H' : null,
});

const owned = [o('cat', 'me', 10, null), o('linked', 'me', 20, 'b2'), o('bottle', 'me', null, 'b3'), o('theirs', 'you', null, 'b3')];

describe('findOwned', () => {
  it('matches like wantFor: fid by fid, bottle by fragrance_id, only for that member', () => {
    expect(findOwned(owned, { kind: 'fid', fid: 20, name: '', house: '' }, 'me')?.id).toBe('linked');
    expect(findOwned(owned, { kind: 'bottle', fragrance_id: 'b2', name: '', house: '' }, 'me')?.id).toBe('linked');
    expect(findOwned(owned, { kind: 'bottle', fragrance_id: 'b3', name: '', house: '' }, 'you')?.id).toBe('theirs');
    expect(findOwned(owned, { kind: 'fid', fid: 10, name: '', house: '' }, 'you')).toBeUndefined();
    expect(findOwned(owned, { kind: 'fid', fid: 10, name: '', house: '' }, null)).toBeUndefined();
  });
});

describe('new rows', () => {
  const now = new Date('2026-12-09T08:00:00Z');
  it('newOwned copies and trims the target, with the kind', () => {
    expect(newOwned({ kind: 'fid', fid: 5, name: ' Aventus ', house: 'Creed ' }, 'decant', 'r', 'm', 'id1', now)).toEqual({
      id: 'id1', room_id: 'r', member_id: 'm', fid: 5, fragrance_id: null, name: 'Aventus', house: 'Creed', kind: 'decant', created_at: '2026-12-09T08:00:00.000Z',
    });
  });
  it('newWear is worn now, with a bottle target', () => {
    expect(newWear({ kind: 'bottle', fragrance_id: 'b', name: 'X'.repeat(90), house: 'Y' }, 'nice', 'r', 'm', 'id2', now)).toMatchObject({
      fid: null, fragrance_id: 'b', name: 'X'.repeat(80), note: 'nice', worn_at: '2026-12-09T08:00:00.000Z',
    });
  });
  it('cleanNote: blank → null, trimmed, at most 140', () => {
    expect(cleanNote(undefined)).toEqual({ ok: true, note: null });
    expect(cleanNote('   ')).toEqual({ ok: true, note: null });
    expect(cleanNote('  rainy day ')).toEqual({ ok: true, note: 'rainy day' });
    expect(cleanNote('x'.repeat(140))).toEqual({ ok: true, note: 'x'.repeat(140) });
    expect(cleanNote('x'.repeat(141)).ok).toBe(false);
  });
});

describe('profileColumns', () => {
  it('trims the bio, blank → null, too long → error', () => {
    expect(profileColumns({ bio: '  hi  ', signature: null })).toEqual({
      ok: true, values: { bio: 'hi', signature_fid: null, signature_fragrance_id: null, signature_name: null, signature_house: null },
    });
    expect(profileColumns({ bio: '   ', signature: null })).toMatchObject({ ok: true, values: { bio: null } });
    expect(profileColumns({ bio: 'x'.repeat(280), signature: null }).ok).toBe(true);
    expect(profileColumns({ bio: 'x'.repeat(281), signature: null }).ok).toBe(false);
  });
  it('turns a signature target into the four columns', () => {
    expect(profileColumns({ bio: null, signature: { kind: 'fid', fid: 7, name: ' A ', house: 'B' } })).toEqual({
      ok: true, values: { bio: null, signature_fid: 7, signature_fragrance_id: null, signature_name: 'A', signature_house: 'B' },
    });
    expect(profileColumns({ bio: null, signature: { kind: 'bottle', fragrance_id: 'b', name: 'A', house: 'B' } })).toMatchObject({
      values: { signature_fid: null, signature_fragrance_id: 'b' },
    });
    expect(profileColumns({ bio: null, signature: { kind: 'fid', fid: 7, name: ' ', house: 'B' } }).ok).toBe(false);
  });
});

describe('withProfile', () => {
  it('fills in nulls for rows from before 008 and keeps real values', () => {
    const old = { id: 'm', room_id: 'r', user_id: 'u', email: 'e', display_name: 'Ken', joined_at: 't' };
    expect(withProfile(old)).toEqual({ ...old, bio: null, signature_fid: null, signature_fragrance_id: null, signature_name: null, signature_house: null });
    expect(withProfile({ ...old, bio: 'hi', signature_fid: 3, signature_name: 'A', signature_house: 'B' })).toMatchObject({ bio: 'hi', signature_fid: 3, signature_fragrance_id: null });
  });
});

describe('collection and wants', () => {
  it("owning removes only that member's wants for the same fid or bottle", () => {
    const wants = [want('a', 'me', 10, null), want('b', 'me', null, 'b2'), want('c', 'me', 30, null), want('d', 'you', 10, 'b2')];
    expect(wantsAfterOwned(wants, { member_id: 'me', fid: 10, fragrance_id: 'b2' }).map((x) => x.id)).toEqual(['c', 'd']);
    expect(wantsAfterOwned(wants, { member_id: 'me', fid: 99, fragrance_id: null })).toBe(wants);
  });
});

describe('removing a bottle', () => {
  it('owned: fid entries stay unlinked, bottle-only entries go', () => {
    expect(ownedAfterBottleRemoved(owned, 'b3').map((x) => x.id)).toEqual(['cat', 'linked']);
    expect(ownedAfterBottleRemoved(owned, 'b2').find((x) => x.id === 'linked')?.fragrance_id).toBeNull();
    expect(ownedAfterBottleRemoved(owned, 'nope')).toBe(owned);
  });
  it('wears: every entry stays, unlinked', () => {
    const wears = [wr('a', 'me', null, 'b3'), wr('b', 'me', 5, 'b3'), wr('c', 'me', null, 'b4')];
    expect(wearsAfterBottleRemoved(wears, 'b3').map((x) => [x.id, x.fragrance_id])).toEqual([['a', null], ['b', null], ['c', 'b4']]);
  });
  it('members: the signature loses only its bottle link', () => {
    const ms = [member('a', null, 'b3'), member('b', 5, 'b3'), member('c', 5, 'b4')];
    const next = membersAfterBottleRemoved(ms, 'b3');
    expect(next.map((m) => [m.signature_fid, m.signature_fragrance_id, m.signature_name])).toEqual([[null, null, 'S'], [5, null, 'S'], [5, 'b4', 'S']]);
    expect(membersAfterBottleRemoved(ms, 'zz')).toBe(ms);
  });
  it("a member leaving takes their rows", () => {
    expect(withoutMember(owned, 'me').map((x) => x.id)).toEqual(['theirs']);
    expect(withoutMember(owned, 'nobody')).toBe(owned);
  });
});

describe('ordering', () => {
  it('upsertOwned keeps insertion order and replaces by id', () => {
    const next = upsertOwned(owned, { ...owned[1], kind: 'sample' });
    expect(next.map((x) => x.id)).toEqual(owned.map((x) => x.id));
    expect(next[1].kind).toBe('sample');
    expect(upsertOwned(owned, o('new', 'me', 1, null)).at(-1)?.id).toBe('new');
  });
  it('upsertWear and sortWears keep the diary newest first, mixing "Z" and "+00:00" times', () => {
    const wears = sortWears([wr('old', 'me', 1, null, '2026-12-01T10:00:00+00:00'), wr('mid', 'me', 1, null, '2026-12-05T10:00:00.5+00:00')]);
    expect(wears.map((x) => x.id)).toEqual(['mid', 'old']);
    const next = upsertWear(wears, wr('now', 'me', 1, null, '2026-12-05T10:00:01.000Z'));
    expect(next.map((x) => x.id)).toEqual(['now', 'mid', 'old']);
    expect(upsertWear(next, { ...next[1], note: 'edited' }).map((x) => x.id)).toEqual(['now', 'mid', 'old']);
  });
});

describe('linking a new bottle to catalog fid', () => {
  it('links collection entries, except for members who already own the bottle itself', () => {
    const list = [o('a', 'me', 10, null), o('b', 'you', 10, null), o('c', 'you', null, 'new'), o('d', 'me', 11, null)];
    const { owned: next, linked } = linkOwned(list, 10, 'new');
    expect(linked.map((x) => x.id)).toEqual(['a']);
    expect(next.map((x) => x.fragrance_id)).toEqual(['new', null, 'new', null]);
    expect(linkOwned(list, 99, 'new').owned).toBe(list);
  });
  it('links every diary entry and signature for the fid', () => {
    const wears = [wr('a', 'me', 10, null), wr('b', 'you', 10, null), wr('c', 'me', 11, null)];
    expect(linkWears(wears, 10, 'new').map((x) => x.fragrance_id)).toEqual(['new', 'new', null]);
    const ms = [member('a', 10, null), member('b', 11, null), member('c', 10, 'other')];
    expect(linkSignatures(ms, 10, 'new').map((m) => m.signature_fragrance_id)).toEqual(['new', null, 'other']);
    expect(linkSignatures(ms, 12, 'new')).toBe(ms);
  });
});

it('isMissingColumn recognises PostgREST and Postgres codes', () => {
  expect(isMissingColumn({ code: 'PGRST204' })).toBe(true);
  expect(isMissingColumn({ code: '42703' })).toBe(true);
  expect(isMissingColumn({ code: '23514' })).toBe(false);
  expect(isMissingColumn(null)).toBe(false);
});
