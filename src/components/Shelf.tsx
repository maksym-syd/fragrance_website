import { useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import type { RoomApi, WriteResult } from '../hooks/useRoom';
import type { Catalog } from '../lib/catalog';
import type { Profiles } from '../lib/fragrantica-format';
import { OWNED_KINDS, OWNED_LABEL, WEAR_NOTE_MAX, type Owned, type OwnedKind, type Wear } from '../lib/profile';
import { shelfState, type ShelfState } from '../lib/shelf';
import type { Want, WantTarget } from '../lib/wants';
import { wantsIndex, type WantsIndex } from '../lib/wants-view';
import { shelfOf } from './shelf-api';
import { bottleFid, WantToggle } from './WantToggle';

export interface ShelfActions {
  addWant: (t: WantTarget) => Promise<WriteResult>;
  removeWant: (id: string) => Promise<WriteResult>;
  addOwned: (t: WantTarget, kind: OwnedKind) => Promise<WriteResult>;
  removeOwned: (id: string) => Promise<WriteResult>;
  addWear: (t: WantTarget, note?: string) => Promise<WriteResult>;
  removeWear: (id: string) => Promise<WriteResult>;
}

/** One write at a time per control, so a double tap doesn't add twice. */
function useRunner() {
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      await fn();
    } finally {
      busy.current = false;
      setPending(false);
    }
  };
  return { pending, run };
}

/** What the closed control says: "Have / wear", "✓ Decant", "✓ Worn today", "✓ Decant · worn today". */
export function shelfSummary(state: Pick<ShelfState, 'owned' | 'worn'>): string {
  const parts: string[] = [];
  if (state.owned) parts.push(OWNED_LABEL[state.owned.kind]);
  if (state.worn) parts.push(parts.length ? 'worn today' : 'Worn today');
  return parts.length ? parts.join(' · ') : 'Have / wear';
}

/**
 * The shelf control for one perfume: Want to smell (while it makes sense), then a small
 * disclosure with "In my collection" (full bottle, decant, sample) and "Wearing today".
 * `inline` shows the panel open, for the tier sheet. Every label names the perfume for
 * screen readers, since a list shows many of these.
 */
export function ShelfControl({
  target,
  state,
  actions,
  inline = false,
  className = '',
}: {
  target: WantTarget;
  state: ShelfState;
  actions: ShelfActions;
  inline?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const want = state.showWant ? (
    <WantToggle target={target} want={state.want} onAdd={actions.addWant} onRemove={actions.removeWant} className={className} />
  ) : null;
  const panel = <ShelfPanel target={target} state={state} actions={actions} />;

  if (inline) {
    return (
      <div className="shelf-inline">
        {want}
        {panel}
      </div>
    );
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    // Inside a sheet, Escape closes this panel first, not the sheet.
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();
    setOpen(false);
    trigger.current?.focus();
  };
  const on = !!(state.owned || state.worn);
  return (
    <>
      {want}
      <button
        ref={trigger}
        type="button"
        className={`shelf-trigger ${on ? 'is-on' : ''} ${className}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        {on && <span className="want-mark" aria-hidden>✓</span>}
        {shelfSummary(state)}
        <span className="sr-only">: {target.name}</span>
        <span className="shelf-caret" aria-hidden>▾</span>
      </button>
      {open && (
        <div id={panelId} className="shelf-panel" role="group" aria-label={`${target.name}: collection and wearing today`} onKeyDown={onKeyDown}>
          {panel}
        </div>
      )}
    </>
  );
}

function ShelfPanel({ target, state, actions }: { target: WantTarget; state: ShelfState; actions: ShelfActions }) {
  const { pending, run } = useRunner();
  const [note, setNote] = useState('');
  const noteId = useId();
  const { owned, worn } = state;

  function wear(e: FormEvent) {
    e.preventDefault();
    const text = note.trim();
    void run(async () => {
      const res = await actions.addWear(target, text || undefined);
      if (res.ok) setNote('');
    });
  }

  return (
    <div className="shelf-body" aria-busy={pending || undefined}>
      <fieldset className="shelf-section">
        <legend className="label">
          In my collection<span className="sr-only">: {target.name}</span>
        </legend>
        <div className="shelf-kinds">
          {OWNED_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              className="shelf-kind"
              aria-pressed={owned?.kind === k}
              onClick={() => owned?.kind !== k && run(() => actions.addOwned(target, k))}
            >
              {OWNED_LABEL[k]}
            </button>
          ))}
        </div>
        {owned && (
          <button type="button" className="btn-link small" onClick={() => run(() => actions.removeOwned(owned.id))}>
            Remove<span className="sr-only"> {target.name}</span> from my collection
          </button>
        )}
      </fieldset>

      <div className="shelf-section">
        <span className="label" aria-hidden>Wearing today</span>
        {worn ? (
          <p className="shelf-worn small">
            <span className="want-mark" aria-hidden>✓</span>
            <span>
              Worn today<span className="sr-only">: {target.name}</span>
              {worn.note && <span className="muted"> · “{worn.note}”</span>}
            </span>
            <button type="button" className="btn-link" onClick={() => run(() => actions.removeWear(worn.id))}>
              Undo<span className="sr-only"> wearing {target.name} today</span>
            </button>
          </p>
        ) : (
          <form className="shelf-wear" onSubmit={wear}>
            <label className="sr-only" htmlFor={noteId}>Note about wearing {target.name} today (optional)</label>
            <input
              id={noteId}
              value={note}
              maxLength={WEAR_NOTE_MAX}
              placeholder="Note (optional)"
              autoComplete="off"
              onChange={(e) => setNote(e.target.value)}
            />
            <button type="submit" className="btn btn-sm">
              Wearing it today<span className="sr-only">: {target.name}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

export interface ShelfTools {
  idx: WantsIndex;
  wants: Want[];
  owned: Owned[];
  wears: Wear[];
  /** Everything about me and this perfume, matched across catalog and bottle rows. */
  state: (t: WantTarget) => ShelfState;
  /** The control; `inline` for the tier sheet. */
  control: (t: WantTarget, opts?: { inline?: boolean; className?: string }) => ReactNode;
}

/** Everything a screen needs to show and change my shelf. Stable while the rows are. */
export function useShelfTools(api: RoomApi, catalog: Catalog | null, profiles: Profiles | null): ShelfTools {
  const { wants, addWant, removeWant, wantFor } = api;
  const shelf = shelfOf(api);
  const { owned, wears, addOwned, removeOwned, ownedFor, addWear, removeWear } = shelf;
  const meId = api.me?.id ?? '';
  const idx = useMemo(
    () => wantsIndex(api.fragrances, (f) => bottleFid(catalog, profiles, f)),
    [api.fragrances, catalog, profiles],
  );
  const rankings = api.rankings;
  return useMemo(() => {
    const actions: ShelfActions = { addWant, removeWant, addOwned, removeOwned, addWear, removeWear };
    const now = new Date();
    const state = (t: WantTarget): ShelfState => {
      const s = shelfState(t, meId, { wants, owned, wears, rankings }, idx, now);
      // Exact matches from the API first; the key match above catches a catalog row whose
      // perfume is now a room bottle, or the reverse.
      const want = wantFor(t) ?? s.want;
      const mine = ownedFor(t) ?? s.owned;
      return { ...s, want, owned: mine, showWant: !mine && !s.tier };
    };
    const control = (t: WantTarget, opts: { inline?: boolean; className?: string } = {}) => (
      <ShelfControl target={t} state={state(t)} actions={actions} inline={opts.inline} className={opts.className} />
    );
    return { idx, wants, owned, wears, state, control };
  }, [idx, wants, owned, wears, meId, rankings, wantFor, ownedFor, addWant, removeWant, addOwned, removeOwned, addWear, removeWear]);
}
