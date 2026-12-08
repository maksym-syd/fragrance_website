// Scale check: a synthetic table the size of the real one (~56k perfumes), so filter, sort and
// smells-like timings can be measured before the real files exist. `npm run bench:search` runs it
// at full size and logs the numbers; plain `npm test` runs a 5.6k-row smoke version, so the full
// build doesn't load the CPU under the other files' timing tests. Budgets are generous.
import { describe, expect, it } from 'vitest';
import type { ProfileCompositionFile, ProfileCoreFile } from './fragrantica-format';
import { decodeProfiles } from './profiles';
import { readSearchParams, runSearch } from './search';
import { similarTo } from './similar';

const SIZE = process.env.BENCH ? 56_000 : 5_600;

/** Deterministic pseudo-random numbers (mulberry32). */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function syntheticTable(size = SIZE) {
  const rand = rng(42);
  const int = (n: number) => Math.floor(rand() * n);
  // Zipf-ish: a few notes are everywhere, most are rare. Real families ride on real names.
  const base = ['Oud', 'Agarwood (Oud)', 'Cambodian Oud', 'Rose', 'Bulgarian Rose', 'Turkish Rose', 'Vanilla', 'Vanilla Absolute', 'Musk', 'White Musk', 'Bergamot', 'Sandalwood', 'Amber', 'Patchouli', 'Jasmine', 'Iris', 'Cedar', 'Vetiver', 'Tonka Bean', 'Pink Pepper'];
  const notes = [...base, ...Array.from({ length: 1980 }, (_, i) => `Note ${i}`)];
  const accords = ['woody', 'sweet', 'citrus', 'floral', 'oud', 'rose', 'vanilla', 'musky', 'amber', 'powdery', 'fresh spicy', 'warm spicy', 'fruity', 'aromatic', 'green', ...Array.from({ length: 60 }, (_, i) => `accord ${i}`)];
  const zipf = (n: number) => Math.min(n - 1, Math.floor(Math.pow(rand(), 2.2) * n));
  const pickDistinct = (k: number, n: number) => {
    const s = new Set<number>();
    while (s.size < k) s.add(zipf(n));
    return [...s];
  };
  const core: ProfileCoreFile = {
    version: 1, generated: 'synthetic', source: { name: 'synthetic', url: 'https://example.com', license: 'none' }, minVotes: 20,
    brands: Array.from({ length: 4000 }, (_, i) => `Brand ${i}`), brandSlugs: Array.from({ length: 4000 }, (_, i) => `Brand-${i}`),
    perfumers: Array.from({ length: 1500 }, (_, i) => `Perfumer ${i}`), accords, collections: [],
    idDelta: [], name: [], slugFix: [], brand: [], year: [], collection: [], gender: [], rating: [], votes: [], longevity: [], sillage: [],
    priceValue: [], people: [], genderVotes: [], seasons: [], day: [], have: [], had: [], want: [], perfN: [], perfId: [], accN: [], accId: [], accS: [],
  };
  const comp: ProfileCompositionFile = {
    version: 1, size, notes, similarMinUp: 5, similarMinRatio: 2, similarMax: 6,
    noteN: [], noteId: [], noteW: [], notePos: [], simN: [], simRow: [], simUp: [], simDown: [],
  };
  for (let r = 0; r < size; r++) {
    core.idDelta.push(r === 0 ? 1000 : 1 + int(5));
    core.name.push(`Perfume ${r} ${['Noir', 'Intense', 'Café', 'Blanc'][r % 4]}`);
    core.brand.push(zipf(4000));
    core.year.push(rand() < 0.1 ? 0 : 1950 + int(76));
    core.collection.push(-1);
    core.gender.push(int(3));
    const votes = 20 + Math.floor(Math.pow(rand(), 6) * 30000);
    core.votes.push(votes);
    core.rating.push(250 + int(200));
    for (const col of [core.longevity, core.sillage, core.priceValue]) col.push(rand() < 0.05 ? 0 : 100 + int(300));
    core.people.push(votes);
    const g = [int(40), int(30), int(30), int(30), int(40)];
    core.genderVotes.push(...g);
    core.seasons.push(...[int(40), int(40), int(40), int(40)]);
    core.day.push(int(101));
    core.have.push(int(votes)); core.had.push(int(votes / 2)); core.want.push(int(votes));
    const perf = rand() < 0.4 ? [int(1500)] : [];
    core.perfN.push(perf.length); core.perfId.push(...perf);
    const acc = pickDistinct(6, accords.length);
    core.accN.push(acc.length); core.accId.push(...acc); core.accS.push(...acc.map((_, i) => Math.max(5, 100 - i * 15)));
    const ns = pickDistinct(5 + int(12), notes.length);
    comp.noteN.push(ns.length); comp.noteId.push(...ns);
    comp.noteW.push(...ns.map((_, i) => (i === 0 ? 100 : 10 + int(91))));
    comp.notePos.push(...ns.map(() => int(4)));
    const sims = rand() < 0.5 ? pickDistinct(1 + int(4), size).filter((x) => x !== r) : [];
    comp.simN.push(sims.length); comp.simRow.push(...sims); comp.simUp.push(...sims.map(() => 5 + int(300))); comp.simDown.push(...sims.map(() => int(3)));
  }
  return decodeProfiles(core, comp);
}

const time = (f: () => unknown) => {
  const t0 = performance.now();
  f();
  return performance.now() - t0;
};

describe(`search at scale (${SIZE} synthetic rows)`, () => {
  const p = syntheticTable();
  const t = p.table;
  const go = (q: string) => runSearch(t, p.byId, readSearchParams(new URLSearchParams(q)));

  it('filters and sorts fast once the indexes are warm', () => {
    const first = time(() => go('n=~oud:60&sort=rating'));
    const queries = ['', 'sort=rating&dir=asc', 'n=~oud:60', 'n=~oud:60&n=~rose:40&xn=Vanilla', 'a=woody:50&g=m&r=3.5', 'q=noir', 'q=cafe 12', 'sort=name', 'y=2000-2010&lon=3&season=winter&sort=year'];
    const cold = queries.map((q) => [q, time(() => go(q))] as const); // builds each order once
    console.log('cold (first use of each sort/filter):', cold.map(([q, ms]) => `${q || '(all)'} ${ms.toFixed(1)}ms`).join(' | '));
    expect(Math.max(...cold.map(([, ms]) => ms))).toBeLessThan(1500);
    const timings = queries.map((q) => [q, time(() => go(q))] as const);
    const worst = Math.max(...timings.map(([, ms]) => ms));
    console.log(`first query incl. index build: ${first.toFixed(1)} ms; warm:`, timings.map(([q, ms]) => `${q || '(all)'} ${ms.toFixed(1)}ms`).join(' | '));
    expect(worst).toBeLessThan(150);
  });

  it('flips direction without rebuilding the order', () => {
    go('sort=longevity');
    const ms = Math.min(...[0, 1, 2].map(() => time(() => go('sort=longevity&dir=asc'))));
    expect(ms).toBeLessThan(100);
  });

  it('finds smells-like hits in well under a second', () => {
    similarTo(t, 0); // builds the norms
    // Best of three: one slow run under a parallel test load says little about a phone.
    const ms = Math.min(...[1234, 4321, 999].map((r) => time(() => similarTo(t, r))));
    console.log(`smells like (warm): ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(500);
  });
});
