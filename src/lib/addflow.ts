// Adding bottles from Fragrantica: the ?fid= prefill and the "search all of Fragrantica" fallback.
// Pure functions over the catalog and the lazily loaded perfume table (profiles.ts). The table is
// scraped third-party text: render what comes out of here as plain text only.
import type { Catalog, CatalogEntry } from './catalog';
import type { Profiles, ProfileTable } from './fragrantica-format';
import { entryForFid, entryFromRow, splitConcentration } from './profiles';
import { looseKey } from './reference';

/** Below this many catalog suggestions for a name, the form offers the full table. */
export const FEW_MATCHES = 3;

/** A ?fid= value as a Fragrantica id, or null when it isn't a positive whole number. */
export function parseFid(raw: string | null | undefined): number | null {
  if (!raw || !/^\d{1,9}$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return n > 0 ? n : null;
}

export type Prefill =
  | { kind: 'entry'; entry: CatalogEntry }
  /** The catalog doesn't carry it; the answer is in the table, which isn't loaded yet. */
  | { kind: 'needs-table' }
  | { kind: 'unknown' };

/**
 * What /add?fid= should open with. A catalog entry wins (no table needed); otherwise the table
 * row as an entry. `table` is null while it loads and 'failed' when it can't be had.
 */
export function prefillFor(catalog: Catalog | null, fid: number, table: Profiles | null | 'failed'): Prefill {
  const fromCatalog = catalog?.byFid.get(fid)?.[0];
  if (fromCatalog) return { kind: 'entry', entry: fromCatalog };
  if (table === 'failed') return { kind: 'unknown' };
  if (!table) return { kind: 'needs-table' };
  const row = table.byId.get(fid);
  if (row === undefined) return { kind: 'unknown' };
  return { kind: 'entry', entry: catalog ? entryForFid(catalog, fid, table)! : entryFromRow(table.table, row) };
}

/**
 * The entry a Fragrantica search hit fills the form with: the catalog entry linked to its id when
 * there is one (catalog data wins), else the table row itself.
 */
export function entryForRow(catalog: Catalog | null, p: Profiles, row: number): CatalogEntry {
  return (catalog && entryForFid(catalog, p.table.id[row], p)) || entryFromRow(p.table, row);
}

export type PrefillState = Prefill | { kind: 'none' } | { kind: 'loading' };

/**
 * The state of /add?fid=<raw>. Waits for the catalog (its entry wins), then for the table when
 * only the table can know the id. A malformed id is unknown straight away.
 */
export function resolvePrefill(
  raw: string | null,
  catalog: Catalog | null,
  catalogStatus: 'loading' | 'ready' | 'failed',
  profiles: Profiles | null,
  profilesStatus: 'idle' | 'loading' | 'ready' | 'failed' | 'missing',
): PrefillState {
  if (raw === null) return { kind: 'none' };
  const fid = parseFid(raw);
  if (fid === null) return { kind: 'unknown' };
  if (catalogStatus === 'loading') return { kind: 'loading' };
  const p = prefillFor(catalog, fid, profilesStatus === 'failed' || profilesStatus === 'missing' ? 'failed' : profiles);
  return p.kind === 'needs-table' ? { kind: 'loading' } : p;
}

// The table text search lives in search.ts (shared with the Search tab).
export { searchTable } from './search';

/** looseKey of a row the way it would be saved: concentration split off the name. */
export function rowKey(t: ProfileTable, row: number): string {
  return looseKey(splitConcentration(t.name[row]).name, t.brands[t.brand[row]]);
}

/** "12,400 votes" / "1 vote". */
export function votesLabel(n: number): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'vote' : 'votes'}`;
}

/** "56k" for the button, from the table size when known. */
export function sizeLabel(size: number | null): string {
  if (!size) return '56k';
  return size >= 1000 ? `${Math.round(size / 1000)}k` : String(size);
}
