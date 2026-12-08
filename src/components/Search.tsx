import { memo, useCallback, useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useCatalog } from '../hooks/useCatalog';
import { useLongTail } from '../hooks/useLongTail';
import { useProfiles } from '../hooks/useProfiles';
import type { RoomApi } from '../hooks/useRoom';
import { familiesForTable } from '../lib/families';
import { SEASON_ORDER, type ProfileTable, type Profiles } from '../lib/fragrantica-format';
import { CONCENTRATION_CODES } from '../lib/catalog';
import { tailRowForBottle, tailRowsForSearch, tailUrl, type LongTail } from '../lib/longtail';
import { fragranticaUrl, rowForBottle } from '../lib/profiles';
import {
  accordForRef,
  accordStrength,
  EMPTY_STATE,
  PAGE,
  readSearchParams,
  resolveRef,
  roomMarks,
  runSearch,
  safeHttpsUrl,
  suggestNames,
  suggestPicks,
  weightsFor,
  writeSearchParams,
  type AccordCond,
  type Dir,
  type NoteCond,
  type Pick,
  type RoomMark,
  type SearchResult,
  type SearchState,
  type SortKey,
} from '../lib/search';
import type { SimilarHit } from '../lib/similar';
import Combobox from './Combobox';
import { Empty, TierLetter } from './ui';
import { useShelfTools } from './Shelf';

// Everything from the table is scraped third-party text: it is only ever rendered as React text,
// and Fragrantica links are built from the numeric id and slug (fragranticaUrl).

const LICENSE_URL = 'https://creativecommons.org/licenses/by-nc-sa/4.0/';
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const fmt = new Intl.NumberFormat('en');
const GENDER_LABEL = { m: 'Masculine', f: 'Feminine', u: 'Unisex' } as const;
const POS_LABEL = { t: 'top', m: 'heart', b: 'base' } as const;

/** Search tab: the whole Fragrantica table, filtered and sorted in either direction. */
export default function Search({ api }: { api: RoomApi }) {
  const { profiles, status, error, retry } = useProfiles(true);
  // Plain name searches also list the long tail (few votes, no details). Loads alongside.
  const { longTail } = useLongTail(true);
  const { catalog } = useCatalog();
  const [params, setParams] = useSearchParams();
  const code = api.room!.code;

  // Who ranked what, by table row. The catalog only sharpens the match; the table alone is enough.
  const marks = useMemo(
    () => (profiles ? roomMarks(api.fragrances, api.rankings, api.members, (f) => rowForBottle(catalog, profiles, f)) : new Map<number, RoomMark[]>()),
    [profiles, catalog, api.fragrances, api.rankings, api.members],
  );

  // Long-tail rows that a room bottle stands for.
  const inRoom = useMemo(() => {
    const out = new Set<number>();
    if (longTail) for (const f of api.fragrances) {
      const r = tailRowForBottle(longTail, f);
      if (r !== null) out.add(r);
    }
    return out;
  }, [longTail, api.fragrances]);

  // "Want to smell" per row: the room bottle when one stands for the row, else the perfume itself.
  const tools = useShelfTools(api, catalog, profiles);
  const want = useCallback(
    (row: number) => {
      const t = profiles!.table;
      const fid = t.id[row];
      const bottle = api.fragrances.find((f) => f.id === tools.idx.bottleByFid.get(fid));
      return tools.control(
        bottle
          ? { kind: 'bottle', fragrance_id: bottle.id, name: bottle.name, house: bottle.house }
          : { kind: 'fid', fid, name: t.name[row], house: t.brands[t.brand[row]] },
      );
    },
    [profiles, api.fragrances, tools],
  );

  // ?bottle=<room bottle id> (from a bottle's sheet before the table was loaded) -> ?like=<fid>.
  const bottleId = params.get('bottle');
  const bottle = bottleId ? api.fragrances.find((f) => f.id === bottleId) ?? null : null;
  const bottleRow = bottle && profiles ? rowForBottle(catalog, profiles, bottle) : null;
  useEffect(() => {
    if (!bottleId || !profiles || bottleRow === null) return;
    const next = new URLSearchParams(params);
    next.delete('bottle');
    next.set('like', String(profiles.table.id[bottleRow]));
    setParams(next, { replace: true });
  }, [bottleId, bottleRow, profiles, params, setParams]);

  if (!profiles) {
    if (status === 'missing') return <Empty title="Search isn’t ready yet">The perfume table hasn’t been built for this site yet.</Empty>;
    if (status === 'failed') {
      return (
        <div className="stack-sm">
          <p className="error" role="alert">Couldn’t load the perfume data. {error}</p>
          <button className="btn" onClick={retry}>Try again</button>
        </div>
      );
    }
    return <SearchLoading />;
  }
  if (bottleId && bottleRow === null) {
    return (
      <Empty title={bottle ? `Couldn’t find ${bottle.name} on Fragrantica` : 'That bottle isn’t in this room'}>
        <Link to={`/r/${code}/search`}>Search all perfumes</Link>
      </Empty>
    );
  }
  return <SearchView profiles={profiles} code={code} marks={marks} want={want} longTail={longTail} tailInRoom={inRoom} />;
}

function SearchLoading() {
  return (
    <div className="search stack" aria-busy="true">
      <p role="status" className="muted small">Loading every Fragrantica perfume (about 4 MB, only the first time)…</p>
      <span className="skeleton" style={{ height: 44, borderRadius: 9 }} />
      <ol className="search-list" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="sr-row">
            <span className="skeleton skeleton-text" style={{ '--w': `${60 - i * 8}%` } as React.CSSProperties} />
            <span className="skeleton skeleton-text" style={{ '--w': '40%' } as React.CSSProperties} />
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Everything below the loader, driven by the URL alone. Exported for tests. */
export function SearchView({ profiles, code, marks, want, longTail = null, tailInRoom }: {
  profiles: Profiles;
  code: string;
  marks: Map<number, RoomMark[]>;
  want?: (row: number) => ReactNode;
  longTail?: LongTail | null;
  tailInRoom?: Set<number>;
}) {
  const t = profiles.table;
  const [params, setParams] = useSearchParams();
  const state = useMemo(() => readSearchParams(params), [params]);
  const ranked = useMemo(() => new Set(marks.keys()), [marks]);
  // Typing stays responsive: the list catches up a frame later on slow phones.
  const deferred = useDeferredValue(state);
  const result = useMemo(() => runSearch(t, profiles.byId, deferred, { rankedRows: ranked }), [t, profiles.byId, deferred, ranked]);
  // Plain text searches only: after every table row, never filtered, sorted by numbers or smells-like.
  const tailRows = useMemo(() => (longTail ? tailRowsForSearch(longTail, deferred) : []), [longTail, deferred]);

  /** Filters push a history entry (back undoes them); typing and "show more" replace. */
  const update = (patch: Partial<SearchState>, replace = false) =>
    setParams(writeSearchParams({ ...state, show: PAGE, ...patch }), { replace, preventScrollReset: true });

  const likeRow = result.likeRow;
  return (
    <section className="search stack" aria-labelledby="search-title">
      <h2 id="search-title" className="sr-only">Search perfumes</h2>
      {state.like !== null && (
        <LikeBanner t={t} row={likeRow} onClear={() => update({ like: null, sort: state.sort === 'match' ? null : state.sort })} />
      )}
      <TextBox value={state.q} onChange={(q) => update({ q }, true)} />
      <Conditions t={t} state={state} update={update} />
      <Filters t={t} state={state} update={update} />
      <SortBar t={t} state={state} result={result} update={update} />
      <Results
        t={t} state={state} result={result} code={code} marks={marks} want={want}
        tail={longTail && tailRows.length ? { lt: longTail, rows: tailRows, inRoom: tailInRoom } : null}
        onMore={() => update({ show: state.show + PAGE }, true)}
      />
      <Credit t={t} />
    </section>
  );
}

function LikeBanner({ t, row, onClear }: { t: ProfileTable; row: number | null; onClear: () => void }) {
  return (
    <div className="search-like">
      <div className="search-like-text">
        <span className="label">Smells like</span>
        {row === null ? (
          <span>a perfume that isn’t in the table</span>
        ) : (
          <span><strong>{t.name[row]}</strong> <span className="muted">{t.brands[t.brand[row]]}</span></span>
        )}
        <span className="muted small">First what the Fragrantica community says it smells like, then perfumes with similar notes and accords.</span>
      </div>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onClear}>Clear</button>
    </div>
  );
}

function TextBox({ value, onChange }: { value: string; onChange: (q: string) => void }) {
  return (
    <div className="field">
      <label className="label" htmlFor="search-q">Name, brand or perfumer</label>
      <input id="search-q" type="search" value={value} autoComplete="off" spellCheck={false} placeholder="e.g. Aventus, Amouage, Kurkdjian" onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Notes, families and accords
// ---------------------------------------------------------------------------------------------

const MIN_OPTIONS: Array<[number, string]> = [[1, 'any amount'], [20, '≥ 20'], [40, '≥ 40'], [60, '≥ 60'], [80, '≥ 80'], [100, '100 · strongest']];

function Conditions({ t, state, update }: { t: ProfileTable; state: SearchState; update: (p: Partial<SearchState>) => void }) {
  const [query, setQuery] = useState('');
  const options = useMemo(() => {
    const taken = new Set([...state.notes.map((c) => c.ref), ...state.xNotes, ...state.accords.map((c) => `a:${c.accord}`), ...state.xAccords.map((a) => `a:${a}`)]);
    return suggestPicks(t, query, 12).filter((p) => !taken.has(p.kind === 'accord' ? `a:${p.accord}` : p.ref));
  }, [t, query, state]);

  function pick(p: Pick) {
    setQuery('');
    if (p.kind === 'accord') update({ accords: [...state.accords, { accord: p.accord, min: 1 }] });
    else update({ notes: [...state.notes, { ref: p.ref, min: 1, pos: null }] });
  }

  const setNote = (i: number, c: NoteCond) => update({ notes: state.notes.map((x, k) => (k === i ? c : x)) });
  const setAccord = (i: number, c: AccordCond) => update({ accords: state.accords.map((x, k) => (k === i ? c : x)) });
  const sortGone = (key: string) => (state.sort === key ? { sort: null, dir: null } : {});
  const any = state.notes.length + state.xNotes.length + state.accords.length + state.xAccords.length > 0;

  return (
    <div className="stack-sm">
      <div className="field">
        <label className="label" htmlFor="search-notes">Notes and accords</label>
        <Combobox
          id="search-notes"
          value={query}
          onValueChange={setQuery}
          options={options}
          optionKey={(p) => (p.kind === 'accord' ? `a:${p.accord}` : p.ref)}
          renderOption={(p) => <PickLabel p={p} />}
          onPick={pick}
          openOnFocus
          onEnter={(e) => {
            e.preventDefault();
            if (options[0]) pick(options[0]);
          }}
          placeholder="Add a note, family or accord: oud, rose, vanilla…"
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      {any && (
        <ul className="search-conds">
          {state.notes.map((c, i) => (
            <CondRow
              key={`n${c.ref}`}
              label={<RefLabel t={t} refName={c.ref} />}
              include
              onInclude={(inc) => !inc && update({ notes: state.notes.filter((_, k) => k !== i), xNotes: [...state.xNotes, c.ref], ...sortGone(`n:${c.ref}`) })}
              onRemove={() => update({ notes: state.notes.filter((_, k) => k !== i), ...sortGone(`n:${c.ref}`) })}
            >
              <MinSelect id={`min-n${i}`} value={c.min} what="weight" onChange={(min) => setNote(i, { ...c, min })} />
              <label className="sr-only" htmlFor={`pos-n${i}`}>Position</label>
              <select id={`pos-n${i}`} value={c.pos ?? ''} onChange={(e) => setNote(i, { ...c, pos: (e.target.value || null) as NoteCond['pos'] })}>
                <option value="">anywhere</option>
                <option value="t">top notes</option>
                <option value="m">heart notes</option>
                <option value="b">base notes</option>
              </select>
            </CondRow>
          ))}
          {state.accords.map((c, i) => (
            <CondRow
              key={`a${c.accord}`}
              label={<>{cap(c.accord)} <span className="muted small">accord</span></>}
              include
              onInclude={(inc) => !inc && update({ accords: state.accords.filter((_, k) => k !== i), xAccords: [...state.xAccords, c.accord], ...sortGone(`a:${c.accord}`) })}
              onRemove={() => update({ accords: state.accords.filter((_, k) => k !== i), ...sortGone(`a:${c.accord}`) })}
            >
              <MinSelect id={`min-a${i}`} value={c.min} what="strength" onChange={(min) => setAccord(i, { ...c, min })} />
            </CondRow>
          ))}
          {state.xNotes.map((ref) => (
            <CondRow
              key={`xn${ref}`}
              label={<RefLabel t={t} refName={ref} />}
              include={false}
              onInclude={(inc) => inc && update({ xNotes: state.xNotes.filter((x) => x !== ref), notes: [...state.notes, { ref, min: 1, pos: null }] })}
              onRemove={() => update({ xNotes: state.xNotes.filter((x) => x !== ref) })}
            />
          ))}
          {state.xAccords.map((a) => (
            <CondRow
              key={`xa${a}`}
              label={<>{cap(a)} <span className="muted small">accord</span></>}
              include={false}
              onInclude={(inc) => inc && update({ xAccords: state.xAccords.filter((x) => x !== a), accords: [...state.accords, { accord: a, min: 1 }] })}
              onRemove={() => update({ xAccords: state.xAccords.filter((x) => x !== a) })}
            />
          ))}
        </ul>
      )}
      {state.notes.length > 0 && (
        <p className="fine muted">
          Weight is Fragrantica’s community vote for how much a note stands out, relative to the perfume’s strongest note (100). Set it to 100 to find
          perfumes where that note is the most prominent. A family matches its strongest member.
        </p>
      )}
    </div>
  );
}

function PickLabel({ p }: { p: Pick }) {
  if (p.kind === 'family') {
    return (
      <span className="search-pick">
        <span>{p.label} <span className="muted">family</span></span>
        <span className="muted small ellipsis">{p.members.length} notes: {p.members.slice(0, 4).join(', ')}{p.members.length > 4 ? '…' : ''}</span>
      </span>
    );
  }
  if (p.kind === 'accord') return <span>{cap(p.label)} <span className="muted">accord</span></span>;
  return <span>{p.label} <span className="muted">note · {fmt.format(p.count)}</span></span>;
}

/** "Oud family" with its members one tap away, or a note's original name. */
function RefLabel({ t, refName }: { t: ProfileTable; refName: string }) {
  const r = resolveRef(t, refName);
  if (!r) return <span>{refName} <span className="muted small">(not in the data)</span></span>;
  if (r.kind === 'note') return <span>{r.name} <span className="muted small">note</span></span>;
  const members = familiesForTable(t).byId.get(r.id)!.members;
  return (
    <details className="search-family">
      <summary>{r.label} <span className="muted small">family · {members.length} notes</span></summary>
      <p className="small muted">{members.join(', ')}</p>
    </details>
  );
}

function CondRow({ label, include, onInclude, onRemove, children }: { label: ReactNode; include: boolean; onInclude: (inc: boolean) => void; onRemove: () => void; children?: ReactNode }) {
  return (
    <li className={`search-cond ${include ? '' : 'is-excluded'}`}>
      <div className="seg search-seg" role="group" aria-label="With or without">
        <button type="button" aria-pressed={include} onClick={() => onInclude(true)}>With</button>
        <button type="button" aria-pressed={!include} onClick={() => onInclude(false)}>Without</button>
      </div>
      <div className="search-cond-label">{label}</div>
      {children && <div className="search-cond-controls">{children}</div>}
      <button type="button" className="btn-icon search-cond-remove" aria-label="Remove" onClick={onRemove}>×</button>
    </li>
  );
}

function MinSelect({ id, value, what, onChange }: { id: string; value: number; what: string; onChange: (v: number) => void }) {
  const opts = MIN_OPTIONS.some(([v]) => v === value) ? MIN_OPTIONS : [...MIN_OPTIONS, [value, `≥ ${value}`] as [number, string]].sort((a, b) => a[0] - b[0]);
  return (
    <>
      <label className="sr-only" htmlFor={id}>Minimum {what}</label>
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {opts.map(([v, l]) => <option key={v} value={v}>{v === 1 ? l : `${what} ${l}`}</option>)}
      </select>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------------------------

function activeFilters(s: SearchState): number {
  return [s.gender, s.lean, s.yearFrom ?? s.yearTo, s.minRating, s.minVotes, s.minLongevity, s.minSillage, s.minValue, s.season, s.time, s.room]
    .filter((v) => v !== null).length + s.brands.length + s.perfumers.length;
}

function Select<T extends string | number>({ id, label, value, options, onChange }: { id: string; label: string; value: T | null; options: Array<[T, string]>; onChange: (v: T | null) => void }) {
  return (
    <div className="field">
      <label className="label" htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value === null ? '' : String(value)}
        onChange={(e) => {
          const raw = e.target.value;
          const hit = options.find(([v]) => String(v) === raw);
          onChange(hit ? hit[0] : null);
        }}
      >
        <option value="">Any</option>
        {options.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}
      </select>
    </div>
  );
}

function YearInput({ id, label, value, onChange }: { id: string; label: string; value: number | null; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => setText(value === null ? '' : String(value)), [value]);
  const commit = () => {
    const n = Number(text);
    if (text.trim() === '') onChange(null);
    else if (/^\d{4}$/.test(text.trim()) && n >= 1700 && n <= 2100) onChange(n);
    else setText(value === null ? '' : String(value));
  };
  return (
    <div className="field">
      <label className="label" htmlFor={id}>{label}</label>
      <input id={id} inputMode="numeric" maxLength={4} placeholder="Any" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
    </div>
  );
}

function NamePicker({ t, kind, label, values, onChange }: { t: ProfileTable; kind: 'brand' | 'perfumer'; label: string; values: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState('');
  const options = useMemo(() => suggestNames(t, kind, q, values), [t, kind, q, values]);
  const id = `search-${kind}`;
  return (
    <div className="field search-names">
      <label className="label" htmlFor={id}>{label}</label>
      <Combobox
        id={id}
        value={q}
        onValueChange={setQ}
        options={options}
        optionKey={(o) => o}
        renderOption={(o) => o}
        onPick={(o) => {
          setQ('');
          onChange([...values, o]);
        }}
        onEnter={(e) => {
          e.preventDefault();
          if (options[0]) {
            setQ('');
            onChange([...values, options[0]]);
          }
        }}
        placeholder="Type to add"
        autoComplete="off"
        spellCheck={false}
      />
      {values.length > 0 && (
        <div className="tags">
          {values.map((v) => (
            <button key={v} type="button" className="tag tag-btn is-on" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}>
              {v} ×
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Filters({ t, state: s, update }: { t: ProfileTable; state: SearchState; update: (p: Partial<SearchState>) => void }) {
  const n = activeFilters(s);
  return (
    <details className="search-filters">
      <summary>
        Filters{n > 0 && <span className="pill pill-accent">{n} on</span>}
      </summary>
      <div className="search-filter-grid">
        <Select id="f-g" label="Gender (Fragrantica)" value={s.gender} options={[['f', 'Feminine'], ['m', 'Masculine'], ['u', 'Unisex']]} onChange={(gender) => update({ gender })} />
        <Select id="f-lean" label="Community says" value={s.lean} options={[['f', 'Leans feminine'], ['u', 'Unisex'], ['m', 'Leans masculine']]} onChange={(lean) => update({ lean })} />
        <YearInput id="f-y1" label="Year from" value={s.yearFrom} onChange={(yearFrom) => update({ yearFrom })} />
        <YearInput id="f-y2" label="Year to" value={s.yearTo} onChange={(yearTo) => update({ yearTo })} />
        <Select id="f-r" label="Rating at least" value={s.minRating} options={[[3.5, '3.5'], [3.8, '3.8'], [4, '4.0'], [4.2, '4.2'], [4.4, '4.4']]} onChange={(minRating) => update({ minRating })} />
        <Select id="f-v" label="Votes at least" value={s.minVotes} options={[[50, '50'], [100, '100'], [500, '500'], [1000, '1,000'], [5000, '5,000']]} onChange={(minVotes) => update({ minVotes })} />
        <Select id="f-lon" label="Longevity at least" value={s.minLongevity} options={[[3, '3 · moderate'], [3.5, '3.5'], [4, '4 · long lasting'], [4.5, '4.5 · eternal']]} onChange={(minLongevity) => update({ minLongevity })} />
        <Select id="f-sil" label="Sillage at least" value={s.minSillage} options={[[2, '2 · moderate'], [2.5, '2.5'], [3, '3 · strong']]} onChange={(minSillage) => update({ minSillage })} />
        <Select id="f-val" label="Value for money at least" value={s.minValue} options={[[3, '3 · ok'], [3.5, '3.5'], [4, '4 · good value']]} onChange={(minValue) => update({ minValue })} />
        <Select id="f-season" label="Season" value={s.season} options={SEASON_ORDER.map((x) => [x, cap(x)] as [typeof x, string])} onChange={(season) => update({ season })} />
        <Select id="f-time" label="Day or night" value={s.time} options={[['day', 'Mostly day'], ['night', 'Mostly night']]} onChange={(time) => update({ time })} />
        <Select id="f-room" label="This room" value={s.room} options={[['unranked', 'Nobody here has ranked'], ['ranked', 'Someone here has ranked']]} onChange={(room) => update({ room })} />
        <NamePicker t={t} kind="brand" label="Brand" values={s.brands} onChange={(brands) => update({ brands })} />
        <NamePicker t={t} kind="perfumer" label="Perfumer" values={s.perfumers} onChange={(perfumers) => update({ perfumers })} />
      </div>
      {n > 0 && (
        <button
          type="button"
          className="btn-link small"
          onClick={() => update({ ...EMPTY_STATE, q: s.q, notes: s.notes, xNotes: s.xNotes, accords: s.accords, xAccords: s.xAccords, like: s.like, sort: s.sort, dir: s.dir })}
        >
          Clear filters
        </button>
      )}
    </details>
  );
}

// ---------------------------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------------------------

const SCALAR_LABEL: Record<string, string> = {
  popularity: 'Popularity', votes: 'Rating votes', rating: 'Rating', year: 'Year', longevity: 'Longevity', sillage: 'Sillage',
  value: 'Value for money', name: 'Name', winter: 'Winter share', spring: 'Spring share', summer: 'Summer share', autumn: 'Autumn share', day: 'Day share',
};

function sortOptions(t: ProfileTable, s: SearchState): Array<[SortKey, string]> {
  const out: Array<[SortKey, string]> = [];
  if (s.like !== null) out.push(['match', 'Smells-like match']);
  if (s.q.trim()) out.push(['relevance', 'Best name match']);
  for (const c of s.notes) {
    const r = resolveRef(t, c.ref);
    if (r) out.push([`n:${c.ref}`, `${r.kind === 'family' ? `${r.label} family` : r.name} weight`]);
  }
  for (const c of s.accords) if (accordStrength(t, c.accord)) out.push([`a:${c.accord}`, `${cap(c.accord)} accord strength`]);
  for (const k of Object.keys(SCALAR_LABEL)) out.push([k as SortKey, SCALAR_LABEL[k]]);
  return out;
}

function dirLabel(sort: SortKey, dir: Dir): string {
  if (sort === 'name') return dir === 'asc' ? 'A → Z' : 'Z → A';
  if (sort === 'year') return dir === 'desc' ? 'Newest first' : 'Oldest first';
  if (sort === 'match' || sort === 'relevance') return dir === 'desc' ? 'Closest first' : 'Closest last';
  return dir === 'desc' ? 'High → low' : 'Low → high';
}

function SortBar({ t, state, result, update }: { t: ProfileTable; state: SearchState; result: SearchResult; update: (p: Partial<SearchState>) => void }) {
  const { sort, dir } = result;
  const options = sortOptions(t, state);
  const other: Dir = dir === 'desc' ? 'asc' : 'desc';
  return (
    <div className="search-sort">
      <label className="label" htmlFor="search-sort">Sort by</label>
      <select id="search-sort" value={sort} onChange={(e) => update({ sort: e.target.value as SortKey, dir: null })}>
        {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <button
        type="button"
        className="btn search-dir"
        aria-label={`Order: ${dirLabel(sort, dir)}. Switch to ${dirLabel(sort, other)}`}
        onClick={() => update({ sort, dir: other })}
      >
        <span aria-hidden>{dir === 'desc' ? '↓' : '↑'}</span> {dirLabel(sort, dir)}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------------------------

interface TailResults {
  lt: LongTail;
  rows: number[];
  inRoom?: Set<number>;
}

function Results({ t, state, result, code, marks, want, tail, onMore }: {
  t: ProfileTable; state: SearchState; result: SearchResult; code: string; marks: Map<number, RoomMark[]>; want?: (row: number) => ReactNode;
  tail: TailResults | null; onMore: () => void;
}) {
  const shown = result.rows.slice(0, state.show);
  const tailRows = tail?.rows ?? [];
  const shownTail = tailRows.slice(0, Math.max(0, state.show - shown.length));
  const total = result.rows.length + tailRows.length;
  const showing = shown.length + shownTail.length;
  const bars = useMemo(() => barSpecs(t, state, result.sort), [t, state, result.sort]);
  if (!total) {
    return (
      <Empty title="No perfumes match">
        {result.unknown.length > 0 ? <>Not in the data: {result.unknown.join(', ')}. </> : null}
        Loosen a filter or remove a note.
      </Empty>
    );
  }
  return (
    <div className="stack-sm">
      <p className="small muted" role="status">
        {fmt.format(total)} {total === 1 ? 'perfume' : 'perfumes'}
        {tailRows.length > 0 && <> ({fmt.format(tailRows.length)} with few votes)</>}
        {total > showing && <> · showing {fmt.format(showing)}</>}
        {result.unknown.length > 0 && <> · ignored (not in the data): {result.unknown.join(', ')}</>}
      </p>
      <ol className="search-list">
        {shown.map((row, i) => (
          <ResultRow key={row} t={t} row={row} rank={i + 1} code={code} bars={bars} marks={marks.get(row)} hit={result.similar?.get(row)} want={want} />
        ))}
        {tail && shownTail.map((row, i) => (
          <TailRow key={`lt${row}`} lt={tail.lt} row={row} rank={shown.length + i + 1} code={code} inRoom={!!tail.inRoom?.has(row)} />
        ))}
      </ol>
      {total > showing && (
        <button type="button" className="btn btn-block" onClick={onMore}>
          Show {fmt.format(Math.min(PAGE, total - showing))} more
        </button>
      )}
    </div>
  );
}

interface BarSpec {
  key: string;
  label: string;
  kind: 'note' | 'accord';
  values: Uint8Array;
  via: Uint16Array | null;
}

/** Bars for every note/accord condition, plus the sorted-by one if it isn't a condition. */
function barSpecs(t: ProfileTable, s: SearchState, sort: SortKey): BarSpec[] {
  const out: BarSpec[] = [];
  const notes = s.notes.map((c) => c.ref);
  if (sort.startsWith('n:') && !notes.includes(sort.slice(2))) notes.push(sort.slice(2));
  for (const ref of notes) {
    const cond = s.notes.find((c) => c.ref === ref);
    const w = weightsFor(t, ref, cond?.pos ?? null);
    const r = resolveRef(t, ref);
    if (!w || !r) continue;
    const where = cond?.pos ? ` (${POS_LABEL[cond.pos]})` : '';
    out.push({ key: `n:${ref}`, label: (r.kind === 'family' ? r.label : r.name) + where, kind: 'note', values: w.w, via: r.kind === 'family' ? w.via : null });
    const acc = accordForRef(t, ref);
    const st = acc ? accordStrength(t, acc) : null;
    if (acc && st && !s.accords.some((c) => c.accord === acc)) out.push({ key: `a:${acc}:${ref}`, label: `${acc} accord`, kind: 'accord', values: st, via: null });
  }
  const accords = s.accords.map((c) => c.accord);
  if (sort.startsWith('a:') && !accords.includes(sort.slice(2))) accords.push(sort.slice(2));
  for (const a of accords) {
    const st = accordStrength(t, a);
    if (st) out.push({ key: `a:${a}`, label: `${a} accord`, kind: 'accord', values: st, via: null });
  }
  return out;
}

const two = (v: number) => (v / 100).toFixed(1);

const ResultRow = memo(function ResultRow({ t, row, rank, code, bars, marks, hit, want }: { t: ProfileTable; row: number; rank: number; code: string; bars: BarSpec[]; marks?: RoomMark[]; hit?: SimilarHit; want?: (row: number) => ReactNode }) {
  const fid = t.id[row];
  const url = safeHttpsUrl(fragranticaUrl(t, row));
  const g = t.gender[row];
  const meta = [t.brands[t.brand[row]], t.year[row] ? String(t.year[row]) : null, g >= 0 ? GENDER_LABEL[(['m', 'f', 'u'] as const)[g]] : null].filter(Boolean).join(' · ');
  return (
    <li className="sr-row">
      <span className="sr-rank" aria-hidden>{rank}</span>
      <div className="sr-main">
        <div className="sr-title">
          <span className="frag-name">{t.name[row]}</span>
          <span className="muted small">{meta}</span>
        </div>
        <div className="sr-stats small">
          {t.rating[row] > 0 && <span title="Rating out of 5"><span aria-hidden>★</span> {(t.rating[row] / 100).toFixed(2)} <span className="muted">({fmt.format(t.votes[row])})</span></span>}
          {t.longevity[row] > 0 && <span><span className="muted">Longevity</span> {two(t.longevity[row])}/5</span>}
          {t.sillage[row] > 0 && <span><span className="muted">Sillage</span> {two(t.sillage[row])}/4</span>}
          {t.priceValue[row] > 0 && <span><span className="muted">Value</span> {two(t.priceValue[row])}/5</span>}
        </div>
        {hit && (
          <p className="sr-why small">
            {hit.source === 'community' ? (
              <>Community says it smells like it <span className="muted">· {fmt.format(hit.up)} votes</span></>
            ) : (
              <>Similar notes <span className="muted">· {Math.round(hit.score * 100)}% match</span></>
            )}
          </p>
        )}
        {bars.length > 0 && (
          <div className="notes-bars">
            {bars.map((b) => {
              const v = b.values[row];
              const via = b.via?.[row] ? t.notes[b.via[row] - 1] : null;
              return (
                <Bar key={b.key} accord={b.kind === 'accord'} value={v}>
                  {b.kind === 'accord' ? b.label : via ?? b.label} <span className="notes-digits">{v}</span>
                </Bar>
              );
            })}
          </div>
        )}
        {marks && marks.length > 0 && (
          <p className="sr-marks small" aria-label={`Ranked here: ${marks.map((m) => `${m.member} ${m.tier}`).join(', ')}`}>
            {marks.map((m) => (
              <span key={m.member} className="sr-mark"><span className="ellipsis">{m.member}</span> <TierLetter tier={m.tier} size="sm" /></span>
            ))}
          </p>
        )}
        <div className="sr-actions small">
          <Link to={`/r/${code}/search?like=${fid}`}>Smells like…</Link>
          <Link to={`/r/${code}/add?fid=${fid}`}>Add to room</Link>
          {want?.(row)}
          {url && <a href={url} target="_blank" rel="noopener noreferrer">Fragrantica <span aria-hidden>↗</span><span className="sr-only">(opens in a new tab)</span></a>}
        </div>
      </div>
    </li>
  );
});

/** A long-tail perfume: too few votes for the table, so no stats, notes bars or smells-like. */
const TailRow = memo(function TailRow({ lt, row, rank, code, inRoom }: { lt: LongTail; row: number; rank: number; code: string; inRoom: boolean }) {
  const fid = lt.id[row];
  const url = safeHttpsUrl(tailUrl(lt, row));
  const g = lt.gender[row];
  const meta = [
    lt.brands[lt.brand[row]], CONCENTRATION_CODES[lt.conc[row]] ?? null, lt.year[row] ? String(lt.year[row]) : null,
    g >= 0 ? GENDER_LABEL[(['m', 'f', 'u'] as const)[g]] : null,
  ].filter(Boolean).join(' · ');
  const votes = lt.votes[row];
  return (
    <li className="sr-row sr-row-tail">
      <span className="sr-rank" aria-hidden>{rank}</span>
      <div className="sr-main">
        <div className="sr-title">
          <span className="frag-name">{lt.name[row]}</span>
          <span className="muted small">{meta}</span>
        </div>
        <p className="sr-few small muted">
          Few votes, no details yet{votes > 0 && <> · {fmt.format(votes)} {votes === 1 ? 'vote' : 'votes'}</>}
          {inRoom && <> · <span className="sr-in-room">in this room</span></>}
        </p>
        <div className="sr-actions small">
          <Link to={`/r/${code}/add?fid=${fid}`}>Add to room</Link>
          {url && <a href={url} target="_blank" rel="noopener noreferrer">Fragrantica <span aria-hidden>↗</span><span className="sr-only">(opens in a new tab)</span></a>}
        </div>
      </div>
    </li>
  );
});

function Bar({ value, accord, children }: { value: number; accord: boolean; children: ReactNode }) {
  return (
    <>
      <span className={`notes-bar ${accord ? 'notes-bar-accord' : ''}`} aria-hidden>
        <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </span>
      <span className={`small ${accord ? 'muted' : 'notes-matched'} notes-accord`}>{children}</span>
    </>
  );
}

function Credit({ t }: { t: ProfileTable }) {
  const source = t.source;
  const url = safeHttpsUrl(source?.url);
  return (
    <footer className="notes-credit fine muted">
      Perfume data from the{' '}
      {url ? <a href={url} target="_blank" rel="noopener noreferrer">“{source.name}” dataset</a> : <>“{source?.name}” dataset</>} on Kaggle by Le Decanteur,
      from Fragrantica community votes, licensed{' '}
      <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer">{source?.license || 'CC BY-NC-SA 4.0'}</a>. Snapshot {t.generated}. Perfumes with
      at least {t.minVotes} votes.
    </footer>
  );
}

