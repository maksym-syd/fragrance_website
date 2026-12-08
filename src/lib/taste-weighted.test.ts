import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { syntheticShards } from './__fixtures__/synthetic-table';
import type { ProfileCompositionFile, ProfileCoreFile } from './fragrantica-format';
import type { NotesIndex } from './notes-format';
import { indexRankings, type RankingLike, type Tier } from './overlap';
import { decodeProfiles } from './profiles';
import {
  attribute, coverage, familyVariants, findTag, MIN_EVIDENCE, personTaste, tagVectors, tendencies, tendencyText, tierSignature,
} from './taste-weighted';

const read = <T,>(name: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8')) as T;
const profiles = decodeProfiles(read<ProfileCoreFile>('table-core-fixture.json'), read<ProfileCompositionFile>('table-composition-fixture.json'));
const t = profiles.table;
const families = read<NotesIndex>('notes/index-fixture.json').families;
const v = tagVectors(t, families);

/** A synthetic room: bottle "f<row>" is table row <row>. */
export function room(ranks: Record<string, Partial<Record<Tier, number[]>>>) {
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
  return { idx: indexRankings(rankings), rows };
}

// Strong oud (60+): 2, 6, 7, 10, 15, 16, 19, 22, 24, 29. A trace of oud (<40): 5, 9, 12, 14. None: 0, 1, 4, 8, 17, 20, 23, 27, 30.
const ANA = { S: [2, 10, 15, 24], A: [6], D: [1, 8, 23, 17, 20] };
// Ranks strong-oud bottles S and trace-of-oud ones D: only weights can tell that apart.
const BEN = { S: [19, 29, 7], D: [5, 12, 14, 9] };

describe('tagVectors', () => {
  it('folds family members into one tag at their strongest, keeps other notes and accords', () => {
    const oud = findTag(v, 'Oud', 'family');
    const vanilla = findTag(v, 'Vanilla', 'note');
    const oudAccord = findTag(v, 'oud', 'accord');
    expect(oud).toBeGreaterThanOrEqual(0);
    expect(vanilla).toBeGreaterThanOrEqual(0);
    expect(v.twin[oudAccord]).toBe(oud);
    expect(v.twin[oud]).toBe(oudAccord);
    // Row 2 (Café Atlas): Cambodian Oud 93, Agarwood (Oud) 41, Oud 35 → Oud family 0.93.
    const w = (row: number, tag: number) => {
      for (let i = v.rowStart[row]; i < v.rowStart[row + 1]; i++) if (v.rowTag[i] === tag) return v.rowW[i];
      return 0;
    };
    expect(w(2, oud)).toBeCloseTo(0.93);
    expect(w(1, oud)).toBe(0);
    expect(w(0, vanilla)).toBeCloseTo(0.63);
  });

  it('works without families: every note stands alone', () => {
    const bare = tagVectors(t, []);
    expect(findTag(bare, 'Oud', 'family')).toBe(-1);
    expect(findTag(bare, 'Cambodian Oud', 'note')).toBeGreaterThanOrEqual(0);
  });

  it('is cached per table and family list', () => {
    expect(tagVectors(t, families)).toBe(v);
  });

  it('measures how common each tag is across the table', () => {
    const oud = findTag(v, 'Oud', 'family');
    expect(v.prevalence[oud]).toBeGreaterThan(0.3);
    expect(v.prevalence[oud]).toBeLessThan(1);
  });
});

describe('coverage', () => {
  it('counts ranked bottles that resolved to a table row', () => {
    const { idx, rows } = room({ ana: ANA });
    rows.delete('f1');
    rows.delete('f8');
    const c = coverage(['f2', 'f10', 'f1', 'f8', 'unranked'], rows, idx);
    expect(c).toMatchObject({ ranked: 10, resolved: 8, bottles: 5, bottlesResolved: 2 });
  });
});

describe('personTaste', () => {
  it('finds what drives someone, with evidence counts', () => {
    const { idx, rows } = room({ ana: ANA });
    const ana = personTaste('ana', idx, rows, v);
    expect(ana.bottles).toBe(10);
    expect(ana.loves[0]).toMatchObject({ label: 'Oud', kind: 'family' });
    expect(ana.loves[0].count).toBeGreaterThanOrEqual(MIN_EVIDENCE);
    expect(ana.loves[0].avg).toBeGreaterThan(1);
    // The oud accord says the same as the Oud family: listed once.
    expect(ana.loves.filter((x) => x.label.toLowerCase() === 'oud')).toHaveLength(1);
    expect(ana.avoids.map((x) => x.label)).toContain('Bergamot');
  });

  it('counts a strong note more than a trace of it', () => {
    const { idx, rows } = room({ ben: BEN });
    const ben = personTaste('ben', idx, rows, v);
    const oud = ben.loves.find((x) => x.label === 'Oud')!;
    // Unweighted, Ben's 7 oud bottles average (3×2 + 4×−2)/7 < 0. Weighted, the S bottles dominate.
    expect(oud).toBeDefined();
    expect(oud.avg).toBeGreaterThan(0.8);
    expect(oud.count).toBe(7);
  });

  it('needs evidence: a tag on two bottles is never a love or an avoid', () => {
    const { idx, rows } = room({ zoe: { S: [22, 27], D: [1] } });
    const zoe = personTaste('zoe', idx, rows, v);
    expect(zoe.loves).toEqual([]);
    expect(zoe.avoids).toEqual([]);
  });

  it('is empty for someone with nothing resolved', () => {
    const { idx } = room({ ana: ANA });
    const none = personTaste('ana', idx, new Map(), v);
    expect(none).toMatchObject({ bottles: 0, loves: [], avoids: [] });
  });
});

describe('tierSignature and familyVariants', () => {
  const { idx, rows } = room({ ana: ANA });

  it("averages the S tier's strongest notes", () => {
    const sig = tierSignature('ana', 2, idx, rows, v)!;
    expect(sig.bottles).toBe(4);
    expect(sig.tags[0]).toMatchObject({ label: 'Oud', kind: 'family', avg: 93 });
    expect(tierSignature('ana', 1, idx, rows, v)).toBeNull(); // one A bottle
  });

  it('drills a family down to the original note names', () => {
    const variants = familyVariants('ana', findTag(v, 'Oud', 'family'), idx, rows, v);
    expect(variants).toEqual([
      { name: 'Cambodian Oud', count: 3, avg: 2, weight: 93 },
      { name: 'Agarwood (Oud)', count: 1, avg: 1, weight: 76 },
      { name: 'Indian Oud', count: 1, avg: 2, weight: 94 },
    ]);
  });
});

describe('tendencies', () => {
  it('finds that someone ranks long-lasting perfumes higher', () => {
    const shards = syntheticShards(400);
    const syn = decodeProfiles(shards.core, shards.comp).table;
    const ranks: Partial<Record<Tier, number[]>> = { S: [], B: [], D: [] };
    for (let r = 0; r < 60; r++) {
      const l = attribute(syn, r, 'longevity');
      if (l === null) continue;
      (l >= 3.8 ? ranks.S! : l <= 2.6 ? ranks.D! : ranks.B!).push(r);
    }
    const { idx, rows } = room({ ana: ranks });
    const found = tendencies('ana', idx, rows, syn);
    const lon = found.find((x) => x.key === 'longevity')!;
    expect(lon.direction).toBe(1);
    expect(lon.high).toBeGreaterThan(lon.low);
    expect(tendencyText(lon)).toMatch(/^You rank long-lasting perfumes higher \(longevity \d\.\d vs \d\.\d of 5\)$/);
  });

  it('says nothing with too few bottles', () => {
    const { idx, rows } = room({ ana: { S: [2], D: [1] } });
    expect(tendencies('ana', idx, rows, t)).toEqual([]);
  });

  it('skips rows without votes for the attribute', () => {
    const row = profiles.byId.get(900016)!;
    expect(attribute(t, row, 'longevity')).toBeNull();
    expect(attribute(t, row, 'cold')).toBeNull();
    expect(attribute(t, row, 'day')).toBeNull();
  });
});
