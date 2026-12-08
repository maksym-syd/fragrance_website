import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SYN_FAMILIES, syntheticShards } from './__fixtures__/synthetic-table';
import type { ProfileCompositionFile, ProfileCoreFile } from './fragrantica-format';
import { indexRankings, type RankingLike, type Tier } from './overlap';
import { familiesForTable } from './families';
import { decodeProfiles } from './profiles';
import {
  allTastes, blindSpots, excludedRows, MIN_RATING, MIN_VOTES, preferences, rankedRoomRows, recommend, scoreAll, shrunkRating, whyText,
} from './recommend';
import { findTag, PRESENT, tagVectors } from './taste-weighted';

const read = <T,>(name: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8')) as T;
const profiles = decodeProfiles(read<ProfileCoreFile>('table-core-fixture.json'), read<ProfileCompositionFile>('table-composition-fixture.json'));
const t = profiles.table;
const v = tagVectors(t, familiesForTable(t).families);

function room(ranks: Record<string, Partial<Record<Tier, number[]>>>) {
  const rankings: RankingLike[] = [];
  const rows = new Map<string, number>();
  for (const [member, tiers] of Object.entries(ranks)) {
    for (const [tier, list] of Object.entries(tiers)) {
      for (const r of list!) {
        rankings.push({ member_id: member, fragrance_id: `f${r}`, tier: tier as Tier });
        rows.set(`f${r}`, r);
      }
    }
  }
  const idx = indexRankings(rankings);
  return { idx, rows, tastes: allTastes(Object.keys(ranks), idx, rows, v), roomRows: rankedRoomRows(idx, rows) };
}

// Ana loves oud; Ken can't stand it. Strong-oud rows nobody ranked: 7, 16, 19, 22, 29.
const ANA = { S: [2, 10, 15, 24], A: [6], D: [1, 8, 23, 17, 20] };
const KEN = { S: [1, 8, 23], A: [17], D: [2, 10, 15, 24, 6] };
const names: Record<string, string> = { ana: 'Ana', ken: 'Ken' };
const oudOf = (row: number) => {
  const oud = findTag(v, 'Oud', 'family');
  for (let i = v.rowStart[row]; i < v.rowStart[row + 1]; i++) if (v.rowTag[i] === oud) return v.rowW[i];
  return 0;
};

describe('recommend', () => {
  const r = room({ ana: ANA, ken: KEN });

  it('for one person: strong oud first, nothing the room has, only decent candidates', () => {
    const recs = recommend(v, r.tastes, { kind: 'member', memberId: 'ana' }, r.roomRows, 5);
    expect(recs.length).toBeGreaterThan(0);
    expect(oudOf(recs[0].row)).toBeGreaterThanOrEqual(0.6);
    expect(recs[0].why[0]).toMatchObject({ label: 'Oud', kind: 'family' });
    for (const x of recs) {
      expect(r.roomRows).not.toContain(x.row);
      expect(t.votes[x.row]).toBeGreaterThanOrEqual(MIN_VOTES);
      expect(t.rating[x.row]).toBeGreaterThanOrEqual(MIN_RATING * 100);
    }
    expect(recs.map((x) => x.score)).toEqual([...recs.map((x) => x.score)].sort((a, b) => b - a));
  });

  it("for the group: someone's strong dislike costs a candidate", () => {
    const forAna = scoreAll(v, preferences(r.tastes, { kind: 'member', memberId: 'ana' }, v.label.length), excludedRows(v, r.roomRows));
    const prefs = preferences(r.tastes, { kind: 'group' }, v.label.length);
    expect(prefs.dislike[findTag(v, 'Oud', 'family')]).toBeGreaterThan(0);
    expect(prefs.dislikedBy.get(findTag(v, 'Oud', 'family'))).toEqual(['ken']);
    const group = scoreAll(v, prefs, excludedRows(v, r.roomRows));
    // Smoke Veil (row 19): Agarwood 86. Great for Ana, penalised for the group.
    expect(group[19]).toBeLessThan(forAna[19]);
    const groupTop = recommend(v, r.tastes, { kind: 'group' }, r.roomRows, 3);
    expect(oudOf(groupTop[0].row)).toBeLessThan(oudOf(recommend(v, r.tastes, { kind: 'member', memberId: 'ana' }, r.roomRows, 1)[0].row));
  });

  it('says why, in plain words', () => {
    const [top] = recommend(v, r.tastes, { kind: 'member', memberId: 'ana' }, r.roomRows, 1);
    const text = whyText(top, { kind: 'member', memberId: 'ana' }, (id) => names[id], 'ana');
    expect(text).toMatch(/^(Strong o|O|A touch of o)ud\b.*, which you rank high$/);
    expect(whyText(top, { kind: 'member', memberId: 'ken' }, (id) => names[id], 'ana')).toMatch(/which Ken ranks high$/);
    expect(whyText({ ...top, likedBy: 'all' }, { kind: 'group' }, (id) => names[id], 'ana')).toMatch(/which you all rank high$/);
    expect(whyText({ ...top, likedBy: ['ana', 'ken'] }, { kind: 'group' }, (id) => names[id], 'ana')).toMatch(/which you and Ken rank high$/);
    expect(whyText({ ...top, why: [], caution: [] }, { kind: 'group' }, (id) => names[id], 'ana')).toBe('Well rated, with nothing anyone here strongly dislikes');
    expect(whyText({ ...top, why: [] }, { kind: 'member', memberId: 'ana' }, (id) => names[id], 'ana')).toBe('A well-rated pick close to what you rank high');
  });

  it('never lists two rows of the same perfume, nor other concentrations of a room bottle', () => {
    // Row 30 "Amber Orbit Eau de Parfum" is row 1 "Amber Orbit" (Ken's S) in another concentration.
    expect(excludedRows(v, [1]).has(30)).toBe(true);
    const recs = recommend(v, r.tastes, { kind: 'group' }, r.roomRows, 20);
    const keys = recs.map((x) => `${t.name[x.row]}|${t.brand[x.row]}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(recs.map((x) => x.row)).not.toContain(30);
  });

  it('returns nothing until someone has enough resolved bottles', () => {
    const small = room({ ana: { S: [2, 10], D: [1] } });
    expect(recommend(v, small.tastes, { kind: 'group' }, small.roomRows)).toEqual([]);
  });

  it('shrinks ratings with few votes towards the prior', () => {
    expect(shrunkRating(460, 40)).toBeLessThan(shrunkRating(430, 20000));
  });
});

describe('blind spots', () => {
  const shards = syntheticShards(3000);
  const syn = decodeProfiles(shards.core, shards.comp).table;
  const sv = tagVectors(syn, SYN_FAMILIES);
  const sea = findTag(sv, 'Sea Notes', 'note');
  const aquatic = findTag(sv, 'aquatic', 'accord');
  const has = (r: number, tag: number) => {
    for (let i = sv.rowStart[r]; i < sv.rowStart[r + 1]; i++) if (sv.rowTag[i] === tag) return sv.rowW[i] >= PRESENT;
    return false;
  };
  // A room of 60 perfumes, none of them aquatic.
  const roomRows: number[] = [];
  for (let r = 0; roomRows.length < 60; r++) if (!has(r, sea) && !has(r, aquatic)) roomRows.push(r);

  it('finds common notes the room has never tried, with a well-rated pick', () => {
    const spots = blindSpots(sv, roomRows);
    const labels = spots.map((s) => s.label);
    expect(labels.some((l) => l === 'Sea Notes' || l === 'aquatic')).toBe(true);
    const s = spots.find((x) => x.label === 'Sea Notes' || x.label === 'aquatic')!;
    expect(s.tried).toBe(0);
    expect(s.expected).toBeGreaterThan(1.5);
    expect(s.pick).not.toBeNull();
    expect(roomRows).not.toContain(s.pick);
    expect(has(s.pick!, s.tag)).toBe(true);
    expect(syn.votes[s.pick!]).toBeGreaterThanOrEqual(MIN_VOTES);
  });

  it('is empty for an empty room', () => {
    expect(blindSpots(sv, [])).toEqual([]);
  });
});

describe('performance on a full-size table', () => {
  it('builds vectors once, then scores 56k candidates well under 100 ms', () => {
    const shards = syntheticShards(56000);
    const big = decodeProfiles(shards.core, shards.comp).table;
    let t0 = performance.now();
    const bv = tagVectors(big, SYN_FAMILIES);
    const build = performance.now() - t0;
    const ranks: Record<string, Partial<Record<Tier, number[]>>> = {
      a: { S: [1, 5, 9, 13, 17], A: [21, 25], C: [29, 33], D: [37, 41, 45] },
      b: { S: [2, 6, 10], B: [14, 18, 22], D: [26, 30, 34, 38] },
    };
    const rankings: RankingLike[] = [];
    const rows = new Map<string, number>();
    for (const [m, tiers] of Object.entries(ranks)) for (const [tier, list] of Object.entries(tiers)) for (const r of list!) {
      rankings.push({ member_id: m, fragrance_id: `f${r}`, tier: tier as Tier });
      rows.set(`f${r}`, r);
    }
    const idx = indexRankings(rankings);
    const tastes = allTastes(['a', 'b'], idx, rows, bv);
    const roomRows = rankedRoomRows(idx, rows);
    recommend(bv, tastes, { kind: 'group' }, roomRows); // warm-up (builds the name index once)
    t0 = performance.now();
    const recs = recommend(bv, tastes, { kind: 'group' }, roomRows);
    const score = performance.now() - t0;
    t0 = performance.now();
    blindSpots(bv, roomRows);
    const blind = performance.now() - t0;
    console.log(`56k rows: vectors ${build.toFixed(0)} ms, recommend ${score.toFixed(1)} ms, blind spots ${blind.toFixed(1)} ms`);
    expect(recs).toHaveLength(8);
    // The target is well under 100 ms; the bound leaves room for a loaded test machine.
    expect(score).toBeLessThan(150);
  });
});
