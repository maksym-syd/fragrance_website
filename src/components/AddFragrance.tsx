import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { RoomApi } from '../hooks/useRoom';
import { useCatalog } from '../hooks/useCatalog';
import { useLongTail } from '../hooks/useLongTail';
import { useProfiles } from '../hooks/useProfiles';
import { parseFid, resolvePrefill } from '../lib/addflow';
import { applyEntry, EMPTY_DRAFT, quickAddDetail } from '../lib/details';
import { dedupeKey } from '../lib/normalize';
import { POPULAR } from '../lib/popular';
import { looseKey } from '../lib/reference';
import type { NewFragrance } from '../lib/types';
import FragranceForm from './FragranceForm';

export default function AddFragrance({ api, onOpen }: { api: RoomApi; onOpen: (id: string) => void }) {
  const { catalog, status: catalogStatus } = useCatalog();
  const [params, setParams] = useSearchParams();
  const rawFid = params.get('fid');
  const fid = parseFid(rawFid);
  // The table and the long tail are fetched (in parallel) for a prefill only when the catalog
  // doesn't carry the perfume.
  const needFt = fid !== null && catalogStatus !== 'loading' && !catalog?.byFid.has(fid);
  const table = useProfiles(needFt);
  const tail = useLongTail(needFt);
  const prefill = resolvePrefill(rawFid, catalog, catalogStatus, table.profiles, table.status, tail.longTail, tail.status);
  const ftDown = [table.status, tail.status].some((st) => st === 'failed' || st === 'missing');
  const clearFid = () => setParams((p) => {
    p.delete('fid');
    return p;
  }, { replace: true });
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string; id?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');

  const existing = useMemo(
    () => new Set(api.fragrances.flatMap((f) => [dedupeKey(f.name, f.house), looseKey(f.name, f.house)])),
    [api.fragrances],
  );
  const available = POPULAR.filter((p) => !existing.has(dedupeKey(p.name, p.house)) && !existing.has(looseKey(p.name, p.house)));
  const q = search.trim().toLowerCase();
  const quick = q
    ? available.filter((p) => [p.name, p.house, ...p.notes].some((t) => t.toLowerCase().includes(q)))
    : available;

  async function add(f: NewFragrance) {
    setBusy(true);
    // The ?fid= perfume, unless the form was changed to a different one before adding.
    const fromFid = prefill.kind === 'entry' && looseKey(f.name, f.house) === looseKey(prefill.entry.name, prefill.entry.brand) ? fid : null;
    const res = await api.addFragrance(f, { fid: fromFid });
    setBusy(false);
    if (res.ok) {
      const id = (res as { data?: { id: string } | null }).data?.id;
      setMessage({ kind: 'success', text: `Added ${f.name}.`, id });
      if (rawFid !== null) clearFid();
      return true;
    }
    setMessage({ kind: 'error', text: res.message ?? 'Could not add' });
    return false;
  }

  return (
    <div className="add-layout">
      <div className="card stack-sm">
        <h2 className="h2">Add a fragrance</h2>
        {prefill.kind === 'loading' ? (
          <div className="stack-sm" aria-busy="true">
            <p className="prefill-note" role="status">Looking up that perfume…</p>
            <button type="button" className="btn-link" onClick={clearFid}>Add something else instead</button>
          </div>
        ) : (
          <>
            {prefill.kind === 'unknown' && (
              <p className="prefill-note" role="status">
                {ftDown && fid !== null ? (
                  <>
                    Couldn’t load that perfume right now.{' '}
                    <button type="button" className="btn-link" onClick={() => { table.retry(); tail.retry(); }}>Try again</button>{' '}
                    or search for it by name.
                  </>
                ) : (
                  'We couldn’t find that perfume. Search for it by name instead.'
                )}
              </p>
            )}
            {prefill.kind === 'entry' && (
              <p className="prefill-note" role="status">
                Filled in from {prefill.entry.source === 'fragrantica' ? 'Fragrantica' : 'the catalog'}
                {prefill.fewVotes ? ' (few votes, so details may be thin)' : ''}. Check it, then add it.
              </p>
            )}
            <FragranceForm
              key={prefill.kind === 'entry' ? `fid:${rawFid}` : 'blank'}
              idPrefix="f"
              fragrances={api.fragrances}
              initial={prefill.kind === 'entry' ? applyEntry(EMPTY_DRAFT, prefill.entry, null) : undefined}
              initialEntry={prefill.kind === 'entry' ? prefill.entry : null}
              submitLabel="Add fragrance"
              busyLabel="Adding…"
              onSubmit={add}
              onOpen={onOpen}
            />
          </>
        )}
        {message && (
          <p className={message.kind} role="status">
            {message.text}{' '}
            {message.id && (
              <button type="button" className="btn-link" onClick={() => onOpen(message.id!)}>Rank it now</button>
            )}
          </p>
        )}
      </div>

      <section className="stack-sm">
        <header className="section-head">
          <h2 className="h2">Quick add</h2>
          <span className="label">{available.length} picks</span>
        </header>
        {available.length > 0 && (
          <input
            type="search"
            aria-label="Search quick add"
            placeholder="Search name, house or note (e.g. fig, Byredo)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
        {available.length === 0 ? (
          <p className="muted">You’ve added every one of them. Impressive shelf.</p>
        ) : quick.length === 0 ? (
          <p className="muted">No matches. Add it with the form instead.</p>
        ) : (
          <ul className="quick-list">
            {quick.map((p) => (
              <li key={dedupeKey(p.name, p.house)}>
                <button className="quick-item" disabled={busy} onClick={() => add(quickAddDetail(p, catalog))}>
                  <span className="frag-row-text">
                    <span className="frag-name">{p.name}</span>
                    <span className="muted small">{p.house}</span>
                  </span>
                  <span className="quick-plus" aria-hidden>+</span>
                  <span className="sr-only">Add</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
