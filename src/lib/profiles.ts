// Fragrantica profiles (note weights, accords, "smells like"): lazy loader plus pure lookups.
// The data file is fetched at runtime from public/catalog/, so it never lands in the JS bundle.
// It's scraped third-party text: render as plain text only.
import { matchExact, type Catalog, type CatalogEntry } from './catalog';
import {
  POSITION_CODES,
  type FragranticaProfile,
  type ProfileGender,
  type Profiles,
  type ProfilesFile,
} from './fragrantica-format';
import { PROFILES_FILE } from './profiles-manifest';
import type { Fragrance } from './types';

const GENDERS: ProfileGender[] = ['m', 'f', 'u'];

export function decodeProfiles(f: ProfilesFile): Profiles {
  if (f?.version !== 1 || !Array.isArray(f.id)) throw new Error('Unknown profiles format');
  const byId = new Map<number, FragranticaProfile>();
  f.id.forEach((id, i) => {
    const n = f.n[i] ?? [];
    const a = f.a[i] ?? [];
    const s = f.s[i] ?? [];
    const notes: FragranticaProfile['notes'] = [];
    for (let k = 0; k + 2 < n.length; k += 3) notes.push([f.notes[n[k]], n[k + 1], POSITION_CODES[n[k + 2]]]);
    const accords: FragranticaProfile['accords'] = [];
    for (let k = 0; k + 1 < a.length; k += 2) accords.push([f.accords[a[k]], a[k + 1]]);
    const similar: FragranticaProfile['similar'] = [];
    for (let k = 0; k + 2 < s.length; k += 3) similar.push([s[k], s[k + 1], s[k + 2]]);
    byId.set(id, {
      id,
      slug: f.slug[i],
      votes: f.votes[i],
      rating: f.rating[i] ? f.rating[i] / 100 : null,
      gender: GENDERS[f.gender[i]] ?? null,
      notes,
      accords,
      similar,
    });
  });
  return { generated: f.generated, source: f.source, byId, notes: f.notes, accords: f.accords };
}

let pending: Promise<Profiles> | null = null;
let ready: Profiles | null = null;

/**
 * Fetch once and share. A failure isn't cached, so the next screen can retry. Rejects while
 * PROFILES_FILE is null (before the build pipeline has produced a file).
 */
export function loadProfiles(fetcher: typeof fetch = fetch, file: string | null = PROFILES_FILE): Promise<Profiles> {
  pending ??= (file ? fetcher(`/catalog/${file}`) : Promise.reject(new Error('No profiles file built yet')))
    .then((res) => {
      if (!res.ok) throw new Error(`Profiles request failed (${res.status})`);
      return res.json() as Promise<ProfilesFile>;
    })
    .then((raw) => (ready = decodeProfiles(raw)))
    .catch((err) => {
      pending = null;
      throw err;
    });
  return pending;
}

/** The profiles if they've already loaded, so a revisit renders without a flash. */
export const peekProfiles = () => ready;

/** Test hook: forget the shared load. */
export function resetProfiles() {
  pending = null;
  ready = null;
}

/** The Fragrantica profile behind a catalog entry, or null when it isn't linked or has no row. */
export function profileFor(entry: Pick<CatalogEntry, 'fid'> | null | undefined, profiles: Profiles): FragranticaProfile | null {
  return entry?.fid ? profiles.byId.get(entry.fid) ?? null : null;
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

/** Shortcut: a room bottle's profile, or null. */
export function profileForBottle(catalog: Catalog, profiles: Profiles, bottle: Bottle): FragranticaProfile | null {
  return profileFor(entryForBottle(catalog, bottle), profiles);
}

/**
 * The entry to show (and add) for a Fragrantica id, e.g. a "smells like" link: the most popular
 * entry linked to it. Null when no entry links to it.
 */
export function entryForFid(catalog: Catalog, fid: number): CatalogEntry | null {
  return catalog.byFid.get(fid)?.[0] ?? null;
}

export function fragranticaUrl(p: Pick<FragranticaProfile, 'id' | 'slug'>): string {
  return `https://www.fragrantica.com/perfume/${p.slug}-${p.id}.html`;
}
