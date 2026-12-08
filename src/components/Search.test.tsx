import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import type { ProfileCompositionFile, ProfileCoreFile } from '../lib/fragrantica-format';
import { decodeLongTail, tailFitsSearch, type LongTailFile } from '../lib/longtail';
import { decodeProfiles } from '../lib/profiles';
import { EMPTY_STATE, readSearchParams } from '../lib/search';
import type { RoomMark } from '../lib/search';
import { SearchView } from './Search';

const read = <T,>(name: string) => JSON.parse(readFileSync(new URL(`../lib/__fixtures__/${name}`, import.meta.url), 'utf8')) as T;
const profiles = decodeProfiles(read<ProfileCoreFile>('table-core-fixture.json'), read<ProfileCompositionFile>('table-composition-fixture.json'));
const t = profiles.table;
const lt = decodeLongTail(read<LongTailFile>('longtail-fixture.json'));

function render(query: string, marks = new Map<number, RoomMark[]>(), want?: (row: number) => React.ReactNode) {
  return renderToStaticMarkup(
    <StaticRouter location={`/r/ABC123/search${query ? `?${query}` : ''}`}>
      <SearchView profiles={profiles} code="ABC123" marks={marks} want={want} />
    </StaticRouter>,
  );
}
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

describe('SearchView', () => {
  it('lists every perfume by popularity with links to smell-alikes, adding and Fragrantica', () => {
    const html = render('');
    expect(text(html)).toContain(`${t.size} perfumes`);
    expect(html).toContain('href="/r/ABC123/search?like=900004"');
    expect(html).toContain('href="/r/ABC123/add?fid=900004"');
    expect(html).toContain('href="https://www.fragrantica.com/perfume/Maison-Exemple/Cafe-Atlas-900004.html" target="_blank" rel="noopener noreferrer"');
    expect(text(html)).toContain('High → low');
    expect(text(html)).toContain('Kaggle by Le Decanteur');
  });

  it('shows weight bars, the matched family member and the accord when filtering by a family', () => {
    const html = text(render('n=~oud:70'));
    expect(html).toContain('Oud family · 4 notes');
    expect(html).toContain('Cambodian Oud 93');
    expect(html).toContain('oud accord');
    expect(html).toContain('Oud family weight');
    expect(html).toMatch(/Set it to 100 to find perfumes where that note is the most prominent/);
  });

  it('flips the direction label', () => {
    expect(text(render('sort=year&dir=asc'))).toContain('Oldest first');
    expect(text(render('sort=name'))).toContain('A → Z');
  });

  it('smells like: a banner, community hits labelled first, then similar notes', () => {
    const html = text(render('like=900004'));
    expect(html).toContain('Smells like Café Atlas');
    expect(html.indexOf('Community says it smells like it')).toBeLessThan(html.indexOf('Similar notes'));
    expect(html).toContain('Smells-like match');
  });

  it('puts the want-to-smell toggle with each row’s actions', () => {
    const html = render('q=cafe atlas', undefined, (row) => <button data-want={t.id[row]}>Want</button>);
    expect(html).toMatch(/Add to room<\/a><button data-want="900004">/);
  });

  it('marks who in the room ranked a perfume', () => {
    const row = profiles.byId.get(900004)!;
    const html = render('q=cafe atlas', new Map([[row, [{ member: 'Mksm', tier: 'S' }, { member: 'V', tier: 'B' }]]]));
    expect(html).toContain('aria-label="Ranked here: Mksm S, V B"');
  });

  it('counts active filters on the closed panel, and says what is ignored', () => {
    const html = render('g=u&n=Unobtainium');
    expect(html).toContain('<details class="search-filters"><summary>');
    expect(text(html)).toContain('1 on');
    expect(text(html)).toContain('ignored (not in the data): Unobtainium');
  });

  it('renders dataset text as text', () => {
    // No raw HTML paths in the component: nothing from the table can become markup.
    const src = readFileSync(new URL('./Search.tsx', import.meta.url), 'utf8');
    expect(src).not.toContain('dangerouslySetInnerHTML');
  });

  it('has an empty state', () => {
    expect(text(render('v=10000000'))).toContain('No perfumes match');
  });
});

describe('SearchView with the long tail', () => {
  const renderTail = (query: string, inRoom = new Set<number>()) => text(renderToStaticMarkup(
    <StaticRouter location={`/r/ABC123/search?${query}`}>
      <SearchView profiles={profiles} code="ABC123" marks={new Map()} longTail={lt} tailInRoom={inRoom} />
    </StaticRouter>,
  ));
  const rawTail = (query: string) => renderToStaticMarkup(
    <StaticRouter location={`/r/ABC123/search?${query}`}>
      <SearchView profiles={profiles} code="ABC123" marks={new Map()} longTail={lt} />
    </StaticRouter>,
  );

  it('lists long-tail rows after the table rows for a plain name search', () => {
    const html = renderTail('q=night garden');
    expect(html).toContain('2 perfumes (1 with few votes)');
    expect(html).toContain('Few votes, no details yet · 8 votes');
    expect(html.indexOf('Few votes')).toBeGreaterThan(html.indexOf('Smells like…'));
    const raw = rawTail('q=night garden');
    expect(raw).toContain('href="/r/ABC123/add?fid=900101"');
    expect(raw).not.toContain('search?like=900101');
    expect(raw).toContain('href="https://www.fragrantica.com/perfume/Maison-Exemple/Night-Garden-Eau-de-Parfum-900101.html"');
  });

  it('finds long-tail-only names, and marks the ones in the room', () => {
    expect(renderTail('q=late supper')).toContain('1 perfume (1 with few votes)');
    expect(renderTail('q=late supper', new Set([lt.byId.get(900100)!]))).toContain('in this room');
  });

  it('never mixes them into filtered, numerically sorted or smells-like results', () => {
    expect(renderTail('q=garden')).toContain('Few votes'); // the control
    for (const q of ['q=garden&n=rose', 'q=garden&a=woody', 'q=garden&sort=year', 'q=garden&sort=votes', 'q=garden&g=u', 'q=garden&like=900004', 'q=garden&dir=asc', 'n=rose', '']) {
      expect(renderTail(q)).not.toContain('Few votes');
    }
  });

  it('tailFitsSearch: text only, best match first', () => {
    expect(tailFitsSearch({ ...EMPTY_STATE, q: 'x' })).toBe(true);
    expect(tailFitsSearch({ ...EMPTY_STATE, q: 'x', sort: 'relevance', show: 100 })).toBe(true);
    expect(tailFitsSearch(EMPTY_STATE)).toBe(false);
    expect(tailFitsSearch({ ...readSearchParams(new URLSearchParams('q=x&y=2020-')) })).toBe(false);
    expect(tailFitsSearch({ ...EMPTY_STATE, q: 'x', brands: ['Byredo'] })).toBe(false);
    expect(tailFitsSearch({ ...EMPTY_STATE, q: 'x', room: 'ranked' })).toBe(false);
  });
});
