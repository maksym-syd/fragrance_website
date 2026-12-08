import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import type { ProfileCompositionFile, ProfileCoreFile } from './fragrantica-format';
import { decodeProfiles, profileAt } from './profiles';
import { PROFILE_FILES } from './profiles-manifest';
import { searchTable } from './search';
const dir = new URL('../../public/catalog/', import.meta.url);
it('sb', () => {
  const p = decodeProfiles(JSON.parse(readFileSync(new URL(PROFILE_FILES!.core, dir), 'utf8')) as ProfileCoreFile, JSON.parse(readFileSync(new URL(PROFILE_FILES!.composition, dir), 'utf8')) as ProfileCompositionFile);
  const t = p.table;
  for (const q of ['spongebob', 'dior homme intense 2011', 'aventus creed']) {
    const pr = profileAt(t, searchTable(t, q, 1)[0]);
    console.log(JSON.stringify({ ...pr, notes: pr.notes.slice(0, 6), similar: pr.similar.length, accords: pr.accords.slice(0, 5) }));
  }
  // how many rows with rating >= 4.8 and votes >= 1000
  let n = 0; const xs: string[] = [];
  for (let r = 0; r < t.size; r++) if (t.rating[r] >= 480 && t.votes[r] >= 1000) { n++; xs.push(`${t.name[r]} (${t.brands[t.brand[r]]}) ${t.rating[r]} v${t.votes[r]} people${t.people[r]} have${t.have[r]} had${t.had[r]} want${t.want[r]}`); }
  console.log(n, xs.join('\n'));
});
