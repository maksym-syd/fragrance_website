import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import type { RoomApi } from '../hooks/useRoom';
import type { Owned, Wear } from '../lib/profile';
import type { Want } from '../lib/wants';
import Profile from './Profile';

const member = (id: string, display_name: string, p: Record<string, unknown> = {}) => ({
  id, room_id: 'r', user_id: id, email: `${id}@x`, display_name, joined_at: '',
  bio: null, signature_fid: null, signature_fragrance_id: null, signature_name: null, signature_house: null, ...p,
});
const bottle = (id: string, name: string, house: string) => ({
  id, room_id: 'r', name, house, concentration: null, notes: [], perfumers: [], accords: [], notes_top: [], notes_heart: [], notes_base: [],
  release_year: null, added_by: null, created_at: '',
});
const wear = (id: string, member_id: string, worn_at: string, p: Partial<Wear> = {}): Wear => ({
  id, room_id: 'r', member_id, fid: null, fragrance_id: 'b1', name: 'Aventus', house: 'Creed', note: null, worn_at, ...p,
});
const owned = (id: string, member_id: string, kind: Owned['kind'], p: Partial<Owned> = {}): Owned => ({
  id, room_id: 'r', member_id, fid: null, fragrance_id: null, name: '', house: '', kind, created_at: '2026-01-01', ...p,
});
const want = (id: string, member_id: string, p: Partial<Want>): Want => ({
  id, room_id: 'r', member_id, fid: null, fragrance_id: null, name: '', house: '', created_at: '2026-01-01', ...p,
});

const NOW = new Date('2026-12-09T15:00:00');

function render(
  memberId: string,
  data: { wears?: Wear[]; owned?: Owned[]; wants?: Want[]; members?: ReturnType<typeof member>[] } = {},
) {
  const members = data.members ?? [
    member('me', 'Max', { bio: 'Woods all winter.', signature_fragrance_id: 'b1', signature_name: 'Aventus', signature_house: 'Creed' }),
    member('dana', 'Dana'),
  ];
  const api = {
    room: { id: 'r', code: 'ABC123', name: 'Room', owner_id: 'me', join_by_code: false, created_at: '' },
    me: members[0],
    members,
    fragrances: [bottle('b1', 'Aventus', 'Creed'), bottle('b2', 'Santal 33', 'Le Labo')],
    rankings: [
      { room_id: 'r', member_id: 'me', fragrance_id: 'b1', tier: 'S', updated_at: '' },
      { room_id: 'r', member_id: 'me', fragrance_id: 'b2', tier: 'C', updated_at: '' },
    ],
    wants: data.wants ?? [],
    wantFor: () => undefined,
    addWant: async () => ({ ok: true }),
    removeWant: async () => ({ ok: true }),
    owned: data.owned ?? [],
    wears: data.wears ?? [],
    ownedFor: () => undefined,
    addOwned: async () => ({ ok: true }),
    removeOwned: async () => ({ ok: true }),
    addWear: async () => ({ ok: true }),
    removeWear: async () => ({ ok: true }),
    updateProfile: async () => ({ ok: true }),
  } as unknown as RoomApi;
  return renderToStaticMarkup(
    <StaticRouter location={`/r/ABC123/m/${memberId}`}>
      <Profile api={api} memberId={memberId} onOpen={() => {}} now={NOW} />
    </StaticRouter>,
  );
}
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

describe('Profile', () => {
  it('my profile: header, counts, edit button, my entries with delete and remove', () => {
    const html = render('me', {
      wears: [
        wear('x1', 'me', '2026-12-09T09:00:00', { note: 'Rainy day' }),
        wear('x2', 'me', '2026-12-08T09:00:00', { fragrance_id: null, fid: 77, name: 'Lira', house: 'Xerjoff' }),
      ],
      owned: [owned('o1', 'me', 'bottle', { fragrance_id: 'b1' }), owned('o2', 'me', 'sample', { fid: 42, name: 'Lira', house: 'Xerjoff' })],
      wants: [want('w1', 'me', { fid: 99, name: 'Ghost', house: 'Z' })],
    });
    const t = text(html);
    expect(t).toContain('Your profile');
    expect(t).toContain('2 ranked · 2 owned · 1 wanted');
    expect(t).toContain('Woods all winter.');
    expect(t).toContain('Signature scent Aventus Creed');
    expect(t).toContain('Edit profile');
    expect(t).toContain('Wearing today');
    expect(t).toContain('“Rainy day”');
    expect(t).toContain('Yesterday');
    expect(t).toContain('Delete Aventus from your diary');
    expect(t).toContain('Remove Lira from your collection');
    // Grouped by kind, with a filter once there are two kinds.
    expect(t).toContain('Full bottles');
    expect(t).toContain('Samples');
    expect(html).toContain('aria-label="Show"');
    // A catalog perfume gets the Want to smell links.
    expect(html).toContain('href="/r/ABC123/add?fid=42"');
    expect(html).toContain('href="/r/ABC123/search?like=42"');
    // Top tiers: S only (C isn't top).
    expect(t).toMatch(/Top tiers S Aventus Creed/);
    expect(t).not.toMatch(/Top tiers.*Santal 33.*Want to smell/);
    expect(t).toContain('Ghost');
    expect(t).toContain('Your nose');
  });

  it('someone else’s profile: read-only, with their name in the empty states', () => {
    const html = render('dana');
    const t = text(html);
    expect(t).toContain('Dana');
    expect(t).toContain('0 ranked · 0 owned · 0 wanted');
    expect(t).not.toContain('Edit profile');
    expect(t).not.toContain('Delete');
    expect(t).toContain('When Dana logs what they’re wearing');
    expect(t).toContain('Dana’s shelf is empty');
    expect(t).toContain('Dana hasn’t picked favourites yet');
    expect(t).toContain('Dana’s list is empty');
    expect(t).toContain('Their nose');
    expect(t).not.toContain('Search perfumes');
    // No picker on a profile.
    expect(html).not.toContain('aria-label="Whose nose"');
  });

  it('my empty profile invites me to fill it in', () => {
    const t = text(render('me', { members: [member('me', 'Max')] }));
    expect(t).toContain('No bio yet');
    expect(t).toContain('Nothing logged yet');
    expect(t).toContain('Your shelf is empty');
    expect(t).toContain('Nothing on your list yet');
  });

  it('their wears: none today, earlier ones without delete buttons', () => {
    const t = text(render('dana', { wears: [wear('x1', 'dana', '2026-12-07T09:00:00')] }));
    expect(t).toContain('Dana hasn’t logged a scent today.');
    expect(t).toContain('Mon 7 Dec');
    expect(t).not.toContain('Delete');
  });

  it('an unknown member shows "Not in this room" with a way back', () => {
    const html = render('ghost');
    expect(text(html)).toContain('Not in this room');
    expect(html).toContain('href="/r/ABC123"');
  });
});
