// What the shelf control and the today strip show, from plain rows. Owned and wear rows point at
// a perfume the same way wants do (a Fragrantica id or a room bottle), so they reuse the want keys
// from wants-view.ts: a catalog row and a bottle row for the same perfume count as one.
import { OWNED_KINDS, type Owned, type OwnedKind, type Wear } from './profile';
import type { Tier } from './overlap';
import { sortWears } from './shelfState';
import type { Want, WantTarget } from './wants';
import { findWant, targetKey, tierFor, wantKey, type Ranker, type WantsIndex } from './wants-view';

interface RankingLike {
  member_id: string;
  fragrance_id: string;
  tier: Tier;
}

/** The calendar day of `at` in `timeZone` (default: the viewer's), as YYYY-MM-DD. */
export function localDay(at: Date | string, timeZone?: string): string {
  const d = typeof at === 'string' ? new Date(at) : at;
  // en-CA formats as 2026-12-09.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export const isToday = (at: string, now: Date, timeZone?: string) => localDay(at, timeZone) === localDay(now, timeZone);

/** My newest wear of this perfume today, if any. */
export function wornToday(wears: Wear[], memberId: string, t: WantTarget, idx: WantsIndex, now: Date, timeZone?: string): Wear | undefined {
  const key = targetKey(t, idx);
  return newestFirst(wears).find((w) => w.member_id === memberId && wantKey(w, idx) === key && isToday(w.worn_at, now, timeZone));
}

// Instants, not strings: the server sends "…+00:00", the client "…Z".
const newestFirst = sortWears;

export interface ShelfState {
  want?: Want;
  owned?: Owned;
  worn?: Wear;
  tier: Tier | null;
  /** Want to smell makes no sense once I own it or have ranked it. */
  showWant: boolean;
}

export function shelfState(
  t: WantTarget,
  meId: string,
  rows: { wants: Want[]; owned: Owned[]; wears: Wear[]; rankings: RankingLike[] },
  idx: WantsIndex,
  now: Date,
  timeZone?: string,
): ShelfState {
  const owned = findWant(rows.owned, meId, t, idx);
  const tier = tierFor(t, meId, rows.rankings, idx);
  return {
    want: findWant(rows.wants, meId, t, idx),
    owned,
    worn: wornToday(rows.wears, meId, t, idx, now, timeZone),
    tier,
    showWant: !owned && !tier,
  };
}

export interface TodayEntry {
  member: { id: string; display_name: string };
  wear: Wear;
}

/** Each member's newest wear in the viewer's day, newest first. People who left are skipped. */
export function todayStrip(
  wears: Wear[],
  members: Array<{ id: string; display_name: string }>,
  now: Date,
  timeZone?: string,
): TodayEntry[] {
  const byId = new Map(members.map((m) => [m.id, m]));
  const seen = new Set<string>();
  const out: TodayEntry[] = [];
  for (const wear of newestFirst(wears)) {
    const member = byId.get(wear.member_id);
    if (!member || seen.has(member.id) || !isToday(wear.worn_at, now, timeZone)) continue;
    seen.add(member.id);
    out.push({ member, wear });
  }
  return out;
}

export interface Owner {
  memberId: string;
  name: string;
  kind: OwnedKind;
}

/** Owners per want key: full bottles first, then decants, then samples; by name within each. */
export function ownersByKey(owned: Owned[], idx: WantsIndex, members: Array<{ id: string; display_name: string }>): Map<string, Owner[]> {
  const names = new Map(members.map((m) => [m.id, m.display_name]));
  const out = new Map<string, Owner[]>();
  for (const o of owned) {
    const name = names.get(o.member_id);
    if (name === undefined) continue;
    const key = wantKey(o, idx);
    const list = out.get(key) ?? [];
    if (!list.some((x) => x.memberId === o.member_id)) list.push({ memberId: o.member_id, name, kind: o.kind });
    out.set(key, list);
  }
  for (const list of out.values()) {
    list.sort((a, b) => OWNED_KINDS.indexOf(a.kind) - OWNED_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name));
  }
  return out;
}

export type Match = ({ type: 'owns' } & Owner) | ({ type: 'ranked' } & Ranker);

/**
 * Who can help you smell it: owners first (they can bring it), then people who ranked it but
 * don't own it. "Dana has a full bottle", "Sam has a sample", "Lee ranked it A".
 */
export function matchmaking(owners: Owner[], rankedBy: Ranker[]): Match[] {
  const owning = new Set(owners.map((o) => o.memberId));
  return [
    ...owners.map((o) => ({ type: 'owns' as const, ...o })),
    ...rankedBy.filter((r) => !owning.has(r.memberId)).map((r) => ({ type: 'ranked' as const, ...r })),
  ];
}

export const OWNS_TEXT: Record<OwnedKind, string> = { bottle: 'a full bottle', decant: 'a decant', sample: 'a sample' };

/** Plain-text version, for aria labels and tests. */
export function matchText(matches: Match[], meId: string): string {
  const firstRanked = matches.findIndex((m) => m.type === 'ranked');
  return matches
    .map((m, i) => {
      const who = m.memberId === meId ? (i === 0 ? 'You' : 'you') : m.name;
      if (m.type === 'owns') return `${who} ${m.memberId === meId ? 'have' : 'has'} ${OWNS_TEXT[m.kind]}`;
      return `${who}${i === firstRanked ? ' ranked it' : ''} ${m.tier}`;
    })
    .join(', ');
}
