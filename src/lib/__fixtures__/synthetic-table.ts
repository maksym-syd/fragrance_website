// A deterministic, made-up Fragrantica table of any size, in the on-disk shard format, for
// performance tests and visual previews. Every name in it is invented.
import type { ProfileCompositionFile, ProfileCoreFile } from '../fragrantica-format';
import type { FamilyRef } from '../notes-format';

/** Small seeded PRNG (mulberry32), so the same size always gives the same table. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SYN_NOTES = [
  'Agarwood (Oud)', 'Oud', 'Cambodian Oud', 'Indian Oud', 'Rose', 'Bulgarian Rose', 'Turkish Rose', 'Damask Rose',
  'Vanilla', 'Bergamot', 'Leather', 'Saffron', 'Musk', 'Sandalwood', 'Patchouli', 'Lavender', 'Sea Notes',
  'Tonka Bean', 'Iris', 'Amber', 'Cedar', 'Pink Pepper', 'Lemon', 'Jasmine', 'Tobacco', 'Incense', 'Coffee',
];
export const SYN_ACCORDS = ['woody', 'oud', 'rose', 'vanilla', 'citrus', 'leather', 'aquatic', 'sweet', 'fresh spicy', 'powdery', 'smoky', 'amber'];
/** Families over SYN_NOTES, shaped like the notes index's. */
export const SYN_FAMILIES: FamilyRef[] = [
  { id: 'oud', label: 'Oud', members: ['Agarwood (Oud)', 'Oud', 'Cambodian Oud', 'Indian Oud'], accord: 'oud', file: 'f/oud.json', count: 0 },
  { id: 'rose', label: 'Rose', members: ['Rose', 'Bulgarian Rose', 'Turkish Rose', 'Damask Rose'], accord: 'rose', file: 'f/rose.json', count: 0 },
];
// Accords that come with a note, so rows look coherent: oud notes bring the oud accord, etc.
const NOTE_ACCORD: Record<string, string> = {
  'Agarwood (Oud)': 'oud', Oud: 'oud', 'Cambodian Oud': 'oud', 'Indian Oud': 'oud', Rose: 'rose', 'Bulgarian Rose': 'rose',
  'Turkish Rose': 'rose', 'Damask Rose': 'rose', Vanilla: 'vanilla', 'Tonka Bean': 'sweet', Bergamot: 'citrus', Lemon: 'citrus',
  Leather: 'leather', 'Sea Notes': 'aquatic', Incense: 'smoky', Tobacco: 'smoky', Iris: 'powdery', Amber: 'amber',
  'Pink Pepper': 'fresh spicy', Saffron: 'fresh spicy', Sandalwood: 'woody', Cedar: 'woody', Patchouli: 'woody',
};
const WORDS_A = ['Velvet', 'Amber', 'Night', 'Ivory', 'Desert', 'Smoke', 'Rouge', 'Black', 'Silent', 'Golden', 'Blue', 'Wild'];
const WORDS_B = ['Orbit', 'Garden', 'Temple', 'Mirage', 'Dune', 'Lantern', 'Harbor', 'Crown', 'Veil', 'Atlas', 'Étude', 'Tide'];
const BRANDS = ['Maison Exemple', 'Atelier Fixture', 'Casa Prueba', 'Haus Muster', 'Éditions Témoin', 'Studio Sample', 'Parfums Modèle'];

export function syntheticShards(size: number, seed = 7): { core: ProfileCoreFile; comp: ProfileCompositionFile } {
  const rand = rng(seed);
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  const step = (x: number) => Math.max(5, Math.min(100, Math.round(x / 5) * 5));
  const core: ProfileCoreFile = {
    version: 1, generated: '2026-09-20',
    source: { name: 'Synthetic test table', url: 'https://example.invalid', license: 'test data' },
    minVotes: 20, brands: BRANDS, brandSlugs: BRANDS.map((b) => b.normalize('NFKD').replace(/\p{M}/gu, '').replace(/\s+/g, '-')),
    perfumers: ['A. Fixture', 'B. Sample'], accords: SYN_ACCORDS, collections: [],
    idDelta: [], name: [], slugFix: [], brand: [], year: [], collection: [], gender: [], rating: [], votes: [],
    longevity: [], sillage: [], priceValue: [], people: [], genderVotes: [], seasons: [], day: [], have: [], had: [], want: [],
    perfN: [], perfId: [], accN: [], accId: [], accS: [],
  };
  const comp: ProfileCompositionFile = {
    version: 1, size, notes: SYN_NOTES, similarMinUp: 5, similarMinRatio: 2, similarMax: 3,
    noteN: [], noteId: [], noteW: [], notePos: [], simN: [], simRow: [], simUp: [], simDown: [],
  };
  for (let r = 0; r < size; r++) {
    core.idDelta.push(r === 0 ? 100000 : int(1, 3));
    core.name.push(`${WORDS_A[int(0, WORDS_A.length - 1)]} ${WORDS_B[int(0, WORDS_B.length - 1)]} ${r}`);
    core.brand.push(int(0, BRANDS.length - 1));
    core.year.push(rand() < 0.1 ? 0 : int(1990, 2025));
    core.collection.push(-1);
    core.gender.push(int(0, 2));
    core.rating.push(int(300, 470));
    core.votes.push(Math.round(20 * Math.exp(rand() * 7)));
    const voted = rand() > 0.05;
    core.longevity.push(voted ? int(200, 460) : 0);
    core.sillage.push(voted ? int(150, 360) : 0);
    core.priceValue.push(voted ? int(200, 450) : 0);
    core.people.push(voted ? int(20, 3000) : 0);
    const g = [int(0, 4), int(0, 4), int(0, 4), int(0, 4), int(0, 4)];
    const gs = g.reduce((a, b) => a + b, 0) || 1;
    core.genderVotes.push(...g.map((x) => (voted ? step((x * 100) / gs) : 0)));
    const s = [int(1, 9), int(1, 9), int(1, 9), int(1, 9)];
    const ss = s.reduce((a, b) => a + b, 0);
    core.seasons.push(...s.map((x) => (voted ? Math.round((x * 100) / ss) : 0)));
    core.day.push(voted ? int(10, 90) : -1);
    core.have.push(int(0, 500));
    core.had.push(int(0, 200));
    core.want.push(int(0, 300));
    core.perfN.push(1);
    core.perfId.push(int(0, 1));
    // Notes: 3–8 distinct, strongest first, the first at 100.
    const picks = new Set<number>();
    const k = int(3, 8);
    while (picks.size < k) picks.add(int(0, SYN_NOTES.length - 1));
    const ws = [...picks].map((id, i) => [id, i === 0 ? 100 : int(1, 95)] as const).sort((a, b) => b[1] - a[1]);
    comp.noteN.push(ws.length);
    const acc = new Map<string, number>();
    for (const [id, w] of ws) {
      comp.noteId.push(id);
      comp.noteW.push(w);
      comp.notePos.push(int(0, 2));
      const a = NOTE_ACCORD[SYN_NOTES[id]];
      if (a) acc.set(a, Math.max(acc.get(a) ?? 0, step(w * (0.6 + rand() * 0.4))));
    }
    const accs = [...acc].sort((a, b) => b[1] - a[1]);
    core.accN.push(accs.length);
    for (const [a, st] of accs) {
      core.accId.push(SYN_ACCORDS.indexOf(a));
      core.accS.push(st);
    }
    comp.simN.push(0);
  }
  return { core, comp };
}
