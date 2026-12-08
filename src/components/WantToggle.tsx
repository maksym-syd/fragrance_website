import { useRef, useState } from 'react';
import type { WriteResult } from '../hooks/useRoom';
import type { Catalog } from '../lib/catalog';
import type { Profiles } from '../lib/fragrantica-format';
import { entryForBottle, rowForBottle, type Bottle } from '../lib/profiles';
import type { Want, WantTarget } from '../lib/wants';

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
