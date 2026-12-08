// THROWAWAY real-data harness: never commit.
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { decodeCatalog, type CatalogFile } from './catalog';
import { CATALOG_FILE } from './catalog-manifest';
import { familiesForTable } from './families';
import type { ProfileCompositionFile, ProfileCoreFile } from './fragrantica-format';
import { indexRankings } from './overlap';
import { decodeProfiles, rowForBottle } from './profiles';
import { PROFILE_FILES } from './profiles-manifest';
import { allTastes, blindSpots, rankedRoomRows, recommend, whyText } from './recommend';
import { tagVectors, tendencies, tendencyText } from './taste-weighted';
import type { Tier } from './types';

const dir = new URL('../../public/catalog/', import.meta.url);
it('taste', () => {
  const p = decodeProfiles(JSON.parse(readFileSync(new URL(PROFILE_FILES!.core, dir), 'utf8')) as ProfileCoreFile, JSON.parse(readFileSync(new URL(PROFILE_FILES!.composition, dir), 'utf8')) as ProfileCompositionFile);
  const catalog = decodeCatalog(JSON.parse(readFileSync(new URL(CATALOG_FILE, dir), 'utf8')) as CatalogFile);
  const t = p.table;
  const OUD = [['Oud Wood', 'Tom Ford'], ['Black Afgano', 'Nasomatto'], ['Oud Ispahan', 'Dior'], ['M7', 'Yves Saint Laurent'], ['Royal Oud', 'Creed'], ['Oud Satin Mood', 'Maison Francis Kurkdjian'], ['Interlude Man', 'Amouage'], ['Ombré Leather', 'Tom Ford'], ['Oud for Greatness', 'Initio Parfums Prives'], ['Halfeti', "Penhaligon's"]];
  const FRESH = [['Acqua di Gio', 'Giorgio Armani'], ['Light Blue', 'Dolce & Gabbana'], ['CK One', 'Calvin Klein'], ['Neroli Portofino', 'Tom Ford'], ['Silver Mountain Water', 'Creed'], ['Wood Sage & Sea Salt', 'Jo Malone London'], ['Bleu de Chanel', 'Chanel'], ['Sauvage', 'Dior'], ['Green Irish Tweed', 'Creed'], ["Terre d'Hermès", 'Hermès'], ['Virgin Island Water', 'Creed']];
  const SWEET = [['Tobacco Vanille', 'Tom Ford'], ["Angels' Share", 'By Kilian'], ['Lost Cherry', 'Tom Ford'], ['Baccarat Rouge 540', 'Maison Francis Kurkdjian'], ['Black Opium', 'Yves Saint Laurent'], ['La Vie Est Belle', 'Lancôme'], ['Good Girl', 'Carolina Herrera'], ['Spicebomb', 'Viktor&Rolf'], ['Le Male', 'Jean Paul Gaultier'], ['1 Million', 'Paco Rabanne']];
  const OTHER = [['Aventus', 'Creed'], ['Santal 33', 'Le Labo'], ['Portrait of a Lady', 'Frederic Malle'], ["Bal d'Afrique", 'Byredo'], ['Gypsy Water', 'Byredo'], ['Coco Mademoiselle', 'Chanel'], ['Grand Soir', 'Maison Francis Kurkdjian'], ['Layton', 'Parfums de Marly'], ['Eros', 'Versace']];
  const groups = { OUD, FRESH, SWEET, OTHER } as const;
  // tiers per member per group, cycled through the group's bottles
  const plan: Record<string, Record<keyof typeof groups, Tier[]>> = {
    omar: { OUD: ['S', 'S', 'A', 'A', 'S', 'A', 'A', 'S', 'B', 'A'], FRESH: ['D', 'C', 'D', 'C', 'D', 'C', 'C', 'D'], SWEET: ['B', 'A', 'C', 'B', 'C', 'C', 'C', 'B'], OTHER: ['B', 'B', 'A', 'C', 'C', 'B', 'A', 'B', 'C'] },
    fia: { OUD: ['D', 'D', 'C', 'D', 'C', 'D', 'D', 'C'], FRESH: ['S', 'A', 'S', 'A', 'S', 'S', 'A', 'A', 'S', 'A', 'S'], SWEET: ['C', 'D', 'C', 'C', 'D', 'C', 'B', 'C'], OTHER: ['A', 'B', 'C', 'B', 'A', 'B', 'C', 'B', 'B'] },
    max: { OUD: ['C', 'B', 'B', 'C', 'B', 'A', 'C'], FRESH: ['B', 'C', 'B', 'B', 'A', 'B', 'C', 'B', 'A'], SWEET: ['S', 'A', 'S', 'A', 'B', 'A', 'B', 'S', 'A', 'A'], OTHER: ['S', 'B', 'B', 'A', 'B', 'B', 'A', 'S', 'B'] },
  };
  const fragrances: Array<{ id: string; name: string; house: string; concentration: null; release_year: null }> = [];
  for (const list of Object.values(groups)) for (const [name, house] of list) fragrances.push({ id: name, name, house, concentration: null, release_year: null });
  const rankings: Array<{ member_id: string; fragrance_id: string; tier: Tier }> = [];
  for (const [m, byGroup] of Object.entries(plan)) for (const [g, tiers] of Object.entries(byGroup)) groups[g as keyof typeof groups].forEach(([name], i) => i < tiers.length && rankings.push({ member_id: m, fragrance_id: name, tier: tiers[i] }));
  const rows = new Map<string, number>();
  const missing: string[] = [];
  for (const f of fragrances) {
    const r = rowForBottle(catalog, p, f);
    if (r === null) missing.push(f.name); else rows.set(f.id, r);
  }
  console.log(`ROOM ${fragrances.length} bottles, ${rows.size} resolved; missing: ${missing.join(', ')}; ${rankings.length} rankings`);
  let t0 = performance.now();
  const v = tagVectors(t, familiesForTable(t).families);
  console.log(`tagVectors ${(performance.now() - t0).toFixed(0)}ms, ${v.label.length} tags`);
  const idx = indexRankings(rankings);
  const members = ['omar', 'fia', 'max'];
  t0 = performance.now();
  const tastes = allTastes(members, idx, rows, v);
  console.log(`tastes ${(performance.now() - t0).toFixed(0)}ms`);
  for (const ta of tastes) {
    console.log(`\n# ${ta.memberId}: ${ta.bottles} bottles, mean ${ta.mean.toFixed(2)}`);
    console.log('  loves :', ta.loves.map((x) => `${x.label}(${x.kind[0]}) avg ${x.avg.toFixed(2)} lift ${x.lift.toFixed(2)} n${x.count}`).join(' | '));
    console.log('  avoids:', ta.avoids.map((x) => `${x.label}(${x.kind[0]}) avg ${x.avg.toFixed(2)} lift ${x.lift.toFixed(2)} n${x.count}`).join(' | '));
    console.log('  tendencies:', tendencies(ta.memberId, idx, rows, t).map((x) => tendencyText(x, ta.memberId)).join(' / '));
  }
  const roomRows = [...rows.values()];
  const fmt = (r: number) => `${t.name[r]} — ${t.brands[t.brand[r]]} ★${(t.rating[r] / 100).toFixed(2)} (${t.votes[r]})`;
  for (const aud of [{ kind: 'group' } as const, ...members.map((m) => ({ kind: 'member', memberId: m }) as const)]) {
    t0 = performance.now();
    const recs = recommend(v, tastes, aud, roomRows, 8);
    console.log(`\n# picks for ${aud.kind === 'group' ? 'GROUP' : aud.memberId} (${(performance.now() - t0).toFixed(0)}ms)`);
    for (const r of recs) console.log('  ', fmt(r.row), '—', whyText(r, aud, (id) => id, 'max'), r.caution.length ? `[caution: ${r.caution.map((c) => c.label).join(', ')}]` : '');
  }
  const spots = blindSpots(v, rankedRoomRows(idx, rows));
  console.log('\n# blind spots');
  for (const s of spots) console.log(`   ${s.label} (${s.kind}) prevalence ${(s.prevalence * 100).toFixed(1)}% tried ${s.tried} expected ${s.expected.toFixed(1)} → ${s.pick === null ? '-' : fmt(s.pick)}`);
});
