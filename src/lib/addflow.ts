// Adding bottles from Fragrantica: the ?fid= prefill and the "search all of Fragrantica" fallback.
// Pure functions over the catalog and the lazily loaded perfume table (profiles.ts). The table is
// scraped third-party text: render what comes out of here as plain text only.
import { CONCENTRATION_CODES, type Catalog, type CatalogEntry } from './catalog';
import type { Profiles, ProfileTable } from './fragrantica-format';
import { entryFromTail, tailRanker, type LongTail } from './longtail';
import { entryForFid, entryFromRow, splitConcentration } from './profiles';
import { fold, looseKey } from './reference';
import { textRanker } from './search';

/** A ?fid= value as a Fragrantica id, or null when it isn't a positive whole number. */
export function parseFid(raw: string | null | undefined): number | null {
  if (!raw || !/^\d{1,9}$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return n > 0 ? n : null;
}

export type Prefill =
  | { kind: 'entry'; entry: CatalogEntry; fewVotes?: boolean }
  /** The catalog doesn't carry it; the answer is in the table or the long tail, still loading. */
  | { kind: 'needs-table' }
  | { kind: 'unknown' };

/**
 * What /add?fid= should open with. A catalog entry wins (nothing else needed); then the table
 * row, then the long-tail row (few votes). Each of `table` and `tail` is null while it loads and
 * 'failed' when it can't be had. Unknown only once both have answered.
 */
export function prefillFor(
  catalog: Catalog | null,
  fid: number,
  table: Profiles | null | 'failed',
  tail: LongTail | null | 'failed' = 'failed',
): Prefill {
  const fromCatalog = catalog?.byFid.get(fid)?.[0];
  if (fromCatalog) return { kind: 'entry', entry: fromCatalog };
  if (table && table !== 'failed') {
    const row = table.byId.get(fid);
    if (row !== undefined) return { kind: 'entry', entry: catalog ? entryForFid(catalog, fid, table)! : entryFromRow(table.table, row) };
  }
  if (tail && tail !== 'failed') {
    const row = tail.byId.get(fid);
    if (row !== undefined) return { kind: 'entry', entry: entryFromTail(tail, row), fewVotes: true };
  }
  if (table === null || tail === null) return { kind: 'needs-table' };
  return { kind: 'unknown' };
}

/**
 * The entry a Fragrantica search hit fills the form with: the catalog entry linked to its id when
 * there is one (catalog data wins), else the table row itself.
 */
export function entryForRow(catalog: Catalog | null, p: Profiles, row: number): CatalogEntry {
  return (catalog && entryForFid(catalog, p.table.id[row], p)) || entryFromRow(p.table, row);
}

export type PrefillState = Prefill | { kind: 'none' } | { kind: 'loading' };

type LoadStatus = 'idle' | 'loading' | 'ready' | 'failed' | 'missing';
const settled = <T,>(value: T | null, status: LoadStatus): T | null | 'failed' => (status === 'failed' || status === 'missing' ? 'failed' : value);

/**
 * The state of /add?fid=<raw>. Waits for the catalog (its entry wins), then for the table and
 * the long tail when only they can know the id. A malformed id is unknown straight away. Without
 * a long tail (older callers) it counts as missing.
 */
export function resolvePrefill(
  raw: string | null,
  catalog: Catalog | null,
  catalogStatus: 'loading' | 'ready' | 'failed',
  profiles: Profiles | null,
  profilesStatus: LoadStatus,
  tail: LongTail | null = null,
  tailStatus: LoadStatus = 'missing',
): PrefillState {
  if (raw === null) return { kind: 'none' };
  const fid = parseFid(raw);
  if (fid === null) return { kind: 'unknown' };
  if (catalogStatus === 'loading') return { kind: 'loading' };
  const p = prefillFor(catalog, fid, settled(profiles, profilesStatus), settled(tail, tailStatus));
  return p.kind === 'needs-table' ? { kind: 'loading' } : p;
}

export type FragranticaHit = { kind: 'table' | 'tail'; row: number; tier: number; votes: number };

/** The previous call's matches, for narrowing while someone types. */
let last: { p: Profiles | null; lt: LongTail | null; q: string; table: number[]; tail: number[] } | null = null;

/**
 * Name/brand matches from the table and the long tail as one list: best text tier first (the
 * table's tiers, see search.ts textRanker), table rows before long-tail rows within a tier, then
 * most votes. `skipTable` / `skipTail` leave rows out (already suggested, already in the room).
 */
export function fragranticaHits(
  p: Profiles | null,
  lt: LongTail | null,
  query: string,
  limit = 6,
  skipTable: (row: number) => boolean = () => false,
  skipTail: (row: number) => boolean = () => false,
): FragranticaHit[] {
  // Buckets by tier and source, sorted only as far as the limit needs: short queries match
  // tens of thousands of rows.
  const buckets: number[][] = Array.from({ length: 10 }, () => []);
  const t = p?.table;
  const q = fold(query);
  // Typing extends the query, and a row matching the longer query matched the shorter one (every
  // new word contains an old one), so only the last matches need checking again.
  const prev = last && last.p === p && last.lt === lt && q.startsWith(last.q) ? last : null;
  const matchT: number[] = [];
  const matchL: number[] = [];
  const rankT = t ? textRanker(t, query) : null;
  if (t && rankT) {
    const scan = (r: number) => {
      const tier = rankT(r);
      if (tier >= 0) {
        buckets[tier * 2].push(r);
        matchT.push(r);
      }
    };
    if (prev) for (const r of prev.table) scan(r);
    else for (let r = 0; r < t.size; r++) scan(r);
  }
  const rankL = lt ? tailRanker(lt, query) : null;
  if (lt && rankL) {
    const scan = (r: number) => {
      const tier = rankL(r);
      if (tier >= 0) {
        buckets[tier * 2 + 1].push(r);
        matchL.push(r);
      }
    };
    if (prev) for (const r of prev.tail) scan(r);
    else for (let r = 0; r < lt.size; r++) scan(r);
  }
  last = q ? { p, lt, q, table: matchT, tail: matchL } : null;
  const out: FragranticaHit[] = [];
  for (let b = 0; b < buckets.length && out.length < limit; b++) {
    if (!buckets[b].length) continue;
    const kind = b % 2 ? 'tail' : 'table';
    const votes = kind === 'table' ? t!.votes : lt!.votes;
    const skip = kind === 'table' ? skipTable : skipTail;
    const rows = buckets[b].sort((x, y) => votes[y] - votes[x] || x - y);
    for (const row of rows) {
      if (skip(row)) continue;
      out.push({ kind, row, tier: b >> 1, votes: votes[row] });
      if (out.length >= limit) break;
    }
  }
  return out;
}

// The table text search lives in search.ts (shared with the Search tab).
export { searchTable } from './search';

/** looseKey of a row the way it would be saved: concentration split off the name. */
export function rowKey(t: ProfileTable, row: number): string {
  return looseKey(splitConcentration(t.name[row]).name, t.brands[t.brand[row]]);
}

/** looseKey of a long-tail row the way it would be saved. */
export function tailKey(lt: LongTail, row: number): string {
  return looseKey(lt.name[row], lt.brands[lt.brand[row]]);
}

/** The entry a merged Fragrantica hit fills the form with. */
export function entryForHit(catalog: Catalog | null, p: Profiles | null, lt: LongTail | null, hit: FragranticaHit): CatalogEntry {
  return hit.kind === 'table' ? entryForRow(catalog, p!, hit.row) : entryFromTail(lt!, hit.row);
}

/** The second line of a merged hit: house · year · votes, and "few votes" for the long tail. */
export function hitDetail(p: Profiles | null, lt: LongTail | null, hit: FragranticaHit): string {
  const [brand, year] = hit.kind === 'table'
    ? [p!.table.brands[p!.table.brand[hit.row]], p!.table.year[hit.row]]
    : [lt!.brands[lt!.brand[hit.row]], lt!.year[hit.row]];
  const conc = hit.kind === 'tail' ? CONCENTRATION_CODES[lt!.conc[hit.row]] ?? null : null;
  return [brand, conc, year || null, votesLabel(hit.votes), hit.kind === 'tail' ? 'few votes' : null].filter(Boolean).join(' · ');
}

/** The name a merged hit is listed under, as Fragrantica writes it (long-tail names are stored split). */
export function hitName(p: Profiles | null, lt: LongTail | null, hit: FragranticaHit): string {
  return hit.kind === 'table' ? p!.table.name[hit.row] : lt!.name[hit.row];
}

/** "12,400 votes" / "1 vote". */
export function votesLabel(n: number): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'vote' : 'votes'}`;
}
