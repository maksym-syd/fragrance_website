// THROWAWAY real-data harness: never commit.
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { decodeCatalog, type CatalogFile } from './catalog';
import { CATALOG_FILE } from './catalog-manifest';
import { familiesForTable } from './families';
import type { ProfileCompositionFile, ProfileCoreFile } from './fragrantica-format';
import { decodeProfiles, rowForBottle } from './profiles';
import { PROFILE_FILES } from './profiles-manifest';
import { readSearchParams, runSearch, searchIndex, searchTable, weightsFor, accordStrength } from './search';
import { similarTo } from './similar';

const dir = new URL('../../public/catalog/', import.meta.url);
it('real', () => {
  let t0 = performance.now();
  const coreRaw = readFileSync(new URL(PROFILE_FILES!.core, dir), 'utf8');
  const compRaw = readFileSync(new URL(PROFILE_FILES!.composition, dir), 'utf8');
  const tRead = performance.now() - t0; t0 = performance.now();
  const core = JSON.parse(coreRaw) as ProfileCoreFile; const comp = JSON.parse(compRaw) as ProfileCompositionFile;
  const tParse = performance.now() - t0; t0 = performance.now();
  const p = decodeProfiles(core, comp);
  const tDecode = performance.now() - t0; t0 = performance.now();
  const t = p.table;
  searchIndex(t); const tIdx = performance.now() - t0; t0 = performance.now();
  familiesForTable(t); const tFam = performance.now() - t0; t0 = performance.now();
  const catalog = decodeCatalog(JSON.parse(readFileSync(new URL(CATALOG_FILE, dir), 'utf8')) as CatalogFile);
  const tCat = performance.now() - t0;
  console.log(`ROWS ${t.size}; read ${tRead.toFixed(0)}ms parse ${tParse.toFixed(0)}ms decode ${tDecode.toFixed(0)}ms postings ${tIdx.toFixed(0)}ms families ${tFam.toFixed(0)}ms catalog ${tCat.toFixed(0)}ms (${catalog.entries.length} entries)`);

  const fmt = (r: number, extra = '') => `${t.name[r]} — ${t.brands[t.brand[r]]} ${t.year[r] || ''} ★${(t.rating[r] / 100).toFixed(2)} (${t.votes[r]})${extra}`;
  const show = (q: string, n = 6, extra?: (r: number) => string) => {
    const s0 = performance.now();
    const res = runSearch(t, p.byId, readSearchParams(new URLSearchParams(q)));
    const ms = performance.now() - s0;
    console.log(`\n## ${q}  → ${res.rows.length} rows, sort ${res.sort} ${res.dir}, ${ms.toFixed(1)}ms`);
    for (const r of res.rows.slice(0, n)) console.log('  ', fmt(r, extra ? ' ' + extra(r) : ''));
    return res;
  };
  const oud = weightsFor(t, '~oud')!; const rose = weightsFor(t, '~rose')!;
  const oudAcc = accordStrength(t, 'oud')!;
  const w = (r: number) => `oud ${oud.w[r]} via ${t.notes[oud.via[r] - 1]} / oud acc ${oudAcc[r]}`;
  show('n=~oud:70', 6, w);
  show('n=~oud:70&dir=asc', 6, w);
  show('n=~oud:70&n=~rose:40&xn=~vanilla', 6, (r) => `oud ${oud.w[r]} rose ${rose.w[r]} (${t.notes[rose.via[r] - 1]})`);
  show('n=~oud:70&n=~rose:40&xn=Vanilla', 1);
  const leather = accordStrength(t, 'leather')!;
  show('a=leather:60&sort=longevity', 6, (r) => `leather ${leather[r]} longevity ${(t.longevity[r] / 100).toFixed(2)}`);
  show('a=leather:60&sort=longevity&v=500', 6, (r) => `leather ${leather[r]} longevity ${(t.longevity[r] / 100).toFixed(2)}`);
  show('q=aventus', 8);
  show('n=~oud:100&sort=votes', 6, w);

  // Smells like
  const find = (q: string) => searchTable(t, q, 1)[0];
  const fragOnly = (() => {
    let best = -1;
    for (let r = 0; r < t.size; r++) {
      if (catalog.byFid.has(t.id[r])) continue;
      const links = t.simStart[r + 1] - t.simStart[r];
      if (links <= 1 && t.votes[r] > 300 && (best < 0 || t.votes[r] > t.votes[best])) best = r;
    }
    return best;
  })();
  for (const r of [find('oud wood tom ford'), find('aventus creed'), find('interlude man amouage'), find('portrait of a lady frederic malle'), fragOnly]) {
    const s0 = performance.now();
    const hits = similarTo(t, r);
    const ms = performance.now() - s0;
    const comm = hits.filter((h) => h.source === 'community').length;
    const notes = hits.filter((h) => h.source === 'notes');
    console.log(`\n## smells like ${fmt(r)} [fid ${t.id[r]}${catalog.byFid.has(t.id[r]) ? '' : ', table-only'}]: ${comm} community, ${notes.length} notes ≥0.35 (${ms.toFixed(0)}ms); score at notes #10/#50/#300: ${[9, 49, 299].map((i) => notes[i]?.score.toFixed(2) ?? '-').join('/')}`);
    for (const h of hits.slice(0, 6)) console.log('  ', h.source === 'community' ? `C up ${h.up}` : `N ${(h.score * 100).toFixed(0)}%`, fmt(h.row));
    console.log('   first notes hits:'); for (const h of notes.slice(0, 5)) console.log('    N', (h.score * 100).toFixed(0) + '%', fmt(h.row));
    const tail = notes.slice(-3);
    console.log('   last notes hits:'); for (const h of tail) console.log('    N', (h.score * 100).toFixed(0) + '%', fmt(h.row));
  }

  // Coverage of typed bottles
  const typed: Array<[string, string, string | null]> = [
    ['Aventus', 'Creed', null], ['Oud Wood', 'Tom Ford', null], ['Sauvage', 'Dior', 'EDT'], ['1 Million', 'Paco Rabanne', null],
    ['Baccarat Rouge 540', 'Maison Francis Kurkdjian', null], ['Bleu de Chanel', 'Chanel', 'EDP'], ['Black Opium', 'Yves Saint Laurent', null],
    ['Tobacco Vanille', 'Tom Ford', null], ['Santal 33', 'Le Labo', null], ['Light Blue', 'Dolce & Gabbana', null], ['Acqua di Gio', 'Giorgio Armani', null],
    ['Erba Pura', 'Xerjoff', null], ['Layton', 'Parfums de Marly', null], ['Interlude Man', 'Amouage', null], ['Grand Soir', 'Maison Francis Kurkdjian', null],
    ['Portrait of a Lady', 'Frederic Malle', null], ['Ombré Leather', 'Tom Ford', null], ['Wood Sage & Sea Salt', 'Jo Malone London', null], ['Neroli Portofino', 'Tom Ford', null],
    ['Terre d\'Hermès', 'Hermès', null], ['Spicebomb', 'Viktor&Rolf', null], ['Le Male', 'Jean Paul Gaultier', null], ['Good Girl', 'Carolina Herrera', null],
    ['La Vie Est Belle', 'Lancôme', null], ['Coco Mademoiselle', 'Chanel', null], ['Angels\' Share', 'By Kilian', null], ['Lost Cherry', 'Tom Ford', null],
    ['Oud Ispahan', 'Dior', null], ['M7', 'Yves Saint Laurent', null], ['Black Afgano', 'Nasomatto', null], ['Silver Mountain Water', 'Creed', null],
    ['Green Irish Tweed', 'Creed', null], ['Eros', 'Versace', null], ['Dylan Blue', 'Versace', null], ['Y', 'Yves Saint Laurent', 'EDP'],
    ['Oud Satin Mood', 'Maison Francis Kurkdjian', null], ['Royal Oud', 'Creed', null], ['Kirke', 'Tiziana Terenzi', null], ['Bal d\'Afrique', 'Byredo', null],
    ['Gypsy Water', 'Byredo', null], ['CK One', 'Calvin Klein', null], ['Hacivat', 'Nishane', null],
  ];
  const resolved: Array<[string, number]> = [];
  const miss: string[] = [];
  for (const [name, house, conc] of typed) {
    const r = rowForBottle(catalog, p, { name, house, concentration: conc as never, release_year: null });
    if (r === null) miss.push(`${name} / ${house}${conc ? ' ' + conc : ''}`);
    else resolved.push([`${name}${conc ? ' ' + conc : ''}`, r]);
  }
  console.log(`\n## coverage ${resolved.length}/${typed.length}; missing: ${miss.join('; ')}`);
  for (const [n, r] of resolved) console.log('   ', n, '→', fmt(r));
  (globalThis as Record<string, unknown>).__real = { p, catalog, resolved };
});
