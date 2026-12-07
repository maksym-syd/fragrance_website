import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  buildFamilies, buildNotes, compareRows, familiesMarkdown, selectRows, type Perfume, headBase, mergeNotes, parseWeighted, readPerfumes, seasonPercents, slugify,
} from '../../scripts/lib/fragrantica';
import type { NoteFile, NoteRow } from './notes-format';

const csv = readFileSync(new URL('./__fixtures__/fragrantica-sample.csv', import.meta.url), 'utf8');
const opts = { generated: '2026-09-20', minVotes: 20, cap: 600, familyCap: 600, minPerfumes: 1 };

describe('parseWeighted', () => {
  it('splits on the last colon, so names may contain colons', () => {
    expect(parseWeighted('Rose: Damask:10|Oud:100')).toEqual([{ name: 'Rose: Damask', weight: 10 }, { name: 'Oud', weight: 100 }]);
    expect(parseWeighted('')).toEqual([]);
  });

  it('rejects entries without a weight', () => {
    expect(() => parseWeighted('Rose:abc')).toThrow();
    expect(() => parseWeighted('Rose')).toThrow();
    expect(() => parseWeighted('Rose:101')).toThrow();
  });
});

describe('mergeNotes', () => {
  it('keeps the highest weight and its position when a note repeats', () => {
    const m = mergeNotes([['t', [{ name: 'Oud', weight: 70 }]], ['b', [{ name: 'Oud', weight: 80 }]], ['m', [{ name: 'Rose', weight: 5 }]]]);
    expect(m.get('Oud')).toEqual({ weight: 80, position: 'b' });
    expect(m.get('Rose')).toEqual({ weight: 5, position: 'm' });
  });
});

describe('seasonPercents', () => {
  it('rounds to integer percentages, zeros without votes', () => {
    expect(seasonPercents([1, 1, 1, 1])).toEqual([25, 25, 25, 25]);
    expect(seasonPercents([0, 0, 0, 0])).toEqual([0, 0, 0, 0]);
  });
});

describe('readPerfumes', () => {
  it('skips malformed and unvoted rows and counts them', () => {
    const { perfumes, stats } = readPerfumes(csv);
    expect(stats).toEqual({ rows: 7, malformed: 1, unvoted: 1, perfumes: 5 });
    const m7 = perfumes.find((p) => p.id === 1031)!;
    expect(m7).toMatchObject({ name: 'M7', brand: 'Yves Saint Laurent', year: 2002, gender: 'm', rating: 4.39, votes: 3726, slug: 'Yves-Saint-Laurent/M7' });
    expect(m7.seasons).toEqual([44, 13, 6, 36]);
    expect(m7.accords.get('oud')).toBe(100);
    expect(perfumes.find((p) => p.id === 2)).toMatchObject({ year: 0, gender: 'f', seasons: [0, 0, 0, 0] });
  });
});

describe('families', () => {
  const bases = new Map([['rose', 'Rose'], ['oud', 'Oud'], ['vanilla', 'Vanilla'], ['orange', 'Orange']]);

  it('uses the head noun, parentheses and skips form words', () => {
    expect(headBase('Bulgarian Rose', bases)).toBe('Rose');
    expect(headBase('Agarwood (Oud)', bases)).toBe('Oud');
    expect(headBase('Vanilla Absolute', bases)).toBe('Vanilla');
    expect(headBase('Orange Blossom', bases)).toBeNull();
    expect(headBase('Rosewood', bases)).toBeNull();
    expect(headBase('Cloudberry', bases)).toBeNull();
  });

  it('applies aliases and exclusions and drops one-member families', () => {
    const counts = new Map([
      ['Rose', 900], ['Turkish Rose', 50], ['Rock rose', 30], ['Rose Petals', 10], ['Baie Rose', 5],
      ['Agarwood (Oud)', 500], ['Agarwood', 100], ['Indian Oud', 20], ['Cloudberry', 9],
      ['Orange', 300], ['Mock Orange', 4], ['Lily-of-the-Valley', 400], ['Lily', 300],
    ]);
    const fams = buildFamilies(counts, ['oud', 'rose']);
    const by = Object.fromEntries(fams.map((f) => [f.id, f]));
    expect(by.oud).toEqual({ id: 'oud', label: 'Oud', members: ['Agarwood (Oud)', 'Agarwood', 'Indian Oud'], accord: 'oud' });
    expect(by.rose.members).toEqual(['Rose', 'Turkish Rose', 'Rose Petals']);
    expect(by.orange).toBeUndefined(); // Mock Orange excluded, so Orange alone
    expect(by.lily).toBeUndefined(); // Lily-of-the-Valley is its own word
  });
});

describe('slugify', () => {
  it('makes ASCII file names', () => {
    expect(slugify('Agarwood (Oud)')).toBe('agarwood-oud');
    expect(slugify('Fleur d’Oranger Crème')).toBe('fleur-d-oranger-creme');
    expect(slugify('沉香')).toBe('note');
  });
});

describe('buildNotes', () => {
  const { perfumes } = readPerfumes(csv);
  const out = buildNotes(perfumes, opts);
  const file = (path: string) => JSON.parse(out.files.get(path)!) as NoteFile;

  it('is deterministic', () => {
    const again = buildNotes([...perfumes].reverse(), opts);
    expect(again.indexBody).toBe(out.indexBody);
    expect([...again.files]).toEqual([...out.files]);
    expect(out.indexFile).toMatch(/^index-[0-9a-f]{10}\.json$/);
  });

  it('writes note files with the contract row layout, sorted by weight then votes', () => {
    const ref = out.index.notes.find((n) => n.name === 'Agarwood (Oud)')!;
    expect(ref.file).toMatch(/^n\/agarwood-oud-[0-9a-f]{8}\.json$/);
    expect(ref.families).toEqual(['oud']);
    const rows = file(ref.file).rows;
    expect(rows.map((r) => r[0])).toEqual([1031, 15231]); // same weight, more votes first; 19-vote and unvoted rows left out
    const expected: NoteRow = [1031, 'M7', 'Yves Saint Laurent', 2002, 'm', 4.39, 3726, 100, 'Agarwood (Oud)', 'm', 100, [44, 13, 6, 36], 'Yves-Saint-Laurent/M7'];
    expect(rows[0]).toEqual(expected);
  });

  it('names the accord each note file measures: its own, else its family\'s, else null', () => {
    const accordOf = Object.fromEntries(out.index.notes.map((n) => [n.name, n.accord]));
    expect(accordOf).toMatchObject({ Rose: 'rose', 'Agarwood (Oud)': 'oud', 'Indian Oud': 'oud', Cloudberry: null });
  });

  it('ranks ties at weight 100 by accord strength, then votes, then id', () => {
    const r = (id: number, weight: number, accord: number, votes: number): NoteRow =>
      [id, 'x', 'y', 0, 'u', 4, votes, weight, 'Oud', 'b', accord, [0, 0, 0, 0], 'y/x'];
    const rows = [r(1, 100, 20, 9000), r(2, 100, 92, 50), r(3, 95, 100, 9999), r(4, 100, 92, 50), r(5, 100, 92, 60)];
    expect(rows.sort(compareRows).map((x) => x[0])).toEqual([5, 2, 4, 1, 3]);
  });

  it('chooses rows by weight then votes, but writes them by weight then accord', () => {
    // Four roses tied at weight 100. The cap keeps the two most-voted, even though the other two
    // have stronger rose accords; the kept rows are then shown strongest accord first.
    const p = (id: number, votes: number, accord: number, notes: [string, number][]): Perfume => ({
      id, slug: `T/P-${id}`, name: `P${id}`, brand: 'T', year: 2020, gender: 'u', rating: 4, votes,
      seasons: [25, 25, 25, 25], accords: new Map([['rose', accord]]),
      notes: new Map(notes.map(([n, w]) => [n, { weight: w, position: 'm' as const }])),
    });
    const tied = [
      p(1, 5000, 30, [['Rose', 100]]),
      p(2, 4000, 50, [['Rose', 100], ['Bulgarian Rose', 40]]),
      p(3, 100, 100, [['Rose', 100]]),
      p(4, 50, 99, [['Rose', 100], ['Bulgarian Rose', 90]]),
      p(5, 9000, 100, [['Rose', 80]]),
    ];
    const built = buildNotes(tied, { ...opts, cap: 2, familyCap: 3, minPerfumes: 1 });
    const ids = (path: string) => (JSON.parse(built.files.get(path)!) as NoteFile).rows.map((r) => r[0]);
    expect(ids(built.index.notes.find((n) => n.name === 'Rose')!.file)).toEqual([2, 1]);
    const rose = built.index.families.find((f) => f.id === 'rose')!;
    expect(ids(rose.file)).toEqual([3, 2, 1]); // 4 (accord 99, 50 votes) is cut, 5 (weight 80) too
  });

  it('keeps the two orders apart', () => {
    const r = (id: number, weight: number, accord: number, votes: number): NoteRow =>
      [id, 'x', 'y', 0, 'u', 4, votes, weight, 'Oud', 'b', accord, [0, 0, 0, 0], 'y/x'];
    const rows = [r(1, 100, 20, 9000), r(2, 100, 92, 50), r(3, 95, 100, 9999)];
    expect([...rows].sort(selectRows).map((x) => x[0])).toEqual([1, 2, 3]);
    expect([...rows].sort(compareRows).map((x) => x[0])).toEqual([2, 1, 3]);
  });

  it('only lists perfumes whose weight for the note is above 0', () => {
    expect(out.index.notes.find((n) => n.name === 'Musk')).toBeUndefined();
  });

  it('builds family files from the strongest member', () => {
    const oud = out.index.families.find((f) => f.id === 'oud')!;
    expect(oud.members).toEqual(['Agarwood (Oud)', 'Indian Oud']);
    const rows = file(oud.file).rows;
    expect(rows.map((r) => [r[0], r[7], r[8], r[9], r[10]])).toEqual([
      [1031, 100, 'Agarwood (Oud)', 'm', 100],
      [15231, 100, 'Agarwood (Oud)', 'f', 100],
      [2, 80, 'Indian Oud', 'b', 20],
    ]);
    const rose = out.index.families.find((f) => f.id === 'rose')!;
    expect(rose.accord).toBe('rose');
    expect(file(rose.file).rows.map((r) => [r[0], r[8]])).toEqual([[15231, 'Rose'], [5, 'Rose'], [1031, 'Rose']]);
  });

  it('caps files and honours minPerfumes', () => {
    const small = buildNotes(perfumes, { ...opts, cap: 1, familyCap: 2, minPerfumes: 2 });
    const oud = small.index.families.find((f) => f.id === 'oud')!;
    expect(oud.count).toBe(2);
    expect(JSON.parse(small.files.get(oud.file)!).rows).toHaveLength(2);
    expect(small.index.notes.map((n) => [n.name, n.count])).toEqual([['Rose', 1], ['Agarwood (Oud)', 1], ['Cloudberry', 1]]);
  });

  it('lists families in the review document', () => {
    expect(familiesMarkdown(out)).toContain('| Oud | oud | 3 | Agarwood (Oud) (2), Indian Oud (1) |');
  });
});
