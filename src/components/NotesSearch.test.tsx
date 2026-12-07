// Renders the Notes tab to HTML (no DOM needed) against the hand-made fixture in
// src/lib/__fixtures__/notes/ (invented perfumes; public/notes/ ships only real data).
// The room route needs a signed-in Supabase session, so this is how the tab is checked offline.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type { NoteRow, NotesIndex } from '../lib/notes-format';
import { loadNoteFile, prepareIndex, resetNotes, searchNotes, type NotesData } from '../lib/notes';
import NotesSearch, { NotesExplorer, ResultRow, SuggestionLabel } from './NotesSearch';

const FIXTURE = join(__dirname, '../lib/__fixtures__/notes');
const diskFetch = ((url: string) => {
  const file = join(FIXTURE, url.replace(/^\/notes\//, ''));
  return Promise.resolve(new Response(readFileSync(file, 'utf8'), { status: 200 }));
}) as typeof fetch;

let data: NotesData;
beforeEach(() => {
  resetNotes();
  data = prepareIndex(JSON.parse(readFileSync(join(FIXTURE, 'index-fixture.json'), 'utf8')) as NotesIndex);
});

async function render(search: string, { prime = true } = {}) {
  if (prime) {
    // What the effect would have fetched: every family and note file.
    await Promise.all([...data.index.families, ...data.index.notes].map((x) => loadNoteFile(x.file, diskFetch)));
  }
  return renderToStaticMarkup(
    <StaticRouter location={`/r/ABC/notes${search}`}>
      <NotesExplorer data={data} />
    </StaticRouter>,
  );
}
const count = (html: string, needle: string) => html.split(needle).length - 1;

describe('NotesSearch', () => {
  it('shows a loading state before the index arrives', () => {
    resetNotes();
    const html = renderToStaticMarkup(
      <StaticRouter location="/r/ABC/notes">
        <NotesSearch />
      </StaticRouter>,
    );
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('Loading notes…');
  });

  it('starts with an explanation, the search box and the attribution', async () => {
    const html = await render('');
    expect(html).toContain('Find perfumes by a note');
    expect(html).toContain('role="combobox"');
    expect(html).toContain('relative to its strongest note');
    expect(html).toContain('“Fragrantica Perfumes” dataset');
    expect(html).toContain('Le Decanteur');
    expect(html).toContain('href="https://creativecommons.org/licenses/by-nc-sa/4.0/"');
    expect(html).toContain('Snapshot 2026-09-20');
  });

  it('lists a whole family, every variant chip on, with the matched variant per row', async () => {
    const html = await render('?family=oud');
    for (const m of ['Oud', 'Agarwood (Oud)', 'Cambodian Oud', 'Indian Oud']) {
      expect(html).toContain(`aria-pressed="true">${m}</button>`);
    }
    expect(html).toContain('Variants in Oud · all 5');
    // No note file of its own: shown, never hidden, but not pickable.
    expect(html).toMatch(/is-unavailable is-on" aria-disabled="true" aria-pressed="true" title="Too few rated perfumes[^"]*">Indonesian Oud</);
    expect(html).toContain('Dimmed variant has too few rated perfumes');
    expect(html).toMatch(/notes-matched">Cambodian Oud</);
    expect(html).toMatch(/notes-matched">Indian Oud</);
    expect(html).toMatch(/oud accord <span class="notes-digits">\d+</);
    const fam = data.familyById.get('oud')!;
    // Default floor is 50 votes, so fewer than the file holds.
    const shown = count(html, 'class="notes-row"');
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThanOrEqual(fam.count);
    expect(html).toMatch(/Top \d+ by prominence, most-voted first among ties|\d+ of the top \d+ by prominence \(most-voted first among ties\) match your filters/);
    expect(html).toContain('aria-describedby="notes-sort-hint"');
    expect(html).toContain('Many perfumes tie at weight 100');
  });

  it('collapses a long variant list, keeping switched-on variants visible', async () => {
    const raw = JSON.parse(readFileSync(join(FIXTURE, 'index-fixture.json'), 'utf8')) as NotesIndex;
    const rose = raw.families.find((f) => f.id === 'rose')!;
    rose.members = [...Array.from({ length: 16 }, (_, i) => `Extra Rose ${i + 1}`), ...rose.members];
    data = prepareIndex(raw);
    const all = await render('?family=rose');
    expect(all).toContain('Variants in Rose · all 20');
    expect(count(all, 'class="tag tag-btn')).toBe(10);
    expect(all).toContain('aria-expanded="false">+10 more</button>');
    // Extra roses have no file: not pickable, so a narrowed list keeps the real variant it names.
    const narrowed = await render('?family=rose&only=Bulgarian+Rose');
    expect(all).not.toContain('>Bulgarian Rose</button>');
    expect(narrowed).toContain('aria-pressed="true">Bulgarian Rose</button>');
    expect(narrowed).not.toContain('>Turkish Rose</button>');
  });

  it('narrows a family to chosen variants', async () => {
    const html = await render('?family=oud&only=Cambodian+Oud&only=Indian+Oud');
    expect(html).toContain('Variants in Oud · 2 of 5');
    expect(html).toContain('aria-pressed="false">Agarwood (Oud)</button>');
    const matched = [...html.matchAll(/notes-matched">([^<]+)</g)].map((m) => m[1]);
    expect(matched.length).toBeGreaterThan(0);
    expect(new Set(matched)).toEqual(new Set(['Cambodian Oud', 'Indian Oud']));
  });

  it('shows one exact note on its own, with a way to the family', async () => {
    const html = await render('?note=Cambodian+Oud&min=20');
    expect(html).toContain('value="Cambodian Oud"');
    expect(html).not.toContain('Variants in');
    expect(html).toContain('See all of Oud');
    const fileRows = data.noteByName.get('Cambodian Oud')!.count;
    expect(count(html, 'class="notes-row"')).toBe(fileRows);
  });

  it('opens Fragrantica links in a new tab without an opener', async () => {
    const html = await render('?family=rose&min=20');
    const links = [...html.matchAll(/<a class="notes-link" href="([^"]+)" target="_blank" rel="noopener noreferrer">/g)];
    expect(links.length).toBe(data.familyById.get('rose')!.count);
    for (const [, href] of links) expect(href).toMatch(/^https:\/\/www\.fragrantica\.com\/perfume\/[^"<>]+-\d+\.html$/);
  });

  it('says so when filters leave nothing', async () => {
    const html = await render('?family=oud&min=100000');
    expect(html).toContain('No perfumes match');
  });

  it('shows a loading state while a file is on its way', async () => {
    expect(await render('?family=oud', { prime: false })).toContain('notes-list" aria-hidden="true"');
  });

  it('labels families and exact notes apart in the suggestions', () => {
    const text = searchNotes(data, 'oud').map((s) => renderToStaticMarkup(<SuggestionLabel s={s} />).replace(/<[^>]+>/g, ''));
    expect(text[0]).toMatch(/^Oud — family · 5 variants\d+ perfumes$/);
    expect(text).toContain(`Cambodian Oud · in Oud${data.noteByName.get('Cambodian Oud')!.count} perfumes`);
    expect(text).toContain(`Oud · in Oud${data.noteByName.get('Oud')!.count} perfumes`);
  });

  it('shows the accord as a second bar, so rows tied at weight 100 still differ', () => {
    const r = (accord: number): NoteRow => [1, 'P', 'B', 2020, 'u', 4, 100, 100, 'Oud', 'b', accord, [25, 25, 25, 25], 'B/P'];
    const strong = renderToStaticMarkup(<ResultRow rank={1} row={r(100)} accord="oud" showMatched />);
    const weak = renderToStaticMarkup(<ResultRow rank={2} row={r(20)} accord="oud" showMatched />);
    expect(strong).toContain('notes-bar-accord');
    expect(strong).toMatch(/oud accord <span class="notes-digits">100</);
    expect(weak).toMatch(/oud accord <span class="notes-digits">20</);
    expect(weak).toMatch(/notes-bar-accord[^>]*><span style="width:20%"/);
    expect(renderToStaticMarkup(<ResultRow rank={1} row={r(0)} accord={null} showMatched />)).not.toContain('notes-bar-accord');
  });

  it('labels a single note\'s accord from the index', async () => {
    const html = await render('?note=Cambodian+Oud&min=20');
    expect(html).toContain('notes-bar-accord');
    expect(html).toMatch(/oud accord <span class="notes-digits">\d+</);
  });

  it('renders scraped strings as text, never markup', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const html = renderToStaticMarkup(
      <ol>
        <ResultRow
          rank={1}
          row={[1, evil, evil, 2020, 'u', 4, 100, 80, evil, 'b', 0, [25, 25, 25, 25], 'A/"><script>alert(1)</script>']}
          accord={null}
          showMatched
        />
      </ol>,
    );
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('drops a non-https source link', () => {
    const raw = JSON.parse(readFileSync(join(FIXTURE, 'index-fixture.json'), 'utf8')) as NotesIndex;
    raw.source.url = 'javascript:alert(1)';
    const html = renderToStaticMarkup(
      <StaticRouter location="/r/ABC/notes">
        <NotesExplorer data={prepareIndex(raw)} />
      </StaticRouter>,
    );
    expect(html).not.toContain('javascript:');
    expect(html).toContain('“Fragrantica Perfumes” dataset');
  });
});
