import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import type { RoomApi } from '../hooks/useRoom';
import type { Want } from '../lib/wants';
import WantToSmell from './WantToSmell';

const member = (id: string, display_name: string) => ({ id, room_id: 'r', user_id: id, email: `${id}@x`, display_name, joined_at: '' });
const bottle = (id: string, name: string, house: string) => ({
  id, room_id: 'r', name, house, concentration: null, notes: [], perfumers: [], accords: [], notes_top: [], notes_heart: [], notes_base: [],
  release_year: null, added_by: null, created_at: '',
});
const want = (id: string, member_id: string, p: Partial<Want>, created_at: string): Want =>
  ({ id, room_id: 'r', member_id, fid: null, fragrance_id: null, name: '', house: '', created_at, ...p });

function render(wants: Want[], members = [member('me', 'Max'), member('dana', 'Dana'), member('sam', 'Sam')], meId = 'me', owned: object[] = []) {
  const api = {
    room: { id: 'r', code: 'ABC123', name: 'Room', owner_id: 'me', join_by_code: false, created_at: '' },
    me: members.find((m) => m.id === meId),
    members,
    fragrances: [bottle('b1', 'Aventus', 'Creed')],
    rankings: [{ room_id: 'r', member_id: 'dana', fragrance_id: 'b1', tier: 'A', updated_at: '' }],
    wants,
    owned,
    wears: [],
    wantFor: () => undefined,
    ownedFor: () => undefined,
    addWant: async () => ({ ok: true }),
    removeWant: async () => ({ ok: true }),
  } as unknown as RoomApi;
  return renderToStaticMarkup(
    <StaticRouter location="/r/ABC123/wants">
      <WantToSmell api={api} onOpen={() => {}} />
    </StaticRouter>,
  );
}
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

describe('WantToSmell', () => {
  it('empty: points to Search and For you', () => {
    const html = render([]);
    expect(text(html)).toContain('Nothing on your list yet');
    expect(html).toContain('href="/r/ABC123/search"');
    expect(html).toContain('href="/r/ABC123/overlap?view=foryou"');
  });

  it('my list: who ranked it, who else wants it, and the right links', () => {
    const html = render([
      want('w1', 'me', { fragrance_id: 'b1', name: 'Aventus', house: 'Creed' }, '2026-01-01'),
      want('w2', 'me', { fid: 42, name: 'Lira', house: 'Xerjoff' }, '2026-02-01'),
      want('w3', 'sam', { fid: 42, name: 'Lira', house: 'Xerjoff' }, '2026-01-15'),
    ]);
    const t = text(html);
    expect(t).toContain('Dana ranked it A');
    expect(t).toContain('Also wanted by Sam');
    expect(t).toContain('Not in the room yet.');
    expect(html).toContain('href="/r/ABC123/add?fid=42"');
    expect(html).toContain('href="/r/ABC123/search?like=42"');
    // Newest first: Lira (Feb) before Aventus (Jan).
    expect(t.indexOf('Lira')).toBeLessThan(t.indexOf('Aventus'));
  });

  it('everyone’s list: most wanted first, with a toggle to join in', () => {
    const html = render([
      want('w1', 'dana', { fid: 7, name: 'Ghost', house: 'Z' }, '2026-03-01'),
      want('w2', 'sam', { fid: 42, name: 'Lira', house: 'Xerjoff' }, '2026-01-01'),
      want('w3', 'dana', { fid: 42, name: 'Lira', house: 'Xerjoff' }, '2026-01-02'),
    ]);
    const t = text(html);
    const everyone = t.slice(t.indexOf('Everyone’s list'));
    expect(everyone.indexOf('Lira')).toBeLessThan(everyone.indexOf('Ghost'));
    expect(everyone).toContain('2 want it');
    expect(everyone).toContain('Wanted by Sam and Dana');
    expect(html).toContain('aria-pressed="false"');
  });

  it('a want I have since ranked (bottle added by hand) offers a one-click removal', () => {
    const html = render([want('w1', 'dana', { fragrance_id: 'b1', name: 'Aventus', house: 'Creed' }, '2026-01-01')], undefined, 'dana');
    expect(text(html)).toContain('You ranked it A');
    expect(text(html)).toContain('Ranked · remove Aventus from list');
  });

  it('owners come before rankers, and names link to profiles', () => {
    const own = (member_id: string, kind: string) => ({ id: `o-${member_id}`, room_id: 'r', member_id, fid: null, fragrance_id: 'b1', name: 'Aventus', house: 'Creed', kind, created_at: '' });
    const html = render(
      [want('w1', 'me', { fragrance_id: 'b1', name: 'Aventus', house: 'Creed' }, '2026-01-01')],
      undefined, 'me', [own('sam', 'sample'), own('dana', 'bottle')],
    );
    // Dana ranked it A and owns a full bottle: listed once, as an owner.
    expect(text(html)).toMatch(/Dana has a full bottle ?, Sam has a sample/);
    expect(text(html)).not.toContain('Dana ranked it');
    expect(html).toContain('/m/dana"');
  });

  it('a room of one says friends’ lists show up once they join', () => {
    expect(text(render([], [member('me', 'Max')]))).toContain('Once friends join');
  });
});
