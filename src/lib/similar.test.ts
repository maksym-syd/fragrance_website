import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ProfileCompositionFile, ProfileCoreFile } from './fragrantica-format';
import { decodeProfiles } from './profiles';
import { communityLinks, KNOWN_BONUS, MIN_SCORE, noteSimilarity, similarTo } from './similar';

const read = <T,>(name: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8')) as T;
const core = read<ProfileCoreFile>('table-core-fixture.json');
const comp = read<ProfileCompositionFile>('table-composition-fixture.json');
const profiles = decodeProfiles(core, comp);
const t = profiles.table;
const row = (fid: number) => profiles.byId.get(fid)!;

describe('noteSimilarity', () => {
  it('is 1 for a perfume with itself, symmetric, and between 0 and 1', () => {
    const a = row(900004);
    expect(noteSimilarity(t, a, a)).toBeCloseTo(1, 5);
    for (let b = 0; b < t.size; b++) {
      const s = noteSimilarity(t, a, b);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(1);
      expect(noteSimilarity(t, b, a)).toBeCloseTo(s, 5);
    }
  });

  it('lets families match different spellings of one material', () => {
    // A synthetic pair: one has only Cambodian Oud, the other only Agarwood (Oud); same accords.
    const notes = comp.notes;
    const two: ProfileCompositionFile = {
      ...comp, size: 2,
      noteN: [1, 1], noteId: [notes.indexOf('Cambodian Oud'), notes.indexOf('Agarwood (Oud)')], noteW: [100, 100], notePos: [2, 2],
      simN: [0, 0], simRow: [], simUp: [], simDown: [],
    };
    const c2 = slice(core, [0, 1]);
    c2.accN = [0, 0]; c2.accId = []; c2.accS = [];
    const p = decodeProfiles(c2, two);
    const s = noteSimilarity(p.table, 0, 1);
    expect(s).toBeGreaterThan(0.6); // the family carries it
    expect(s).toBeLessThan(1); // the exact notes differ
  });
});

describe('communityLinks', () => {
  it('counts links in both directions', () => {
    const a = row(900004);
    const links = communityLinks(t, a);
    for (let i = t.simStart[a]; i < t.simStart[a + 1]; i++) expect(links.has(t.simRow[i])).toBe(true);
    for (let r = 0; r < t.size; r++) {
      for (let i = t.simStart[r]; i < t.simStart[r + 1]; i++) if (t.simRow[i] === a) expect(links.has(r)).toBe(true);
    }
    expect(links.has(a)).toBe(false);
  });
});

describe('similarTo', () => {
  it('community first by up votes, then notes by score (with a small bonus for well-voted), no duplicates, never itself', () => {
    const a = row(900004);
    const hits = similarTo(t, a, { minScore: 0.35 });
    const firstNotes = hits.findIndex((h) => h.source === 'notes');
    expect(firstNotes).toBeGreaterThan(0);
    expect(hits.slice(firstNotes).every((h) => h.source === 'notes' && h.score >= 0.35)).toBe(true);
    expect(similarTo(t, a).every((h) => h.source === 'community' || h.score >= MIN_SCORE)).toBe(true);
    for (let i = 1; i < firstNotes; i++) expect(hits[i - 1].up).toBeGreaterThanOrEqual(hits[i].up);
    const rank = (i: number) => hits[i].score + KNOWN_BONUS * Math.log10(t.votes[hits[i].row]);
    for (let i = firstNotes + 1; i < hits.length; i++) expect(rank(i - 1)).toBeGreaterThanOrEqual(rank(i));
    expect(new Set(hits.map((h) => h.row)).size).toBe(hits.length);
    expect(hits.some((h) => h.row === a)).toBe(false);
  });

  it('caps the notes list', () => {
    const hits = similarTo(t, row(900004), { max: 2, minScore: 0 });
    expect(hits.filter((h) => h.source === 'notes')).toHaveLength(2);
  });
});

/** The first `rows` rows of the core fixture, with every column cut to match. */
function slice(c: ProfileCoreFile, rows: number[]): ProfileCoreFile {
  const pick = <T,>(xs: T[], per = 1) => rows.flatMap((r) => xs.slice(r * per, r * per + per));
  return {
    ...c,
    idDelta: rows.map((r, i) => (i === 0 ? c.idDelta.slice(0, r + 1).reduce((a, b) => a + b, 0) : 1)),
    name: pick(c.name), slugFix: [], brand: pick(c.brand), year: pick(c.year), collection: pick(c.collection), gender: pick(c.gender),
    rating: pick(c.rating), votes: pick(c.votes), longevity: pick(c.longevity), sillage: pick(c.sillage), priceValue: pick(c.priceValue),
    people: pick(c.people), genderVotes: pick(c.genderVotes, 5), seasons: pick(c.seasons, 4), day: pick(c.day), have: pick(c.have),
    had: pick(c.had), want: pick(c.want), perfN: rows.map(() => 0), perfId: [], accN: rows.map(() => 0), accId: [], accS: [],
  };
}
