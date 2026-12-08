import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { decodeCatalog, matchExact, type CatalogFile } from './catalog';
import { CATALOG_FILE } from './catalog-manifest';
import type { ProfileCompositionFile, ProfileCoreFile } from './fragrantica-format';
import { decodeProfiles, splitConcentration, tableByKey } from './profiles';
import { PROFILE_FILES } from './profiles-manifest';
import { looseKey } from './reference';
const dir = new URL('../../public/catalog/', import.meta.url);
it('diag', () => {
  const p = decodeProfiles(JSON.parse(readFileSync(new URL(PROFILE_FILES!.core, dir), 'utf8')) as ProfileCoreFile, JSON.parse(readFileSync(new URL(PROFILE_FILES!.composition, dir), 'utf8')) as ProfileCompositionFile);
  const catalog = decodeCatalog(JSON.parse(readFileSync(new URL(CATALOG_FILE, dir), 'utf8')) as CatalogFile);
  const t = p.table;
  for (const [n, h] of [['Baccarat Rouge 540', 'Maison Francis Kurkdjian'], ['Black Opium', 'Yves Saint Laurent'], ['Light Blue', 'Dolce & Gabbana'], ['Neroli Portofino', 'Tom Ford'], ["Terre d'Hermès", 'Hermès'], ['Coco Mademoiselle', 'Chanel'], ['Eros', 'Versace'], ['Dylan Blue', 'Versace'], ['Oud Satin Mood', 'Maison Francis Kurkdjian']]) {
    const rows = tableByKey(t).get(looseKey(n, h)) ?? [];
    const m = matchExact(catalog.byKey, n, h, null);
    console.log(n, '| table:', rows.map((r) => `${t.name[r]} [${t.brands[t.brand[r]]}] ${t.year[r]} v${t.votes[r]}`).join(' ; '), '| catalog:', m.kind, m.kind === 'ambiguous' ? m.candidates.map((e) => `${e.name} ${e.concentration} ${e.year} fid${e.fid}`).join(' ; ') : m.kind === 'match' ? `${m.entry.name} fid${m.entry.fid}` : '');
  }
});
