import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteRow, NotesIndex } from './notes-format';
import { NOTES_INDEX } from './notes-manifest';
import {
  availableMembers,
  C,
  DEFAULT_FILTERS,
  filesFor,
  filterRows,
  fragranticaUrl,
  isSafeDataPath,
  loadNoteFile,
  loadNotesIndex,
  narrowToMembers,
  noteAccordLabel,
  peekNoteFile,
  peekNotesIndex,
  prepareIndex,
  readNotesParams,
  resetNotes,
  safeHttpsUrl,
  searchNotes,
  sortRows,
  suggestionKey,
  topSeasons,
  writeNotesParams,
  type NoteFilters,
} from './notes';

const INDEX: NotesIndex = {
  version: 1,
  generated: '2026-09-20',
  source: { name: 'Fragrantica Perfumes', url: 'https://www.kaggle.com/datasets/ledecanteur/fragrantica-perfumes', license: 'CC BY-NC-SA 4.0' },
  minVotes: 20,
  notes: [
    { name: 'Rose', file: 'n/rose.json', count: 900, families: ['rose'] },
    { name: 'Oud', file: 'n/oud.json', count: 500, families: ['oud'] },
    { name: 'Agarwood (Oud)', file: 'n/agarwood.json', count: 300, families: ['oud'] },
    { name: 'Cambodian Oud', file: 'n/cambodian.json', count: 40, families: ['oud'] },
    { name: 'Indian Oud', file: 'n/indian.json', count: 30, families: ['oud'] },
    { name: 'Rosé Wine', file: 'n/rose-wine.json', count: 12, families: [] },
    { name: 'Pink Pepper', file: 'n/pink-pepper.json', count: 700, families: [] },
    { name: 'Vanilla', file: 'n/vanilla.json', count: 800, families: [] },
  ],
  families: [
    { id: 'oud', label: 'Oud', members: ['Oud', 'Agarwood (Oud)', 'Cambodian Oud', 'Indian Oud', 'Indonesian Oud'], accord: 'oud', file: 'f/oud.json', count: 800 },
    { id: 'rose', label: 'Rose', members: ['Rose'], accord: 'rose', file: 'f/rose.json', count: 900 },
  ],
};
const data = prepareIndex(INDEX);

const row = (id: number, o: Partial<{ weight: number; votes: number; rating: number; matched: string; gender: NoteRow[4]; position: NoteRow[9]; accord: number; seasons: NoteRow[11] }> = {}): NoteRow => [
  id, `Perfume ${id}`, 'Brand', 2020, o.gender ?? 'u', o.rating ?? 4, o.votes ?? 100, o.weight ?? 50,
  o.matched ?? 'Oud', o.position ?? 'b', o.accord ?? 0, o.seasons ?? [25, 25, 25, 25], `Brand/Perfume-${id}`,
];

describe('searchNotes', () => {
  const labels = (q: string) =>
    searchNotes(data, q).map((s) => (s.kind === 'family' ? `family:${s.family.label}` : s.note.name));

  it('puts the family first, then the exact note, then variants', () => {
    expect(labels('oud')).toEqual(['family:Oud', 'Oud', 'Agarwood (Oud)', 'Cambodian Oud', 'Indian Oud']);
  });

  it('keeps every original name findable on its own', () => {
    expect(labels('cambodian')).toEqual(['Cambodian Oud', 'family:Oud']);
    expect(labels('agarwood')[0]).toBe('Agarwood (Oud)');
  });

  it('reports which member a family matched through', () => {
    const fam = searchNotes(data, 'indian').find((s) => s.kind === 'family');
    expect(fam).toMatchObject({ kind: 'family', via: 'Indian Oud' });
  });

  it('ignores case and accents both ways', () => {
    expect(labels('ROSÉ')).toEqual(['family:Rose', 'Rose', 'Rosé Wine']);
    expect(labels('rose wine')).toEqual(['Rosé Wine']);
  });

  it('attaches the families a note belongs to', () => {
    const s = searchNotes(data, 'cambodian')[0];
    expect(s.kind === 'note' && s.families.map((f) => f.id)).toEqual(['oud']);
  });

  it('lists families first for an empty query, and respects the limit', () => {
    expect(labels('').slice(0, 3)).toEqual(['family:Rose', 'family:Oud', 'Rose']);
    expect(searchNotes(data, '', 2)).toHaveLength(2);
    expect(searchNotes(data, 'zzz')).toEqual([]);
  });

  it('gives families and notes distinct keys even with the same name', () => {
    const keys = searchNotes(data, 'oud').map(suggestionKey);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('filterRows', () => {
  const rows = [
    row(1, { votes: 10 }),
    row(2, { votes: 60, gender: 'm', position: 't' }),
    row(3, { votes: 5000, gender: 'f', seasons: [60, 10, 5, 25] }),
    row(4, { votes: 300, seasons: [0, 0, 0, 0], position: 'f' }),
  ];
  const ids = (f: Partial<NoteFilters>) => filterRows(rows, { ...DEFAULT_FILTERS, ...f }).map((r) => r[C.id]);

  it('applies the default 50-vote floor', () => expect(ids({})).toEqual([2, 3, 4]));
  it('filters by gender', () => expect(ids({ gender: 'f' })).toEqual([3]));
  it('treats a season as on at a 25% share, never with no votes', () => {
    expect(ids({ season: 'winter' })).toEqual([2, 3]);
    expect(ids({ season: 'autumn' })).toEqual([2, 3]);
    expect(ids({ season: 'summer' })).toEqual([2]);
  });
  it('filters by position and leaves out flat-pyramid rows', () => {
    expect(ids({ position: 't' })).toEqual([2]);
    expect(ids({ position: 'b' })).toEqual([3]);
  });
});

describe('sortRows', () => {
  const rows = [row(1, { weight: 50, votes: 10, rating: 4.5 }), row(2, { weight: 90, votes: 5, rating: 3 }), row(3, { weight: 50, votes: 900, rating: 4.5 })];
  it('sorts by prominence, then votes', () => expect(sortRows(rows, 'weight').map((r) => r[0])).toEqual([2, 3, 1]));
  it('sorts by votes', () => expect(sortRows(rows, 'votes').map((r) => r[0])).toEqual([3, 1, 2]));
  it('sorts by rating, then votes', () => expect(sortRows(rows, 'rating').map((r) => r[0])).toEqual([3, 1, 2]));
  it('does not reorder the shared input', () => {
    sortRows(rows, 'votes');
    expect(rows.map((r) => r[0])).toEqual([1, 2, 3]);
  });
});

describe('narrowToMembers', () => {
  // Perfume 1: Oud 90 + Cambodian 60, so the family file lists it as Oud.
  const family = [row(1, { matched: 'Oud', weight: 90, accord: 77 }), row(2, { matched: 'Indian Oud', weight: 70, accord: 40 })];
  const oud = [row(1, { matched: 'Oud', weight: 90, accord: 77 })];
  const cambodian = [row(1, { matched: 'Cambodian Oud', weight: 60, accord: 0 })];
  const indian = [row(2, { matched: 'Indian Oud', weight: 70, accord: 0 }), row(3, { matched: 'Indian Oud', weight: 80 })];

  it('keeps a perfume whose strongest member is switched off', () => {
    const out = narrowToMembers(family, [cambodian, indian], ['Cambodian Oud', 'Indian Oud']);
    expect(out.map((r) => [r[C.id], r[C.matched], r[C.weight]])).toEqual([
      [3, 'Indian Oud', 80],
      [2, 'Indian Oud', 70],
      [1, 'Cambodian Oud', 60],
    ]);
  });

  it("takes accord strength from the family row, 0 if the family file doesn't have it", () => {
    const out = narrowToMembers(family, [cambodian, indian], ['Cambodian Oud', 'Indian Oud']);
    expect(Object.fromEntries(out.map((r) => [r[C.id], r[C.accord]]))).toEqual({ 1: 77, 2: 40, 3: 0 });
  });

  it('picks the strongest switched-on member and does not mutate cached rows', () => {
    const out = narrowToMembers(family, [oud, cambodian], ['Oud', 'Cambodian Oud']);
    expect(out.map((r) => r[C.matched])).toEqual(['Oud']);
    expect(cambodian[0][C.accord]).toBe(0);
  });
});

describe('URL state', () => {
  it('round-trips a narrowed family with filters', () => {
    const state = {
      selection: { kind: 'family' as const, id: 'oud' },
      members: ['Cambodian Oud', 'Indian Oud'],
      filters: { minVotes: 200, gender: 'm' as const, season: 'winter' as const, position: 'b' as const, sort: 'votes' as const },
    };
    expect(readNotesParams(writeNotesParams(state), data)).toEqual(state);
  });

  it('leaves defaults out of the URL', () => {
    expect(writeNotesParams({ selection: { kind: 'note', name: 'Agarwood (Oud)' }, members: null, filters: DEFAULT_FILTERS }).toString()).toBe(
      'note=Agarwood+%28Oud%29',
    );
  });

  it('falls back to defaults for junk, unknown names and "all members"', () => {
    const s = readNotesParams(new URLSearchParams('family=nope&min=-3&g=x&sort=evil'), data);
    expect(s).toEqual({ selection: null, members: null, filters: DEFAULT_FILTERS });
    const all = readNotesParams(new URLSearchParams('family=rose&only=Rose&only=Bogus'), data);
    expect(all.members).toBeNull();
  });
});

describe('members without a file of their own', () => {
  const oud = data.familyById.get('oud')!;
  it('are left out of the pickable members', () => {
    expect(availableMembers(data, oud)).toEqual(['Oud', 'Agarwood (Oud)', 'Cambodian Oud', 'Indian Oud']);
  });
  it('count as "all" when every pickable member is on, and are dropped from a narrowed URL', () => {
    const all = readNotesParams(new URLSearchParams('family=oud&only=Oud&only=Agarwood+(Oud)&only=Cambodian+Oud&only=Indian+Oud'), data);
    expect(all.members).toBeNull();
    const some = readNotesParams(new URLSearchParams('family=oud&only=Indonesian+Oud&only=Indian+Oud'), data);
    expect(some.members).toEqual(['Indian Oud']);
    expect(readNotesParams(new URLSearchParams('family=oud&only=Indonesian+Oud'), data).members).toBeNull();
  });
});

describe('noteAccordLabel', () => {
  const note = (name: string) => data.noteByName.get(name)!;
  it("uses the family's accord for a variant", () => expect(noteAccordLabel(data, note('Cambodian Oud'))).toBe('oud'));
  it('uses the note itself when it names the accord', () => expect(noteAccordLabel(data, note('Rose'))).toBe('rose'));
  it('falls back to the note name without a family', () => expect(noteAccordLabel(data, note('Vanilla'))).toBe('vanilla'));
});

describe('filesFor', () => {
  it('needs the family file, plus member files only when narrowed', () => {
    expect(filesFor(data, { kind: 'family', id: 'oud' }, null)).toEqual(['f/oud.json']);
    expect(filesFor(data, { kind: 'family', id: 'oud' }, ['Indian Oud'])).toEqual(['f/oud.json', 'n/indian.json']);
    expect(filesFor(data, { kind: 'note', name: 'Pink Pepper' }, null)).toEqual(['n/pink-pepper.json']);
    expect(filesFor(data, null, null)).toEqual([]);
  });
});

describe('helpers', () => {
  it('topSeasons lists seasons at 25%+, strongest first', () => {
    expect(topSeasons(row(1, { seasons: [10, 30, 45, 15] }))).toEqual(['summer', 'spring']);
    expect(topSeasons(row(1, { seasons: [0, 0, 0, 0] }))).toEqual([]);
  });

  it('builds Fragrantica links from id + encoded slug only', () => {
    expect(fragranticaUrl(9828, 'Creed/Aventus')).toBe('https://www.fragrantica.com/perfume/Creed/Aventus-9828.html');
    expect(fragranticaUrl(1, 'Brand/"><script>')).toBe('https://www.fragrantica.com/perfume/Brand/%22%3E%3Cscript%3E-1.html');
    expect(fragranticaUrl(1, '../../evil')).toBeNull();
    expect(fragranticaUrl(-1, 'A/B')).toBeNull();
    expect(fragranticaUrl(1.5, 'A/B')).toBeNull();
  });

  it('only lets https URLs through', () => {
    expect(safeHttpsUrl('https://www.kaggle.com/x')).toBe('https://www.kaggle.com/x');
    expect(safeHttpsUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpsUrl('http://example.com')).toBeNull();
    expect(safeHttpsUrl('not a url')).toBeNull();
  });

  it('accepts only plain relative json paths', () => {
    expect(isSafeDataPath('n/agarwood-oud-1a2b3c.json')).toBe(true);
    expect(isSafeDataPath('index-abc.json')).toBe(true);
    expect(isSafeDataPath('../secret.json')).toBe(false);
    expect(isSafeDataPath('/abs.json')).toBe(false);
    expect(isSafeDataPath('https://evil.example/x.json')).toBe(false);
    expect(isSafeDataPath('n/x.js')).toBe(false);
  });

  it('rejects an index in an unknown format', () => {
    expect(() => prepareIndex({ version: 2 } as unknown as NotesIndex)).toThrow(/format/);
  });
});

describe('loading', () => {
  beforeEach(() => resetNotes());
  const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

  it('fetches the index once from /notes/ and shares it', async () => {
    const fetcher = vi.fn(() => ok(INDEX));
    const [a, b] = await Promise.all([loadNotesIndex(fetcher as typeof fetch), loadNotesIndex(fetcher as typeof fetch)]);
    expect(a).toBe(b);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(`/notes/${NOTES_INDEX}`);
    expect(peekNotesIndex()).toBe(a);
  });

  it("doesn't cache a failure", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response('', { status: 500 })).mockImplementation(() => ok(INDEX));
    await expect(loadNotesIndex(fetcher)).rejects.toThrow(/500/);
    await expect(loadNotesIndex(fetcher)).resolves.toBeTruthy();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('caches note files per path and exposes them for a synchronous peek', async () => {
    const rows = [row(1)];
    const fetcher = vi.fn(() => ok({ rows }));
    expect(peekNoteFile('f/oud.json')).toBeUndefined();
    await loadNoteFile('f/oud.json', fetcher as typeof fetch);
    await loadNoteFile('f/oud.json', fetcher as typeof fetch);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(peekNoteFile('f/oud.json')).toEqual(rows);
  });

  it('refuses unsafe paths without fetching', async () => {
    const fetcher = vi.fn();
    await expect(loadNoteFile('../x.json', fetcher)).rejects.toThrow(/Bad notes file path/);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
