import { renderToStaticMarkup } from 'react-dom/server';
import { Route, Routes } from 'react-router-dom';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import type { RoomApi } from '../hooks/useRoom';
import type { Wear } from '../lib/profile';
import TodayStrip from './TodayStrip';

const member = (id: string, display_name: string) => ({ id, room_id: 'r', user_id: id, email: '', display_name, joined_at: '' });
const members = [member('me', 'Max'), member('dana', 'Dana'), member('sam', 'Sam')];
const wear = (id: string, member_id: string, p: Partial<Wear>, worn_at: string): Wear =>
  ({ id, room_id: 'r', member_id, fid: null, fragrance_id: null, name: '', house: '', note: null, worn_at, ...p });
const now = new Date('2026-12-09T15:00:00Z');

function render(wears: Wear[], timeZone = 'UTC') {
  const api = {
    room: { code: 'ABC123' }, me: members[0], members,
    fragrances: [{ id: 'b1', name: 'Aventus', house: 'Creed', concentration: null, release_year: null }],
    rankings: [], wants: [], owned: [], wears,
    wantFor: () => undefined, ownedFor: () => undefined,
  } as unknown as RoomApi;
  return renderToStaticMarkup(
    <StaticRouter location="/r/ABC123">
      <Routes>
        <Route path="/r/:code/*" element={<TodayStrip api={api} onOpen={() => {}} now={now} timeZone={timeZone} />} />
      </Routes>
    </StaticRouter>,
  );
}
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');

describe('TodayStrip', () => {
  const wears = [
    wear('w1', 'dana', { fragrance_id: 'b1', name: 'Aventus', house: 'Creed', note: 'date night' }, '2026-12-09T10:00:00Z'),
    wear('w2', 'sam', { fid: 77, name: 'Santal 33', house: 'Le Labo' }, '2026-12-09T09:00:00Z'),
    wear('w3', 'dana', { fid: 1, name: 'Older', house: 'X' }, '2026-12-09T08:00:00Z'),
  ];

  it('lists each member’s newest wear today, with profile links and perfume links', () => {
    const html = render(wears);
    expect(text(html)).toContain('Today');
    expect(text(html)).toMatch(/Dana – wore Aventus “date night”.*Sam – wore Santal 33/);
    expect(text(html)).not.toContain('Older');
    expect(html).toContain('href="/r/ABC123/m/dana"');
    expect(html).toContain('<button type="button" class="today-perfume"');
    expect(html).toContain('href="/r/ABC123/search?like=77"');
  });

  it('asks what I’m wearing when others have and I haven’t', () => {
    expect(text(render(wears))).toContain('What are you wearing?');
    const mine = [...wears, wear('w4', 'me', { fid: 5, name: 'Lira', house: 'Xerjoff' }, '2026-12-09T14:00:00Z')];
    const html = render(mine);
    expect(text(html)).not.toContain('What are you wearing?');
    expect(text(html)).toMatch(/You – wore Lira.*Dana – wore Aventus/);
  });

  it('is hidden when nobody wore anything in my day', () => {
    // In Brisbane (UTC+10) 15:00Z is already 01:00 on the 10th; the wears were on the 9th there.
    expect(render(wears, 'Australia/Brisbane')).toBe('');
    expect(render([])).toBe('');
  });
});
