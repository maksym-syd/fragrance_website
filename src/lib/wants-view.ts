// What the "Want to smell" screens show, worked out from plain rows so it can be tested without
// React or Supabase. A want points at a Fragrantica id or a room bottle; both can mean the same
// perfume (a catalog want made before someone added the bottle), so every want and every target
// gets a key: the room bottle when one stands for it, else the Fragrantica id.
import { TIERS, type Tier } from './overlap';
import type { Want, WantTarget } from './wants';

export interface BottleRef {
  id: string;
  name: string;
  house: string;
}

export interface WantsIndex {
  bottles: Map<string, BottleRef>;
  /** Room bottle -> its Fragrantica id, for bottles that resolve to one. */
  fidByBottle: Map<string, number>;
  /** Fragrantica id -> the room bottle that stands for it (the first one, if two resolve alike). */
  bottleByFid: Map<number, string>;
}

/** `fidOf` is the room's usual bottle resolution (rowForBottle, or the catalog without the table). */
export function wantsIndex<F extends BottleRef>(fragrances: F[], fidOf: (f: F) => number | null): WantsIndex {
  const bottles = new Map<string, BottleRef>();
  const fidByBottle = new Map<string, number>();
  const bottleByFid = new Map<number, string>();
  for (const f of fragrances) {
    bottles.set(f.id, f);
    const fid = fidOf(f);
    if (fid === null) continue;
    fidByBottle.set(f.id, fid);
    if (!bottleByFid.has(fid)) bottleByFid.set(fid, f.id);
  }
  return { bottles, fidByBottle, bottleByFid };
}

export function wantKey(w: Pick<Want, 'id' | 'fid' | 'fragrance_id'>, idx: WantsIndex): string {
  if (w.fragrance_id && idx.bottles.has(w.fragrance_id)) return `b:${w.fragrance_id}`;
  if (w.fid !== null) {
    const bottle = idx.bottleByFid.get(w.fid);
    return bottle ? `b:${bottle}` : `f:${w.fid}`;
  }
  // The bottle was removed from the room: still one entry per bottle.
  return w.fragrance_id ? `b:${w.fragrance_id}` : `w:${w.id}`;
}

export function targetKey(t: WantTarget, idx: WantsIndex): string {
  if (t.kind === 'bottle') return `b:${t.fragrance_id}`;
  const bottle = idx.bottleByFid.get(t.fid);
  return bottle ? `b:${bottle}` : `f:${t.fid}`;
}

/** The room bottle a target stands for, if any. */
export function bottleFor(t: WantTarget, idx: WantsIndex): string | null {
  return t.kind === 'bottle' ? t.fragrance_id : idx.bottleByFid.get(t.fid) ?? null;
}

/** My want for this perfume, however it was added (from the catalog or from the bottle). */
/** A row (want, owned, wear) of `memberId` that points at the same perfume, however it was added. */
export function findWant<R extends Pick<Want, 'id' | 'member_id' | 'fid' | 'fragrance_id'>>(
  rows: R[], memberId: string, t: WantTarget, idx: WantsIndex,
): R | undefined {
  const key = targetKey(t, idx);
  return rows.find((w) => w.member_id === memberId && wantKey(w, idx) === key);
}

interface RankingLike {
  member_id: string;
  fragrance_id: string;
  tier: Tier;
}

/** The tier `memberId` gave the room bottle behind this target, or null. */
export function tierFor(t: WantTarget, memberId: string, rankings: RankingLike[], idx: WantsIndex): Tier | null {
  const bottle = bottleFor(t, idx);
  if (!bottle) return null;
  return rankings.find((r) => r.member_id === memberId && r.fragrance_id === bottle)?.tier ?? null;
}

export interface Wanter {
  memberId: string;
  name: string;
  want: Want;
}

export interface Ranker {
  memberId: string;
  name: string;
  tier: Tier;
}

export interface WantGroup {
  key: string;
  name: string;
  house: string;
  /** The room bottle, while it's still in the room. */
  bottleId: string | null;
  /** Wanted from a room bottle that has since been removed. */
  removed: boolean;
  /** For "Smells like…" and "Add to room". */
  fid: number | null;
  /** Oldest want first. */
  wanters: Wanter[];
  /** Who ranked the room bottle, best tier first. */
  rankedBy: Ranker[];
  /** Newest want's time. */
  latest: string;
}

/**
 * One entry per perfume wanted by anyone, most wanted first (then most recently wanted). Wants of
 * people no longer in the room are left out.
 */
export function groupWants(
  wants: Want[],
  idx: WantsIndex,
  rankings: RankingLike[],
  members: Array<{ id: string; display_name: string }>,
): WantGroup[] {
  const names = new Map(members.map((m) => [m.id, m.display_name]));
  const groups = new Map<string, WantGroup>();
  for (const w of wants) {
    const name = names.get(w.member_id);
    if (name === undefined) continue;
    const key = wantKey(w, idx);
    let g = groups.get(key);
    if (!g) {
      const bottleId = key.startsWith('b:') && idx.bottles.has(key.slice(2)) ? key.slice(2) : null;
      const bottle = bottleId ? idx.bottles.get(bottleId)! : null;
      g = {
        key,
        name: bottle?.name ?? w.name,
        house: bottle?.house ?? w.house,
        bottleId,
        removed: key.startsWith('b:') && !bottleId,
        fid: (bottleId ? idx.fidByBottle.get(bottleId) : undefined) ?? w.fid,
        wanters: [],
        rankedBy: [],
        latest: w.created_at,
      };
      groups.set(key, g);
    }
    if (g.fid === null && w.fid !== null) g.fid = w.fid;
    // One row per member, even if the database briefly holds two (catalog + bottle).
    if (!g.wanters.some((x) => x.memberId === w.member_id)) g.wanters.push({ memberId: w.member_id, name, want: w });
    if (w.created_at > g.latest) g.latest = w.created_at;
  }

  for (const g of groups.values()) {
    g.wanters.sort((a, b) => a.want.created_at.localeCompare(b.want.created_at));
    if (!g.bottleId) continue;
    for (const r of rankings) {
      const name = names.get(r.member_id);
      if (r.fragrance_id === g.bottleId && name !== undefined) g.rankedBy.push({ memberId: r.member_id, name, tier: r.tier });
    }
    g.rankedBy.sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || a.name.localeCompare(b.name));
  }

  return [...groups.values()].sort(
    (a, b) => b.wanters.length - a.wanters.length || b.latest.localeCompare(a.latest) || a.name.localeCompare(b.name),
  );
}

/** What a toggle for this entry adds: the room bottle, else the Fragrantica perfume. Null for a removed bottle. */
export function targetOf(g: WantGroup): WantTarget | null {
  if (g.bottleId) return { kind: 'bottle', fragrance_id: g.bottleId, name: g.name, house: g.house };
  if (g.fid !== null) return { kind: 'fid', fid: g.fid, name: g.name, house: g.house };
  return null;
}

export interface MyWant {
  group: WantGroup;
  mine: Want;
  /** Everyone else who wants it. */
  others: Wanter[];
}

/** My list, newest first. */
export function myWants(groups: WantGroup[], meId: string): MyWant[] {
  const out: MyWant[] = [];
  for (const group of groups) {
    const me = group.wanters.find((w) => w.memberId === meId);
    if (me) out.push({ group, mine: me.want, others: group.wanters.filter((w) => w.memberId !== meId) });
  }
  return out.sort((a, b) => b.mine.created_at.localeCompare(a.mine.created_at));
}

/** "Dana", "Dana and Sam", "Dana, Sam and Lee". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** "Dana ranked it A", "Dana ranked it A, Sam C". The current member reads as "You". */
export function rankedText(rankedBy: Ranker[], meId: string): string {
  return rankedBy
    .map((r, i) => `${r.memberId === meId ? 'You' : r.name}${i === 0 ? ' ranked it' : ''} ${r.tier}`)
    .join(', ');
}
