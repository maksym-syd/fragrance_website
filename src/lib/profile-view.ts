// What a member's profile page shows, worked out from plain rows so it can be tested without React
// or Supabase. "Today" is the viewer's local calendar day; tests pass a time zone instead.
import { searchCatalog, type Catalog } from './catalog';
import { OWNED_KINDS, type MemberProfileFields, type Owned, type OwnedKind, type ShelfTarget, type Wear } from './profile';
import type { Tier } from './overlap';
import { fold } from './reference';
import type { Want } from './wants';
import { wantKey, type WantsIndex } from './wants-view';

// ---------- days ----------

const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** "2026-12-09": the calendar day `iso` falls on in `timeZone` (default: the viewer's own). */
export function dayKey(iso: string | Date, timeZone?: string): string {
  const cacheKey = timeZone ?? '';
  let fmt = dayFormats.get(cacheKey);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    dayFormats.set(cacheKey, fmt);
  }
  const parts = fmt.formatToParts(typeof iso === 'string' ? new Date(iso) : iso);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** The day before a day key. */
export function previousDay(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

const labelFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const labelFormatYear = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** "Today", "Yesterday", "Mon 7 Dec", or "Sat 20 Dec 2025" for another year. */
export function dayLabel(key: string, todayKey: string): string {
  if (key === todayKey) return 'Today';
  if (key === previousDay(todayKey)) return 'Yesterday';
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (key.slice(0, 4) === todayKey.slice(0, 4) ? labelFormat : labelFormatYear).format(date).replace(',', '');
}

// ---------- wears ----------

export interface WearDay {
  key: string;
  label: string;
  wears: Wear[];
}

export interface WearHistory {
  /** Worn on the viewer's today, newest first. */
  today: Wear[];
  /** Earlier days, newest first, holding at most `limit` wears in all (a day is never split). */
  days: WearDay[];
  /** Earlier wears left out by the limit. */
  hidden: number;
}

/**
 * One member's wears: today's, then earlier ones grouped by day. `wears` may hold everyone's rows
 * in any order. A day that would cross `limit` is still shown whole, so "Show more" never splits one.
 */
export function wearHistory(wears: Wear[], memberId: string, now: Date, limit = Infinity, timeZone?: string): WearHistory {
  const todayKey = dayKey(now, timeZone);
  const mine = wears
    .filter((w) => w.member_id === memberId)
    .sort((a, b) => b.worn_at.localeCompare(a.worn_at));
  const today: Wear[] = [];
  const days: WearDay[] = [];
  let shown = 0;
  let hidden = 0;
  for (const w of mine) {
    const key = dayKey(w.worn_at, timeZone);
    if (key >= todayKey) {
      // A clock a little ahead of ours still counts as today.
      today.push(w);
      continue;
    }
    const last = days[days.length - 1];
    if (last?.key === key) {
      last.wears.push(w);
      shown++;
    } else if (shown < limit) {
      days.push({ key, label: dayLabel(key, todayKey), wears: [w] });
      shown++;
    } else {
      hidden++;
    }
  }
  return { today, days, hidden };
}

// ---------- counts ----------

export interface ProfileCounts {
  ranked: number;
  owned: number;
  wanted: number;
}

/**
 * What the header counts. Rankings of bottles no longer in the room don't count, and a perfume
 * wanted twice (from the catalog and from its bottle) counts once.
 */
export function profileCounts(
  memberId: string,
  rows: {
    rankings: Array<{ member_id: string; fragrance_id: string }>;
    fragranceIds: Set<string>;
    owned: Array<Pick<Owned, 'member_id'>>;
    wants: Want[];
    idx: WantsIndex;
  },
): ProfileCounts {
  const ranked = rows.rankings.filter((r) => r.member_id === memberId && rows.fragranceIds.has(r.fragrance_id)).length;
  const owned = rows.owned.filter((o) => o.member_id === memberId).length;
  const wanted = new Set(rows.wants.filter((w) => w.member_id === memberId).map((w) => wantKey(w, rows.idx))).size;
  return { ranked, owned, wanted };
}

/** "95 ranked · 12 owned · 8 wanted". */
export function countsLine(c: ProfileCounts): string {
  return `${c.ranked} ranked · ${c.owned} owned · ${c.wanted} wanted`;
}

// ---------- top tiers ----------

export interface TopTier<F> {
  tier: Extract<Tier, 'S' | 'A'>;
  bottles: F[];
}

/** Their S and A bottles, by name within a tier. Empty tiers are left out. */
export function topTiers<F extends { id: string; name: string }>(
  memberId: string,
  rankings: Array<{ member_id: string; fragrance_id: string; tier: Tier }>,
  fragrances: F[],
): TopTier<F>[] {
  const byId = new Map(fragrances.map((f) => [f.id, f]));
  const out: TopTier<F>[] = [];
  for (const tier of ['S', 'A'] as const) {
    const bottles = rankings
      .filter((r) => r.member_id === memberId && r.tier === tier)
      .flatMap((r) => byId.get(r.fragrance_id) ?? [])
      .sort((a, b) => a.name.localeCompare(b.name));
    if (bottles.length) out.push({ tier, bottles });
  }
  return out;
}

// ---------- collection ----------

/** The room bottle a row stands for: its own bottle while it's in the room, else the one its fid resolves to. */
export function bottleOf(row: { fid: number | null; fragrance_id: string | null }, idx: WantsIndex): string | null {
  if (row.fragrance_id && idx.bottles.has(row.fragrance_id)) return row.fragrance_id;
  if (row.fid !== null) return idx.bottleByFid.get(row.fid) ?? null;
  return null;
}

/** The Fragrantica id behind a row, for "Smells like…" and "Add to room". */
export function fidOf(row: { fid: number | null; fragrance_id: string | null }, idx: WantsIndex): number | null {
  if (row.fid !== null) return row.fid;
  return row.fragrance_id ? idx.fidByBottle.get(row.fragrance_id) ?? null : null;
}

export interface ShelfItem {
  row: Owned;
  name: string;
  house: string;
  bottleId: string | null;
  fid: number | null;
}

export interface ShelfGroup {
  kind: OwnedKind;
  items: ShelfItem[];
}

/** One member's collection by kind (full bottles, decants, samples), newest first. Empty kinds are left out. */
export function shelf(owned: Owned[], memberId: string, idx: WantsIndex): ShelfGroup[] {
  const mine = owned.filter((o) => o.member_id === memberId).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return OWNED_KINDS.flatMap((kind) => {
    const items = mine
      .filter((o) => o.kind === kind)
      .map((row) => {
        const bottleId = bottleOf(row, idx);
        const bottle = bottleId ? idx.bottles.get(bottleId) : undefined;
        return { row, name: bottle?.name ?? row.name, house: bottle?.house ?? row.house, bottleId, fid: fidOf(row, idx) };
      });
    return items.length ? [{ kind, items }] : [];
  });
}

// ---------- header ----------

/** The avatar letter. */
export const initialOf = (name: string) => [...name.trim()][0]?.toUpperCase() ?? '?';

/** The signature scent as a target, or null when none is set. */
export function signatureOf(m: Partial<MemberProfileFields>): ShelfTarget | null {
  const name = m.signature_name ?? '';
  const house = m.signature_house ?? '';
  if (m.signature_fragrance_id) return { kind: 'bottle', fragrance_id: m.signature_fragrance_id, name, house };
  if (m.signature_fid != null) return { kind: 'fid', fid: m.signature_fid, name, house };
  return null;
}

/** What the bio editor saves: trimmed, and null when empty. */
export function cleanBio(bio: string): string | null {
  const t = bio.trim();
  return t ? t : null;
}

// ---------- signature picker ----------

export interface SignatureOption {
  key: string;
  target: ShelfTarget;
  /** "Creed · in this room", "Xerjoff · 2009". */
  sub: string;
}

/**
 * Signature scent suggestions: room bottles first, then catalog perfumes with a Fragrantica id. A
 * catalog perfume that a room bottle already stands for is left out, so it's picked as the bottle.
 */
export function signatureOptions(
  query: string,
  fragrances: Array<{ id: string; name: string; house: string }>,
  catalog: Catalog | null,
  idx: WantsIndex,
  limit = 8,
): SignatureOption[] {
  const q = fold(query);
  if (!q) return [];
  const tokens = q.split(' ');
  const room: SignatureOption[] = fragrances
    .filter((f) => {
      const hay = fold(`${f.name} ${f.house}`);
      return tokens.every((t) => hay.includes(t));
    })
    .slice(0, Math.ceil(limit / 2))
    .map((f) => ({
      key: `b:${f.id}`,
      target: { kind: 'bottle', fragrance_id: f.id, name: f.name, house: f.house },
      sub: `${f.house} · in this room`,
    }));
  const seen = new Set<number>();
  const fromCatalog: SignatureOption[] = [];
  for (const e of catalog ? searchCatalog(catalog, query, limit * 2) : []) {
    if (e.fid === null || seen.has(e.fid) || idx.bottleByFid.has(e.fid)) continue;
    seen.add(e.fid);
    fromCatalog.push({
      key: `f:${e.fid}`,
      target: { kind: 'fid', fid: e.fid, name: e.name, house: e.brand },
      sub: [e.brand, e.concentration, e.year].filter(Boolean).join(' · '),
    });
  }
  return [...room, ...fromCatalog].slice(0, limit);
}
