// Decode the trial table with the real decoder and time what the search tab will do.
//   npx tsx scripts/study/bench-table.ts TRIAL_DIR SLUGS_JSON   (SLUGS_JSON: {id: slug} from perfumes.csv)
// Desktop numbers; budget a phone at roughly 4-6x slower.
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { decodeProfiles, slugAt } from '../../src/lib/profiles';
import { fold } from '../../src/lib/reference';
import type { ProfileCompositionFile, ProfileCoreFile } from '../../src/lib/fragrantica-format';

const [dir, csvPath] = process.argv.slice(2);
const time = <T,>(label: string, f: () => T, reps = 1): T => {
  let out!: T;
  const t0 = performance.now();
  for (let i = 0; i < reps; i++) out = f();
  console.log(`${label}: ${((performance.now() - t0) / reps).toFixed(1)} ms`);
  return out;
};
const coreText = readFileSync(`${dir}/trial-core.json`, 'utf8');
const compText = readFileSync(`${dir}/trial-composition.json`, 'utf8');
const [core, comp] = time('JSON.parse both shards', () => [JSON.parse(coreText) as ProfileCoreFile, JSON.parse(compText) as ProfileCompositionFile]);
const { table: t, byId } = time('decodeProfiles', () => decodeProfiles(core, comp));
console.log(`rows ${t.size}`);

// Search helpers the search worker would build once.
const hay = time('fold name+brand haystacks', () => Array.from({ length: t.size }, (_, r) => ` ${fold(t.name[r])} ${fold(t.brands[t.brand[r]])}`));
const noteRows = time('inverted note index (note -> rows, weights)', () => {
  const idx = Array.from({ length: t.notes.length }, () => [] as number[]);
  for (let r = 0; r < t.size; r++) for (let i = t.noteStart[r]; i < t.noteStart[r + 1]; i++) idx[t.noteId[i]].push(r, t.noteW[i]);
  return idx.map((a) => Int32Array.from(a));
});
const sortBy = (col: ArrayLike<number>) => Uint32Array.from({ length: t.size }, (_, i) => i).sort((a, b) => col[b] - col[a] || a - b);
const byRating = time('one sort permutation (rating)', () => sortBy(t.rating));

const oud = t.notes.indexOf('Oud');
const woody = t.accords.indexOf('woody');
const query = ' oud';
const run = () => {
  // text + year + rating + longevity + season share + accord + note weight, walking the rating permutation (sorted, no sort per change)
  const mask = new Uint8Array(t.size);
  const nr = noteRows[oud];
  for (let i = 0; i < nr.length; i += 2) if (nr[i + 1] >= 50) mask[nr[i]] = 1;
  const out: number[] = [];
  for (let k = 0; k < t.size; k++) {
    const r = byRating[k];
    if (!mask[r] || t.year[r] < 2000 || t.rating[r] < 380 || t.longevity[r] < 300 || t.seasons[r * 4] < 30) continue;
    let hasWoody = false;
    for (let i = t.accStart[r]; i < t.accStart[r + 1]; i++) if (t.accId[i] === woody && t.accS[i] >= 50) hasWoody = true;
    if (!hasWoody) continue;
    out.push(r);
  }
  return out;
};
const hits = time('filter: oud>=50 + year + rating + longevity + winter + woody, sorted (avg of 50)', run, 50);
console.log(`  hits ${hits.length}; first: ${t.name[hits[0]]} / ${t.brands[t.brand[hits[0]]]}`);
time('text scan " oud" over all haystacks (avg of 50)', () => hay.filter((h) => h.includes(query)).length, 50);
time('full scan, every row through 6 numeric predicates (avg of 50)', () => {
  let n = 0;
  for (let r = 0; r < t.size; r++) if (t.year[r] >= 1990 && t.rating[r] >= 350 && t.votes[r] >= 50 && t.sillage[r] >= 200 && t.day[r] >= 50 && t.want[r] > 10) n++;
  return n;
}, 50);

// Slug rule check against the real slugs (id -> slug JSON written from a proper CSV parse).
const slugs = JSON.parse(readFileSync(csvPath, 'utf8')) as Record<string, string>;
let bad = 0;
for (let r = 0; r < t.size; r++) {
  if (slugAt(t, r) !== slugs[String(t.id[r])]) { if (bad < 3) console.log('  slug mismatch', slugs[String(t.id[r])], slugAt(t, r)); bad++; }
}
console.log(`slugs checked ${t.size}, mismatches ${bad}`);
