import { useDeferredValue, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import './addflow.css';
import { useCatalog } from '../hooks/useCatalog';
import { useLongTail } from '../hooks/useLongTail';
import { useProfiles } from '../hooks/useProfiles';
import { entryForHit, fragranticaHits, hitDetail, hitName, rowKey, tailKey, type FragranticaHit } from '../lib/addflow';
import { searchCatalog, suggestTerms, type CatalogEntry } from '../lib/catalog';
import {
  applyEntry, draftToFragrance, EMPTY_DRAFT, nameOptions, popularEntries, roomVocab, validYear, withPending,
  type Draft, type NameOption, type TokenKey,
} from '../lib/details';
import { dedupeKey } from '../lib/normalize';
import { POPULAR } from '../lib/popular';
import { fold, looseKey } from '../lib/reference';
import { CONCENTRATIONS, type Fragrance, type FragrancePatch } from '../lib/types';
import Combobox from './Combobox';
import TokenInput from './TokenInput';

interface Props {
  idPrefix: string;
  fragrances: Fragrance[];
  initial?: Draft;
  /** The entry `initial` was filled from (a ?fid= prefill), so picking another swaps its details cleanly. */
  initialEntry?: CatalogEntry | null;
  /** The row being edited: it can't count as its own duplicate. */
  editingId?: string;
  submitLabel: string;
  busyLabel: string;
  onSubmit: (fragrance: FragrancePatch) => Promise<boolean>;
  /** Picking a bottle already in the room opens it. Add mode only. */
  onOpen?: (id: string) => void;
  onCancel?: () => void;
}

export function CatalogCredit() {
  return (
    <p className="fine muted">
      Suggestions use data from <a href="https://www.parfumo.com/">Parfumo</a>, via the{' '}
      <a href="https://github.com/rfordatascience/tidytuesday/tree/main/data/2024/2024-12-10">TidyTuesday</a> dataset,
      and newer perfumes from <a href="https://www.fragrantica.com/">Fragrantica</a> (community data, CC BY-NC-SA 4.0).
      Both have gaps, so check what they fill in.
    </p>
  );
}

function describe(e: CatalogEntry) {
  return [e.brand, e.year, e.concentration].filter(Boolean).join(' · ');
}

/** A name suggestion: the room, the catalog, or (once loaded) the Fragrantica table / long tail. */
type FormOption = NameOption | { kind: 'ft'; hit: FragranticaHit } | { kind: 'more'; state: 'offer' | 'loading' | 'down' };

/** Marks where a suggestion's data comes from, for entries that aren't from the main catalog. */
export function SourceBadge({ label = 'Fragrantica' }: { label?: string }) {
  return <span className="source-badge">{label}</span>;
}

export default function FragranceForm({
  idPrefix, fragrances, initial = EMPTY_DRAFT, initialEntry = null, editingId, submitLabel, busyLabel, onSubmit, onOpen, onCancel,
}: Props) {
  const { catalog, status } = useCatalog();
  const [draft, setDraft] = useState<Draft>(initial);
  const [pending, setPending] = useState<Partial<Record<TokenKey, string>>>({});
  const [busy, setBusy] = useState(false);
  const lastPick = useRef<CatalogEntry | null>(initialEntry);
  // The full Fragrantica table and the long tail load (in parallel) only after someone asks.
  const [wantFt, setWantFt] = useState(false);
  const table = useProfiles(wantFt);
  const tail = useLongTail(wantFt);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const vocab = useMemo(() => roomVocab(fragrances), [fragrances]);
  const others = useMemo(() => fragrances.filter((f) => f.id !== editingId), [fragrances, editingId]);
  const taken = useMemo(
    () => new Set(others.flatMap((f) => [dedupeKey(f.name, f.house), looseKey(f.name, f.house)])),
    [others],
  );

  const baseOptions = useMemo(() => {
    const found = catalog ? searchCatalog(catalog, draft.name) : [];
    const entries = [...found, ...popularEntries(POPULAR, draft.name, catalog)];
    return nameOptions(draft.name, others, entries, !!onOpen);
  }, [catalog, draft.name, others, onOpen]);

  // Add mode only, for a real query, and not just after picking a suggestion.
  const query = fold(draft.name);
  const offerFt = !!onOpen && query.length >= 2 && lastPick.current?.name !== draft.name;
  // Whatever is loaded (here or by another tab) joins the suggestions, below the catalog's.
  const profiles = table.profiles;
  const longTail = tail.longTail;
  // ~140k rows to scan: deferred, so typing never waits on it (the catalog's hits don't).
  const ftQuery = useDeferredValue(draft.name);
  const ftHits = useMemo(() => {
    if (!offerFt || (!profiles && !longTail) || fold(ftQuery).length < 2) return [];
    const shown = new Set(baseOptions.flatMap((o) => (o.kind === 'catalog' && o.entry.fid ? [o.entry.fid] : [])));
    const t = profiles?.table;
    return fragranticaHits(
      profiles, longTail, ftQuery, 6,
      (r) => shown.has(t!.id[r]) || taken.has(rowKey(t!, r)),
      (r) => shown.has(longTail!.id[r]) || taken.has(tailKey(longTail!, r)),
    );
  }, [profiles, longTail, offerFt, ftQuery, baseOptions, taken]);
  const ftReady = !!profiles && !!longTail;
  const ftDown = wantFt && !ftReady && [table.status, tail.status].some((st) => st === 'failed' || st === 'missing');
  // The offer also closes the suggestion list, which would otherwise cover the link below the field.
  const moreState: 'offer' | 'loading' | 'down' | null = offerFt && !ftReady ? (!wantFt ? 'offer' : ftDown ? 'down' : 'loading') : null;
  const options = useMemo<FormOption[]>(
    () => [...baseOptions, ...ftHits.map((hit) => ({ kind: 'ft' as const, hit })), ...(moreState ? [{ kind: 'more' as const, state: moreState }] : [])],
    [baseOptions, ftHits, moreState],
  );

  const retryFt = () => {
    table.retry();
    tail.retry();
  };

  // After "Search all of Fragrantica", back to the name field: its list shows the new hits as they land.
  const nameId = `${idPrefix}-name`;
  useEffect(() => {
    if (wantFt) document.getElementById(nameId)?.focus();
  }, [wantFt, nameId]);

  const houses = useMemo(
    () => suggestTerms(draft.house, vocab.houses, catalog?.brands ?? []),
    [draft.house, vocab.houses, catalog],
  );

  const named = draft.name.trim() && draft.house.trim();
  const isDuplicate = !!named && (taken.has(dedupeKey(draft.name, draft.house)) || taken.has(looseKey(draft.name, draft.house)));
  const duplicateOf = isDuplicate
    ? others.find((f) => dedupeKey(f.name, f.house) === dedupeKey(draft.name, draft.house) || looseKey(f.name, f.house) === looseKey(draft.name, draft.house))
    : undefined;
  const yearOk = validYear(draft.year);

  function pickName(option: FormOption) {
    if (option.kind === 'more') {
      if (option.state === 'offer') setWantFt(true);
      if (option.state === 'down') retryFt();
      return false;
    }
    if (option.kind === 'room') {
      onOpen?.(option.fragrance.id);
      return;
    }
    const entry = option.kind === 'ft' ? entryForHit(catalog, profiles, longTail, option.hit) : option.entry;
    setDraft(applyEntry(draft, entry, lastPick.current));
    lastPick.current = entry;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!named || isDuplicate || !yearOk) return;
    setBusy(true);
    const ok = await onSubmit(draftToFragrance(withPending(draft, pending)));
    setBusy(false);
    if (ok && !editingId) {
      setDraft(EMPTY_DRAFT);
      setPending({});
      lastPick.current = null;
      setWantFt(false);
    }
  }

  const tokenProps = (key: TokenKey) => ({
    id: `${idPrefix}-${key}`,
    tokens: draft[key],
    onChange: (v: string[]) => set(key, v),
    text: pending[key] ?? '',
    onTextChange: (text: string) => setPending((p) => ({ ...p, [key]: text })),
  });

  const tokenField = (key: 'accords' | 'top' | 'heart' | 'base' | 'other', label: string, placeholder: string) => {
    const isAccord = key === 'accords';
    return (
      <TokenInput
        {...tokenProps(key)}
        label={label}
        suggest={(q, chosen) => suggestTerms(
          q,
          isAccord ? vocab.accords : vocab.notes,
          (isAccord ? catalog?.accords : catalog?.notes) ?? [],
          chosen,
        )}
        placeholder={placeholder}
      />
    );
  };

  return (
    <form className="stack-sm" onSubmit={submit}>
      <div className="form-grid">
        <div className="field">
          <label className="label" htmlFor={`${idPrefix}-name`}>Name</label>
          <Combobox
            id={nameId}
            value={draft.name}
            onValueChange={(v) => set('name', v)}
            options={options}
            openOnFocus={wantFt}
            optionKey={(o) => (o.kind === 'room' ? `room:${o.fragrance.id}`
              : o.kind === 'ft' ? `ft:${o.hit.kind}:${o.hit.row}`
              : o.kind === 'more' ? 'more'
              : `cat:${o.entry.name}|${o.entry.brand}|${o.entry.year}|${o.entry.concentration}`)}
            renderOption={(o) => (o.kind === 'more' ? (
              <span className="combo-more">
                {o.state === 'offer' ? 'Search all of Fragrantica…' : o.state === 'loading' ? 'Loading Fragrantica perfumes…' : 'Fragrantica isn’t available. Try again'}
              </span>
            ) : o.kind === 'room' ? (
              <>
                <span className="combo-main">{o.fragrance.name}</span>
                <span className="combo-sub">{o.fragrance.house} · in this room</span>
              </>
            ) : o.kind === 'ft' ? (
              <>
                <span className="combo-main">
                  {hitName(profiles, longTail, o.hit)}
                  <SourceBadge />
                </span>
                <span className="combo-sub">{hitDetail(profiles, longTail, o.hit)}</span>
              </>
            ) : (
              <>
                <span className="combo-main">
                  {o.entry.name}
                  {o.entry.source === 'fragrantica' && <SourceBadge />}
                </span>
                <span className="combo-sub">{describe(o.entry)}</span>
              </>
            ))}
            onPick={pickName}
            maxLength={80}
            placeholder="Start typing: Aventus"
            required
          />
        </div>
        <div className="field">
          <label className="label" htmlFor={`${idPrefix}-house`}>House</label>
          <Combobox
            id={`${idPrefix}-house`}
            value={draft.house}
            onValueChange={(v) => set('house', v)}
            options={houses}
            optionKey={(o) => o}
            renderOption={(o) => o}
            onPick={(o) => set('house', o)}
            maxLength={60}
            placeholder="Creed"
            required
          />
        </div>
      </div>

      {offerFt && (!ftReady || ftHits.length === 0) && (
        <div className="ft-fallback" aria-live="polite">
          {!wantFt && !ftReady ? (
            <button type="button" className="btn-link ft-more" onClick={() => setWantFt(true)}>
              Search all of Fragrantica
            </button>
          ) : ftDown ? (
            <p className="muted small" role="status">
              Fragrantica search isn’t available right now.{' '}
              <button type="button" className="btn-link" onClick={retryFt}>Try again</button>
            </p>
          ) : !ftReady ? (
            <p className="muted small" role="status">Loading Fragrantica perfumes…</p>
          ) : (
            <p className="muted small" role="status">No Fragrantica perfume matches “{draft.name.trim()}”. You can still type it in.</p>
          )}
        </div>
      )}

      {status === 'failed' && (
        <p className="muted small" role="status">Suggestions aren’t available right now. You can still type everything in.</p>
      )}

      <fieldset className="field">
        <legend className="label">Concentration · optional</legend>
        <div className="segmented" role="radiogroup">
          {CONCENTRATIONS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={draft.concentration === c}
              className={draft.concentration === c ? 'is-on' : ''}
              onClick={() => set('concentration', draft.concentration === c ? '' : c)}
            >
              {c}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="form-grid">
        <div className="field">
          <label className="label" htmlFor={`${idPrefix}-year`}>Year · optional</label>
          <input
            id={`${idPrefix}-year`}
            inputMode="numeric"
            maxLength={4}
            value={draft.year}
            onChange={(e) => set('year', e.target.value)}
            aria-invalid={!yearOk}
            placeholder="2010"
          />
          {!yearOk && <p className="error small">Use a four-digit year.</p>}
        </div>
        <TokenInput
          {...tokenProps('perfumers')}
          label="Perfumers · optional"
          suggest={(q, chosen) => suggestTerms(q, vocab.perfumers, catalog?.perfumers ?? [], chosen)}
          placeholder="Add a name"
          lowercase={false}
        />
      </div>

      {tokenField('accords', 'Accords · the overall character', 'woody, fresh')}
      {tokenField('top', 'Top notes', 'bergamot')}
      {tokenField('heart', 'Heart notes', 'jasmine')}
      {tokenField('base', 'Base notes', 'vanilla')}
      {tokenField('other', 'Other notes · not sure where they sit', 'Anything else')}

      {isDuplicate && (
        <p className="error small" role="status">
          Already in this room.{' '}
          {duplicateOf && onOpen && (
            <button type="button" className="btn-link" onClick={() => onOpen(duplicateOf.id)}>Open it</button>
          )}
        </p>
      )}
      <div className="form-actions">
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>}
        <button className="btn btn-primary" disabled={busy || !named || isDuplicate || !yearOk}>
          {busy ? busyLabel : submitLabel}
        </button>
      </div>
      <CatalogCredit />
    </form>
  );
}
