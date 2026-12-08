// The Fragrantica perfume table: lazy loader, decoder and small lookups. The two shards are
// fetched at runtime from public/catalog/, so none of it lands in the JS bundle. It's scraped
// third-party text: render as plain text only.
import { toParfumoAccords } from './accord-map';
import { matchExact, type Catalog, type CatalogEntry } from './catalog';
import {
  COMMUNITY_GENDER,
  GENDER_CODES,
  POSITION_CODES,
  SEASON_ORDER,
  type FragranticaProfile,
  type ProfileCompositionFile,
  type ProfileCoreFile,
  type Profiles,
  type ProfileTable,
} from './fragrantica-format';
import { toParfumoNotes } from './note-map';
import { PROFILE_FILES } from './profiles-manifest';
import { canonicalHouse, looseKey } from './reference';
import type { Concentration, Fragrance } from './types';

/** Fragrantica's slug for a name, for the rows not listed in slugFix: "Café d'Or" -> "Cafe-d-Or". */
export function slugRule(name: string): string {
  return name.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function starts(counts: number[], size: number): Uint32Array {
  if (counts.length !== size) throw new Error('Profile table columns disagree');
  const out = new Uint32Array(size + 1);
  for (let r = 0; r < size; r++) out[r + 1] = out[r] + counts[r];
  return out;
}

export function decodeProfiles(core: ProfileCoreFile, comp: ProfileCompositionFile): Profiles {
  if (core?.version !== 1 || comp?.version !== 1 || !Array.isArray(core.idDelta)) throw new Error('Unknown profile table format');
  const size = core.idDelta.length;
  if (comp.size !== size || core.name.length !== size) throw new Error('Profile table shards disagree');
  const id = new Int32Array(size);
  for (let r = 0, acc = 0; r < size; r++) id[r] = acc += core.idDelta[r];
  const table: ProfileTable = {
    size,
    generated: core.generated,
    source: core.source,
    minVotes: core.minVotes,
    similarMinUp: comp.similarMinUp,
    similarMinRatio: comp.similarMinRatio,
    similarMax: comp.similarMax,
    brands: core.brands,
    brandSlugs: core.brandSlugs,
    perfumers: core.perfumers,
    accords: core.accords,
    notes: comp.notes,
    collections: core.collections,
    id,
    name: core.name,
    slugFix: new Map(core.slugFix),
    brand: Uint16Array.from(core.brand),
    year: Uint16Array.from(core.year),
    collection: Int32Array.from(core.collection),
    gender: Int8Array.from(core.gender),
    rating: Uint16Array.from(core.rating),
    votes: Uint32Array.from(core.votes),
    longevity: Uint16Array.from(core.longevity),
    sillage: Uint16Array.from(core.sillage),
    priceValue: Uint16Array.from(core.priceValue),
    people: Uint32Array.from(core.people),
    genderVotes: Uint8Array.from(core.genderVotes),
    seasons: Uint8Array.from(core.seasons),
    day: Int8Array.from(core.day),
    have: Uint32Array.from(core.have),
    had: Uint32Array.from(core.had),
    want: Uint32Array.from(core.want),
    perfStart: starts(core.perfN, size),
    perfId: Uint16Array.from(core.perfId),
    accStart: starts(core.accN, size),
    accId: Uint16Array.from(core.accId),
    accS: Uint8Array.from(core.accS),
    noteStart: starts(comp.noteN, size),
    noteId: Uint16Array.from(comp.noteId),
    noteW: Uint8Array.from(comp.noteW),
    notePos: Uint8Array.from(comp.notePos),
    simStart: starts(comp.simN, size),
    simRow: Uint32Array.from(comp.simRow),
    simUp: Uint32Array.from(comp.simUp),
    simDown: Uint32Array.from(comp.simDown),
  };
  const byId = new Map<number, number>();
  for (let r = 0; r < size; r++) byId.set(id[r], r);
  return { table, byId };
}

export function slugAt(t: ProfileTable, row: number): string {
  return `${t.brandSlugs[t.brand[row]]}/${t.slugFix.get(row) ?? slugRule(t.name[row])}`;
}

export function fragranticaUrl(t: ProfileTable, row: number): string {
  return `https://www.fragrantica.com/perfume/${slugAt(t, row)}-${t.id[row]}.html`;
}

/** One row as a plain object. Allocates: use it for what's on screen, not for scans. */
export function profileAt(t: ProfileTable, row: number): FragranticaProfile {
  const range = <T,>(start: Uint32Array, f: (i: number) => T) => {
    const out: T[] = [];
    for (let i = start[row]; i < start[row + 1]; i++) out.push(f(i));
    return out;
  };
  const scaled = (v: number) => (v ? v / 100 : null);
  const g = Array.from(t.genderVotes.subarray(row * 5, row * 5 + 5));
  const s = Array.from(t.seasons.subarray(row * 4, row * 4 + 4));
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  return {
    row,
    id: t.id[row],
    name: t.name[row],
    brand: t.brands[t.brand[row]],
    slug: slugAt(t, row),
    url: fragranticaUrl(t, row),
    year: t.year[row] || null,
    collection: t.collection[row] >= 0 ? t.collections[t.collection[row]] : null,
    gender: GENDER_CODES[t.gender[row]] ?? null,
    rating: scaled(t.rating[row]),
    votes: t.votes[row],
    longevity: scaled(t.longevity[row]),
    sillage: scaled(t.sillage[row]),
    priceValue: scaled(t.priceValue[row]),
    people: t.people[row],
    communityGender: sum(g) ? g : null,
    seasons: sum(s) ? s : null,
    day: t.day[row] >= 0 ? t.day[row] : null,
    have: t.have[row],
    had: t.had[row],
    want: t.want[row],
    perfumers: range(t.perfStart, (i) => t.perfumers[t.perfId[i]]),
    accords: range(t.accStart, (i) => [t.accords[t.accId[i]], t.accS[i]]),
    notes: range(t.noteStart, (i) => [t.notes[t.noteId[i]], t.noteW[i], POSITION_CODES[t.notePos[i]]]),
    similar: range(t.simStart, (i) => [t.id[t.simRow[i]], t.simUp[i], t.simDown[i]]),
  };
}

// Re-exported so feature code can label the share columns without a second import.
export { COMMUNITY_GENDER, SEASON_ORDER };

export function profileById(p: Profiles, fid: number): FragranticaProfile | null {
  const row = p.byId.get(fid);
  return row === undefined ? null : profileAt(p.table, row);
}

let pending: Promise<Profiles> | null = null;
let ready: Profiles | null = null;

async function getJson<T>(fetcher: typeof fetch, file: string): Promise<T> {
  const res = await fetcher(`/catalog/${file}`);
  if (!res.ok) throw new Error(`Profile table request failed (${res.status})`);
  return (await res.json()) as T;
}

/**
 * Fetch both shards in parallel once and share the decoded table. A failure isn't cached, so
 * the next screen can retry. Rejects while PROFILE_FILES is null (no table built yet).
 */
export function loadProfiles(
  fetcher: typeof fetch = fetch,
  files: { core: string; composition: string } | null = PROFILE_FILES,
): Promise<Profiles> {
  pending ??= (files
    ? Promise.all([getJson<ProfileCoreFile>(fetcher, files.core), getJson<ProfileCompositionFile>(fetcher, files.composition)])
    : Promise.reject(new Error('No profile table built yet')))
    .then(([core, comp]) => (ready = decodeProfiles(core, comp)))
    .catch((err) => {
      pending = null;
      throw err;
    });
  return pending;
}

/** The table if it has already loaded, so a revisit renders without a flash. */
export const peekProfiles = () => ready;

/** Test hook: forget the shared load. */
export function resetProfiles() {
  pending = null;
  ready = null;
}

/** The table row behind a catalog entry, or null when it isn't linked or below the table's vote floor. */
export function rowFor(entry: Pick<CatalogEntry, 'fid'> | null | undefined, p: Profiles): number | null {
  return entry?.fid ? p.byId.get(entry.fid) ?? null : null;
}

/** The Fragrantica profile behind a catalog entry, or null. */
export function profileFor(entry: Pick<CatalogEntry, 'fid'> | null | undefined, p: Profiles): FragranticaProfile | null {
  const row = rowFor(entry, p);
  return row === null ? null : profileAt(p.table, row);
}

export type Bottle = Pick<Fragrance, 'name' | 'house' | 'concentration' | 'release_year'>;

/**
 * The catalog entry a room bottle stands for. The DB stores no catalog key, so this is the same
 * exact name + house (+ concentration) lookup that quick add and backfill use (matchExact), with
 * the release year as a last tie-break. Null when nothing, or more than one entry, fits.
 */
export function entryForBottle(catalog: Catalog, bottle: Bottle): CatalogEntry | null {
  const m = matchExact(catalog.byKey, bottle.name, bottle.house, bottle.concentration);
  if (m.kind === 'match') return m.entry;
  if (m.kind === 'ambiguous' && bottle.release_year) {
    const same = m.candidates.filter((e) => e.year === bottle.release_year);
    if (same.length === 1) return same[0];
  }
  return null;
}

// Fragrantica keeps the concentration in the name ("Sauvage Eau de Parfum"); the catalog and the
// DB keep it in its own field. Only the app's four values are split off. "Intense", "Elixir",
// "Le Parfum" and the like stay in the name: they are usually different perfumes.
const CONCENTRATION_TAIL: Array<[RegExp, Concentration]> = [
  [/\s+(eau de toilette|edt)$/i, 'EDT'],
  [/\s+(eau de parfum|edp)$/i, 'EDP'],
  [/\s+extrait( de parfum)?$/i, 'Extrait'],
  [/(?<!\b(le|la|de|du|d'|l'|of|en|au|eau|pure|essence de))\s+parfum$/i, 'Parfum'],
];

/** "Sauvage Eau de Parfum" -> { name: "Sauvage", concentration: "EDP" }. Names that would end up empty are kept whole. */
export function splitConcentration(name: string): { name: string; concentration: Concentration | null } {
  const trimmed = name.trim();
  for (const [re, concentration] of CONCENTRATION_TAIL) {
    const rest = trimmed.replace(re, '').trim();
    if (rest !== trimmed && /\p{L}|\p{N}/u.test(rest)) return { name: rest, concentration };
  }
  return { name: trimmed, concentration: null };
}

/**
 * A table row as a catalog-shaped entry, so any search hit or "smells like" link can be added
 * as a bottle even when the catalog doesn't carry it. Notes are lowercased like the catalog's and
 * the DB's and spelled the Parfumo catalog's way where there is a clear equivalent (note-map.ts);
 * accords are mapped to the catalog's Parfumo vocabulary (accord-map.ts) so a bottle's
 * stored accords stay comparable. The original spellings and strengths stay in the table.
 */
export function entryFromRow(t: ProfileTable, row: number): CatalogEntry {
  const { name, concentration } = splitConcentration(t.name[row]);
  const notesAt = (pos: number) => {
    const out: string[] = [];
    for (let i = t.noteStart[row]; i < t.noteStart[row + 1]; i++) if (t.notePos[i] === pos) out.push(t.notes[t.noteId[i]]);
    return toParfumoNotes(out);
  };
  const fragranticaAccords: string[] = [];
  for (let i = t.accStart[row]; i < t.accStart[row + 1]; i++) fragranticaAccords.push(t.accords[t.accId[i]]);
  const accords = toParfumoAccords(fragranticaAccords);
  const perfumers: string[] = [];
  for (let i = t.perfStart[row]; i < t.perfStart[row + 1]; i++) perfumers.push(t.perfumers[t.perfId[i]]);
  const flat = notesAt(3);
  return {
    name,
    brand: canonicalHouse(t.brands[t.brand[row]]),
    year: t.year[row] || null,
    concentration,
    pop: 0, // the catalog build sets a comparable value for entries it ships
    accords,
    top: notesAt(0),
    heart: notesAt(1),
    base: notesAt(2),
    perfumers,
    ...(flat.length ? { flat } : {}),
    fid: t.id[row],
    source: 'fragrantica',
  };
}

const keyIndexes = new WeakMap<ProfileTable, Map<string, number[]>>();

/** Table rows by looseKey(split name, house), built on first use. */
export function tableByKey(t: ProfileTable): Map<string, number[]> {
  let idx = keyIndexes.get(t);
  if (!idx) {
    idx = new Map();
    for (let r = 0; r < t.size; r++) {
      const k = looseKey(splitConcentration(t.name[r]).name, t.brands[t.brand[r]]);
      const list = idx.get(k);
      if (list) list.push(r);
      else idx.set(k, [r]);
    }
    keyIndexes.set(t, idx);
  }
  return idx;
}

/**
 * A room bottle's table row, or null. Through the catalog first (entryForBottle); then straight
 * against the table, so bottles added from a search hit, or typed by hand with Fragrantica's
 * name, resolve too. Concentration, then year, must single out one row.
 */
export function rowForBottle(catalog: Catalog | null, p: Profiles, bottle: Bottle): number | null {
  const t = p.table;
  const named = tableByKey(t).get(looseKey(bottle.name, bottle.house)) ?? [];
  // A Fragrantica page with this exact name, house AND concentration beats a catalog entry that
  // has no concentration (which matchExact lets match any): "Amber Orbit" + EDP is that page.
  if (bottle.concentration) {
    const exact = named.filter((r) => splitConcentration(t.name[r]).concentration === bottle.concentration);
    if (exact.length === 1) return exact[0];
  }
  const viaCatalog = catalog ? rowFor(entryForBottle(catalog, bottle), p) : null;
  if (viaCatalog !== null) return viaCatalog;
  let rows = named;
  if (rows.length > 1 && bottle.concentration) rows = rows.filter((r) => splitConcentration(t.name[r]).concentration === bottle.concentration);
  if (rows.length > 1 && bottle.release_year) rows = rows.filter((r) => t.year[r] === bottle.release_year);
  // No concentration typed, several pages ("Baccarat Rouge 540", "… Extrait de Parfum"): the page
  // whose name carries no concentration is the flagship, which is what people mean by the bare name.
  if (rows.length > 1 && !bottle.concentration) {
    const flagship = rows.filter((r) => splitConcentration(t.name[r]).concentration === null);
    if (flagship.length === 1) return flagship[0];
  }
  return rows.length === 1 ? rows[0] : null;
}

/**
 * The entry to show and add for a Fragrantica id (a search hit, a "smells like" link): the most
 * popular catalog entry linked to it, else (given the table) the row as an entry. Null when
 * neither knows the id.
 */
export function entryForFid(catalog: Catalog, fid: number, p?: Profiles): CatalogEntry | null {
  const fromCatalog = catalog.byFid.get(fid)?.[0];
  if (fromCatalog) return fromCatalog;
  const row = p?.byId.get(fid);
  return p && row !== undefined ? entryFromRow(p.table, row) : null;
}
