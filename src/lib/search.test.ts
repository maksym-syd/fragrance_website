import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { familiesForTable } from './families';
import type { ProfileCompositionFile, ProfileCoreFile } from './fragrantica-format';
import { decodeProfiles } from './profiles';
import {
  AVERAGE_PRIOR, EMPTY_STATE, effectiveSort, searchTable, leanOf, orderFor, parseNoteCond, readSearchParams, roomMarks, runSearch, searchFromNotesParams,
  suggestNames, suggestPicks, walkOrder, weightsFor, writeSearchParams, type SearchState,
} from './search';

const read = <T,>(name: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8')) as T;
const profiles = decodeProfiles(read<ProfileCoreFile>('table-core-fixture.json'), read<ProfileCompositionFile>('table-composition-fixture.json'));
const t = profiles.table;
const q = (query: string) => readSearchParams(new URLSearchParams(query));
const run = (query: string, ctx = {}) => runSearch(t, profiles.byId, q(query), ctx);
const ids = (rows: number[]) => rows.map((r) => t.id[r]);
const all = Array.from({ length: t.size }, (_, r) => r);

/** Checks rows are ordered by key in `dir`, missing (NaN) keys last, ties by votes desc then id asc. */
function expectOrdered(rows: number[], key: (r: number) => number, dir: 'asc' | 'desc') {
  const sign = dir === 'asc' ? 1 : -1;
  for (let i = 1; i < rows.length; i++) {
    const [a, b] = [rows[i - 1], rows[i]];
    const [ka, kb] = [key(a), key(b)];
    if (Number.isNaN(ka)) {
      expect(Number.isNaN(kb)).toBe(true);
      continue;
    }
    if (Number.isNaN(kb)) continue;
    if (ka !== kb) expect(sign * (kb - ka)).toBeGreaterThan(0);
    else expect(t.votes[a] > t.votes[b] || (t.votes[a] === t.votes[b] && t.id[a] < t.id[b])).toBe(true);
  }
}

describe('families from the table', () => {
  it('groups original note names, which stay distinct', () => {
    const f = familiesForTable(t);
    expect(f.byId.get('oud')!.members.sort()).toEqual(['Agarwood (Oud)', 'Cambodian Oud', 'Indian Oud', 'Oud']);
    expect(f.byId.get('oud')!.accord).toBe('oud');
    expect(t.notes).toContain('Cambodian Oud');
  });
});

describe('URL state', () => {
  it('round-trips every field', () => {
    const s: SearchState = {
      ...EMPTY_STATE,
      q: 'café atlas',
      notes: [{ ref: '~oud', min: 70, pos: null }, { ref: 'Agarwood (Oud)', min: 40, pos: 'b' }],
      xNotes: ['Vanilla'],
      accords: [{ accord: 'rose', min: 30 }],
      xAccords: ['citrus'],
      gender: 'u', lean: 'm', yearFrom: 1990, yearTo: 2010, minRating: 3.8, minVotes: 100,
      minLongevity: 3.5, minSillage: 2.5, minValue: 3, season: 'winter', time: 'night',
      brands: ['Maison Exemple'], perfumers: ['A. Fixture'], room: 'unranked', like: 900004,
      sort: 'n:~oud', dir: 'asc', show: 100,
    };
    const url = writeSearchParams(s);
    expect(readSearchParams(new URLSearchParams(url.toString()))).toEqual(s);
  });

  it('leaves defaults out', () => {
    expect(writeSearchParams(EMPTY_STATE).toString()).toBe('');
    expect(writeSearchParams({ ...EMPTY_STATE, notes: [{ ref: 'Rose', min: 1, pos: null }] }).toString()).toBe('n=Rose');
  });

  it('keeps note names with any characters and parses weight and position from the end', () => {
    expect(parseNoteCond('Agarwood (Oud):70:b')).toEqual({ ref: 'Agarwood (Oud)', min: 70, pos: 'b' });
    expect(parseNoteCond('Rose')).toEqual({ ref: 'Rose', min: 1, pos: null });
    expect(parseNoteCond('~oud:250')).toEqual({ ref: '~oud', min: 100, pos: null });
    expect(parseNoteCond('')).toBeNull();
  });

  it('drops malformed values instead of failing', () => {
    const s = q('g=x&y=19-20&r=9&v=-3&season=monsoon&sort=bogus&dir=up&show=7&like=abc&room=maybe');
    expect(s).toEqual(EMPTY_STATE);
  });

  it('maps old Notes-tab links to a search', () => {
    expect(searchFromNotesParams(new URLSearchParams('family=oud&min=200&g=m&season=winter&pos=b&sort=votes')).toString())
      .toBe('n=%7Eoud%3A1%3Ab&g=m&v=200&season=winter&sort=votes');
    expect(searchFromNotesParams(new URLSearchParams('family=oud&only=Cambodian+Oud')).toString()).toBe('n=Cambodian+Oud&v=50');
    expect(searchFromNotesParams(new URLSearchParams('note=Rose&sort=weight')).toString()).toBe('n=Rose&v=50');
    expect(searchFromNotesParams(new URLSearchParams('')).toString()).toBe('v=50');
  });
});

describe('sorting', () => {
  it.each(['votes', 'rating', 'year', 'longevity', 'sillage', 'value', 'popularity', 'winter', 'day'] as const)('%s in both directions', (field) => {
    const shrink = (col: Uint16Array, n: (r: number) => number) => {
      const present = all.filter((r) => col[r]);
      const mean = present.reduce((a, r) => a + col[r], 0) / present.length;
      return (r: number) => (col[r] ? (col[r] * n(r) + mean * AVERAGE_PRIOR) / (n(r) + AVERAGE_PRIOR) : NaN);
    };
    const voters = (r: number) => t.people[r] || t.votes[r];
    const key = (r: number) => {
      const v = {
        votes: t.votes[r], rating: shrink(t.rating, (x) => t.votes[x])(r), year: t.year[r] || NaN,
        longevity: shrink(t.longevity, voters)(r), sillage: shrink(t.sillage, voters)(r), value: shrink(t.priceValue, voters)(r),
        popularity: t.have[r] + t.had[r] + t.want[r] || NaN,
        winter: t.seasons[r * 4] + t.seasons[r * 4 + 1] + t.seasons[r * 4 + 2] + t.seasons[r * 4 + 3] ? t.seasons[r * 4] : NaN,
        day: t.day[r] >= 0 ? t.day[r] : NaN,
      }[field];
      return v;
    };
    for (const dir of ['asc', 'desc'] as const) {
      const res = run(`sort=${field}&dir=${dir}`);
      expect(res.rows).toHaveLength(t.size);
      expect(new Set(res.rows).size).toBe(t.size);
      expectOrdered(res.rows, key, dir);
    }
  });

  it('counts few-vote averages toward the mean when sorting, not when filtering', () => {
    // Synthetic: the same 4.9 average from 1 voter and from 10,000 voters.
    const a = profiles.byId.get(900004)!;
    const b = profiles.byId.get(900009)!;
    const saved = [t.rating[a], t.votes[a], t.rating[b], t.votes[b]];
    try {
      t.rating[a] = 490; t.votes[a] = 1; t.rating[b] = 480; t.votes[b] = 10000;
      const table = { ...t };
      const p2 = { table, byId: profiles.byId };
      const rows = runSearch(table, p2.byId, q('sort=rating')).rows;
      expect(rows.indexOf(b)).toBeLessThan(rows.indexOf(a));
      expect(runSearch(table, p2.byId, q('r=4.85')).rows).toContain(a);
    } finally {
      [t.rating[a], t.votes[a], t.rating[b], t.votes[b]] = saved;
    }
  });

  it('keeps ties most-voted first and missing values last in both directions', () => {
    const asc = run('sort=longevity&dir=asc').rows;
    const desc = run('sort=longevity&dir=desc').rows;
    const noRating = all.filter((r) => !t.longevity[r]);
    expect(noRating.length).toBeGreaterThan(0);
    expect(asc.slice(-noRating.length).sort()).toEqual(noRating.sort());
    expect(desc.slice(-noRating.length).sort()).toEqual(noRating.sort());
  });

  it('walks one cached order backwards by groups', () => {
    const o = orderFor(t, 'year')!;
    expect(orderFor(t, 'year')).toBe(o);
    const seen: number[] = [];
    walkOrder(o, 'desc', (r) => (seen.push(r), seen.length < 3));
    expect(seen).toHaveLength(3);
  });

  it('sorts names A→Z and Z→A', () => {
    const asc = run('sort=name').rows.map((r) => t.name[r]);
    const coll = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
    expect([...asc]).toEqual([...asc].sort(coll.compare));
    expect(effectiveSort(q('sort=name')).dir).toBe('asc');
    expect(run('sort=name&dir=desc').rows.map((r) => t.name[r])[0]).toBe(asc[asc.length - 1]);
  });

  it('sorts by a family’s weight, ties by the matching accord, and only rows that carry it are listed', () => {
    const w = weightsFor(t, '~oud')!;
    const res = run('n=~oud');
    expect(res.sort).toBe('n:~oud');
    expect(res.rows.length).toBe(all.filter((r) => w.w[r] > 0).length);
    for (let i = 1; i < res.rows.length; i++) expect(w.w[res.rows[i - 1]]).toBeGreaterThanOrEqual(w.w[res.rows[i]]);
    const up = run('n=~oud&dir=asc').rows;
    expect(w.w[up[0]]).toBe(Math.min(...res.rows.map((r) => w.w[r])));
  });

  it('defaults: like → match, a note → its weight, else popularity', () => {
    expect(effectiveSort(q('like=900004&n=Rose'))).toEqual({ sort: 'match', dir: 'desc' });
    expect(effectiveSort(q('a=rose'))).toEqual({ sort: 'a:rose', dir: 'desc' });
    expect(effectiveSort(q(''))).toEqual({ sort: 'popularity', dir: 'desc' });
  });

  it('falls back to popularity for an unknown note sort', () => {
    expect(run('sort=n:Nope').sort).toBe('popularity');
  });
});

describe('filters', () => {
  const every = (query: string, pred: (r: number) => boolean) => {
    const res = run(query).rows;
    expect(res.length).toBeGreaterThan(0);
    expect(res.every(pred)).toBe(true);
    expect(res.length).toBe(all.filter(pred).length);
  };

  it('notes with a minimum weight, ANDed', () => {
    const oud = weightsFor(t, '~oud')!.w;
    const rose = weightsFor(t, '~rose')!.w;
    every('n=~oud:70', (r) => oud[r] >= 70);
    const both = run('n=~oud:20&n=~rose:20').rows;
    expect(both.every((r) => oud[r] >= 20 && rose[r] >= 20)).toBe(true);
  });

  it('a family matches its strongest member and reports which one', () => {
    const w = weightsFor(t, '~oud')!;
    const r = profiles.byId.get(900004)!;
    expect(t.notes[w.via[r] - 1]).toBe('Cambodian Oud');
    expect(w.w[r]).toBe(93);
  });

  it('original note names stay separate from their family', () => {
    const cambodian = run('n=Cambodian Oud').rows;
    const family = run('n=~oud').rows;
    expect(cambodian.length).toBeLessThan(family.length);
    expect(cambodian.every((r) => family.includes(r))).toBe(true);
  });

  it('position narrows a note to top, heart or base', () => {
    const base = weightsFor(t, '~oud', 'b')!.w;
    every('n=~oud:1:b', (r) => base[r] > 0);
  });

  it('excludes notes and accords', () => {
    const vanilla = weightsFor(t, 'Vanilla')!.w;
    every('xn=Vanilla', (r) => vanilla[r] === 0);
    const hasCitrus = (r: number) => [...t.accId.subarray(t.accStart[r], t.accStart[r + 1])].includes(t.accords.indexOf('citrus'));
    every('xa=citrus', (r) => !hasCitrus(r));
  });

  it('accords with a minimum strength', () => {
    const rose = t.accords.indexOf('rose');
    const strength = (r: number) => {
      for (let i = t.accStart[r]; i < t.accStart[r + 1]; i++) if (t.accId[i] === rose) return t.accS[i];
      return 0;
    };
    every('a=rose:50', (r) => strength(r) >= 50);
  });

  it('scalars: gender, lean, years, rating, votes, longevity, sillage, value, season, day/night', () => {
    every('g=u', (r) => t.gender[r] === 2);
    every('lean=f', (r) => leanOf(t, r) === 'f');
    every('y=2015-2020', (r) => t.year[r] >= 2015 && t.year[r] <= 2020);
    every('y=2018-', (r) => t.year[r] >= 2018);
    every('r=3.5', (r) => t.rating[r] >= 350);
    every('v=1000', (r) => t.votes[r] >= 1000);
    every('lon=3', (r) => t.longevity[r] >= 300);
    every('sil=2.5', (r) => t.sillage[r] >= 250);
    every('val=3', (r) => t.priceValue[r] >= 300);
    every('season=winter', (r) => t.seasons[r * 4] >= 30);
    every('time=night', (r) => t.day[r] >= 0 && t.day[r] <= 40);
  });

  it('brand and perfumer', () => {
    every('brand=Maison Exemple', (r) => t.brands[t.brand[r]] === 'Maison Exemple');
    const p = t.perfumers.indexOf('A. Fixture');
    every('by=A. Fixture', (r) => [...t.perfId.subarray(t.perfStart[r], t.perfStart[r + 1])].includes(p));
  });

  it('text matches name, brand and perfumer, accents ignored', () => {
    expect(ids(run('q=cafe').rows).sort()).toEqual([900004, 900009]);
    expect(run('q=exemple cafe').rows.length).toBeGreaterThan(0);
    expect(run('q=fixture').rows.length).toBeGreaterThan(0);
  });

  it('typed text sorts by best match by default, like Add’s table search', () => {
    const res = run('q=amber orbit');
    expect(res.sort).toBe('relevance');
    expect(res.rows.map((r) => t.name[r])).toEqual(searchTable(t, 'amber orbit', 50).map((r) => t.name[r]));
    expect(t.name[res.rows[0]]).toBe('Amber Orbit');
    expect(run('q=amber orbit&dir=asc').rows).toEqual([...res.rows].reverse());
    // A note sort wins over relevance when both are set.
    expect(run('q=amber&n=~oud').sort).toBe('n:~oud');
  });

  it('matches perfumers too, ranked after name and brand matches', () => {
    const p = t.perfumers.indexOf('A. Fixture');
    const byPerfumer = run('q=a. fixture').rows;
    expect(byPerfumer.length).toBeGreaterThan(0);
    expect(byPerfumer.every((r) => [...t.perfId.subarray(t.perfStart[r], t.perfStart[r + 1])].includes(p) || /fixture/i.test(t.brands[t.brand[r]]))).toBe(true);
    expect(searchTable(t, 'a. fixture', 50).length).toBeLessThanOrEqual(byPerfumer.length);
  });

  it('room: only ranked, or only nobody-ranked', () => {
    const ranked = new Set([0, 5]);
    expect(run('room=ranked', { rankedRows: ranked }).rows.sort()).toEqual([0, 5]);
    expect(run('room=unranked', { rankedRows: ranked }).rows).toHaveLength(t.size - 2);
  });

  it('lists unknown notes and accords instead of failing', () => {
    const res = run('n=Unobtainium&a=zesty');
    expect(res.unknown).toEqual(['Unobtainium', 'zesty']);
    expect(res.rows).toHaveLength(t.size);
  });
});

describe('smells like', () => {
  it('ranks community links first, then similar notes, never the perfume itself; filters still apply', () => {
    const res = run('like=900004');
    const self = profiles.byId.get(900004)!;
    expect(res.likeRow).toBe(self);
    expect(res.rows).not.toContain(self);
    expect(ids(res.rows.slice(0, 3))).toEqual([900009, 900028, 900012]);
    expect(res.similar!.get(res.rows[3])!.source).toBe('notes');
    const filtered = run('like=900004&r=3.5');
    expect(filtered.rows.every((r) => t.rating[r] >= 350)).toBe(true);
    const byRating = run('like=900004&sort=rating').rows;
    expect(new Set(byRating)).toEqual(new Set(res.rows));
  });

  it('an unknown id gives no results', () => {
    const res = run('like=1');
    expect(res.likeRow).toBeNull();
    expect(res.rows).toEqual([]);
  });
});

describe('suggestions', () => {
  it('offers families, accords and original notes', () => {
    const picks = suggestPicks(t, 'oud');
    expect(picks[0]).toMatchObject({ kind: 'family', ref: '~oud' });
    expect(picks.map((p) => p.label)).toEqual(expect.arrayContaining(['oud', 'Agarwood (Oud)', 'Cambodian Oud']));
    expect(suggestPicks(t, 'agar')[0]).toMatchObject({ kind: 'note', ref: 'Agarwood (Oud)' });
  });

  it('names brands and perfumers', () => {
    expect(suggestNames(t, 'brand', 'exem')).toEqual(['Maison Exemple']);
    expect(suggestNames(t, 'brand', 'exem', ['Maison Exemple'])).toEqual([]);
    expect(suggestNames(t, 'perfumer', 'fix')).toEqual(['A. Fixture']);
  });
});

describe('roomMarks', () => {
  it('lists who ranked each row, best tier first', () => {
    const marks = roomMarks(
      [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
      [
        { member_id: 'm1', fragrance_id: 'a', tier: 'B' },
        { member_id: 'm2', fragrance_id: 'a', tier: 'S' },
        { member_id: 'm1', fragrance_id: 'c', tier: 'A' },
      ],
      [{ id: 'm1', display_name: 'Mksm' }, { id: 'm2', display_name: 'V' }],
      (f) => ({ a: 3, b: 4, c: null })[f.id] ?? null,
    );
    expect(marks.get(3)).toEqual([{ member: 'V', tier: 'S' }, { member: 'Mksm', tier: 'B' }]);
    expect(marks.has(4)).toBe(false);
    expect(marks.size).toBe(1);
  });
});

