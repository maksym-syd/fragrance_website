import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { RoomApi, WriteResult } from '../hooks/useRoom';
import type { Catalog } from '../lib/catalog';
import type { Profiles } from '../lib/fragrantica-format';
import { entryForBottle, rowForBottle, type Bottle } from '../lib/profiles';
import type { Tier } from '../lib/types';
import type { Want, WantTarget } from '../lib/wants';
import { findWant, tierFor, wantsIndex, type WantsIndex } from '../lib/wants-view';

/**
 * A room bottle's Fragrantica id: the table match when the table is loaded (as For you and Search
 * resolve bottles), else the catalog's exact match, else null.
 */
export function bottleFid(catalog: Catalog | null, profiles: Profiles | null, bottle: Bottle): number | null {
  if (profiles) {
    const row = rowForBottle(catalog, profiles, bottle);
    return row === null ? null : profiles.table.id[row];
  }
  return (catalog && entryForBottle(catalog, bottle)?.fid) || null;
}

/**
 * "Want to smell" on or off for one perfume. The label stays put and aria-pressed carries the
 * state; the perfume's name is added for screen readers, since a list shows many of these.
 */
export function WantToggle({
  target,
  want,
  onAdd,
  onRemove,
  className = '',
}: {
  target: WantTarget;
  want: Want | undefined;
  onAdd: (t: WantTarget) => Promise<WriteResult>;
  onRemove: (id: string) => Promise<WriteResult>;
  className?: string;
}) {
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const on = !!want;
  return (
    <button
      type="button"
      className={`want-toggle ${className}`}
      aria-pressed={on}
      aria-busy={pending || undefined}
      onClick={async () => {
        if (busy.current) return;
        busy.current = true;
        setPending(true);
        try {
          if (want) await onRemove(want.id);
          else await onAdd(target);
        } finally {
          busy.current = false;
          setPending(false);
        }
      }}
    >
      <span className="want-mark" aria-hidden>{on ? '✓' : '+'}</span>
      Want to smell<span className="sr-only"> {target.name}</span>
    </button>
  );
}

export interface WantTools {
  idx: WantsIndex;
  wants: Want[];
  /** My want for this perfume, from the catalog or from the bottle. */
  mine: (t: WantTarget) => Want | undefined;
  /** My tier for the room bottle behind it. */
  myTier: (t: WantTarget) => Tier | null;
  /** The toggle; null once I've ranked the bottle behind it (ranking clears the want anyway). */
  toggle: (t: WantTarget, className?: string) => ReactNode;
}

/** Everything a screen needs to show and flip wants. Stable while the wants and rankings are. */
export function useWantTools(api: RoomApi, catalog: Catalog | null, profiles: Profiles | null): WantTools {
  const { wants, addWant, removeWant, wantFor } = api;
  const meId = api.me?.id ?? '';
  const idx = useMemo(
    () => wantsIndex(api.fragrances, (f) => bottleFid(catalog, profiles, f)),
    [api.fragrances, catalog, profiles],
  );
  const rankings = api.rankings;
  return useMemo(() => {
    // Exact first (wantFor); then a catalog want whose perfume is now a room bottle, or the reverse.
    const mine = (t: WantTarget) => wantFor(t) ?? findWant(wants, meId, t, idx);
    const myTier = (t: WantTarget) => tierFor(t, meId, rankings, idx);
    const toggle = (t: WantTarget, className?: string) =>
      myTier(t) ? null : <WantToggle target={t} want={mine(t)} onAdd={addWant} onRemove={removeWant} className={className} />;
    return { idx, wants, mine, myTier, toggle };
  }, [idx, wants, meId, rankings, addWant, removeWant, wantFor]);
}
