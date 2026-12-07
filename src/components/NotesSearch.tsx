import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { FamilyRef, NoteRow } from '../lib/notes-format';
import {
  availableMembers,
  C,
  filesFor,
  filterRows,
  fragranticaUrl,
  GENDER_LABEL,
  loadNoteFile,
  loadNotesIndex,
  MIN_VOTE_OPTIONS,
  narrowToMembers,
  peekNoteFile,
  peekNotesIndex,
  POSITION_LABEL,
  readNotesParams,
  safeHttpsUrl,
  SEASONS,
  searchNotes,
  sortRows,
  suggestionKey,
  topSeasons,
  writeNotesParams,
  type NoteFilters,
  type NotesData,
  type NotesState,
  type Suggestion,
} from '../lib/notes';
import Combobox from './Combobox';
import { Empty } from './ui';

// Everything shown here comes from a scraped dataset: it is only ever rendered as React text.

const PAGE = 50;
/** Families with more variants than this start collapsed (Rose has 36), so phones see results. */
const CHIP_LIMIT = 12;
const LICENSE_URL = 'https://creativecommons.org/licenses/by-nc-sa/4.0/';
const pct = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Notes tab: rank perfumes by how prominent a note is. Needs no room data. */
export default function NotesSearch() {
  const [data, setData] = useState<NotesData | null>(peekNotesIndex);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (data) return;
    let live = true;
    setError('');
    loadNotesIndex().then(
      (d) => live && setData(d),
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [data, attempt]);

  if (error) return <LoadError message={error} onRetry={() => setAttempt((n) => n + 1)} />;
  if (!data) {
    return (
      <div className="notes" aria-busy="true">
        <p className="sr-only" role="status">Loading notes…</p>
        <span className="skeleton" style={{ height: 48 }} aria-hidden />
        <ResultsSkeleton />
      </div>
    );
  }
  return <NotesExplorer data={data} />;
}

export function NotesExplorer({ data }: { data: NotesData }) {
  const [params, setParams] = useSearchParams();
  const state = useMemo(() => readNotesParams(params, data), [params, data]);
  const { selection, members, filters } = state;
  const family = selection?.kind === 'family' ? data.familyById.get(selection.id) ?? null : null;
  const note = selection?.kind === 'note' ? data.noteByName.get(selection.name) ?? null : null;
  const selectedLabel = family?.label ?? note?.name ?? '';

  const [query, setQuery] = useState(selectedLabel);
  // Picking from history (back/forward) should show the picked name in the box.
  useEffect(() => setQuery(selectedLabel), [selectedLabel]);
  const suggestions = useMemo(() => searchNotes(data, query), [data, query]);

  const update = (next: Partial<NotesState>) => {
    setParams(writeNotesParams({ ...state, ...next }), { replace: !('selection' in next) });
  };
  const choose = (s: Suggestion) => {
    setQuery(s.kind === 'family' ? s.family.label : s.note.name);
    update({
      selection: s.kind === 'family' ? { kind: 'family', id: s.family.id } : { kind: 'note', name: s.note.name },
      members: null,
    });
  };
  const setFilter = <K extends keyof NoteFilters>(key: K, value: NoteFilters[K]) =>
    update({ filters: { ...filters, [key]: value } });

  const files = filesFor(data, selection, members);
  const loaded = useFiles(files);

  const { pool, rows } = useMemo(() => {
    if (loaded.status !== 'ready') return { pool: 0, rows: [] };
    const [first = [], ...rest] = loaded.rows;
    const base = family && members ? narrowToMembers(first, rest, members) : first;
    return { pool: base.length, rows: sortRows(filterRows(base, filters), filters.sort) };
  }, [loaded, family, members, filters]);

  // The accord the file's accord column measures; the index names it (null: no accord).
  const accord = family ? family.accord : note?.accord ?? null;

  return (
    <div className="notes stack">
      <div className="notes-search">
        <label className="label" htmlFor="note-search">Note</label>
        <Combobox<Suggestion>
          id="note-search"
          type="search"
          placeholder="Search a note, e.g. oud, rose, vanilla"
          value={query}
          onValueChange={setQuery}
          options={suggestions}
          optionKey={suggestionKey}
          renderOption={(s) => <SuggestionLabel s={s} />}
          onPick={choose}
          onEnter={(e) => {
            e.preventDefault();
            if (suggestions[0]) choose(suggestions[0]);
          }}
          openOnFocus
        />
        <p className="muted small">
          Weight = how strongly Fragrantica members vote this note in the perfume, relative to its strongest note
          (100). The thin bar is the matching accord, which splits the many perfumes tied at 100.
        </p>
      </div>

      {family && (
        <MemberChips
          family={family}
          available={availableMembers(data, family)}
          on={members}
          onChange={(next) => update({ members: next })}
        />
      )}
      {note && note.families.length > 0 && (
        <p className="small muted">
          One exact note.{' '}
          {note.families.map((id) => data.familyById.get(id)).filter((f): f is FamilyRef => !!f).map((f, i) => (
            <span key={f.id}>
              {i > 0 && ', '}
              <button
                type="button"
                className="btn-link"
                onClick={() => update({ selection: { kind: 'family', id: f.id }, members: null })}
              >
                See all of {f.label}
              </button>
            </span>
          ))}
        </p>
      )}

      {selection && <Filters filters={filters} setFilter={setFilter} minFloor={data.index.minVotes} />}

      {!selection ? (
        <Empty title="Find perfumes by a note">
          <p>
            Search a note family like Oud to see all its variants together, or pick one exact note like Cambodian Oud.
            Perfumes are ranked by how prominent the note is, not just whether it’s listed.
          </p>
        </Empty>
      ) : loaded.status === 'error' ? (
        <LoadError message={loaded.error} onRetry={loaded.retry} />
      ) : loaded.status === 'loading' ? (
        <ResultsSkeleton />
      ) : (
        <Results key={`${files.join('|')}|${JSON.stringify(filters)}`} rows={rows} pool={pool} accord={accord} showMatched={!!family} />
      )}

      <Attribution data={data} />
    </div>
  );
}

type Loaded = { status: 'loading' } | { status: 'error'; error: string; retry: () => void } | { status: 'ready'; rows: NoteRow[][] };

/** All of `files`, in order. Already-fetched files render straight away (no flash). */
function useFiles(files: string[]): Loaded {
  const key = files.join('|');
  const cached = () => {
    const got = files.map(peekNoteFile);
    return got.every(Boolean) ? (got as NoteRow[][]) : null;
  };
  const [state, setState] = useState<{ key: string; rows: NoteRow[][] | null; error: string }>(() => ({ key, rows: cached(), error: '' }));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!files.length) return;
    const hit = cached();
    if (hit) return setState({ key, rows: hit, error: '' });
    let live = true;
    setState({ key, rows: null, error: '' });
    Promise.all(files.map((f) => loadNoteFile(f))).then(
      (rows) => live && setState({ key, rows, error: '' }),
      (e: unknown) => live && setState({ key, rows: null, error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  // A stale state from the previous selection never shows: same key or nothing.
  const current = state.key === key ? state : { key, rows: cached(), error: '' };
  if (current.error) return { status: 'error', error: current.error, retry: () => setAttempt((n) => n + 1) };
  if (current.rows) return { status: 'ready', rows: current.rows };
  return { status: 'loading' };
}

export function SuggestionLabel({ s }: { s: Suggestion }) {
  if (s.kind === 'family') {
    const n = s.family.members.length;
    return (
      <>
        <span className="combo-main">
          {s.family.label} <span className="notes-kind">— family · {n} {n === 1 ? 'variant' : 'variants'}</span>
        </span>
        <span className="combo-sub">
          {s.via ? `includes ${s.via} · ` : ''}
          {s.family.count.toLocaleString()} perfumes
        </span>
      </>
    );
  }
  return (
    <>
      <span className="combo-main">
        {s.note.name}
        {s.families.length > 0 && <span className="notes-kind"> · in {s.families.map((f) => f.label).join(', ')}</span>}
      </span>
      <span className="combo-sub">{s.note.count.toLocaleString()} perfumes</span>
    </>
  );
}

function MemberChips({
  family, available, on, onChange,
}: { family: FamilyRef; available: string[]; on: string[] | null; onChange: (next: string[] | null) => void }) {
  const all = on === null;
  const active = new Set(on ?? family.members);
  const pickable = new Set(available);
  const missing = family.members.length - available.length;
  const [expanded, setExpanded] = useState(false);
  const collapsible = family.members.length > CHIP_LIMIT;
  // Collapsed: the most common variants, plus any switched-on one further down so it stays visible.
  const shown = !collapsible || expanded ? family.members : family.members.filter((m, i) => i < CHIP_LIMIT - 2 || (!all && active.has(m)));
  const hidden = family.members.length - shown.length;
  return (
    <fieldset className="notes-members">
      <legend className="label">
        Variants in {family.label} · {all ? `all ${family.members.length}` : `${active.size} of ${family.members.length}`}
      </legend>
      <div className="tags">
        {shown.map((m) => {
          if (!pickable.has(m)) {
            // No file of its own: its perfumes are in the whole family, but it can't be picked alone.
            return (
              <button
                key={m}
                type="button"
                className={`tag tag-btn is-unavailable ${all ? 'is-on' : ''}`}
                aria-disabled="true"
                aria-pressed={all}
                title="Too few rated perfumes to list on its own"
              >
                {m}
                <span className="sr-only"> (too few rated perfumes to list on its own)</span>
              </button>
            );
          }
          const isOn = active.has(m);
          return (
            <button
              key={m}
              type="button"
              className={`tag tag-btn ${isOn ? 'is-on' : ''}`}
              aria-pressed={isOn}
              onClick={() => {
                const next = available.filter((x) => (x === m ? !isOn : active.has(x)));
                // Switching the last one off would show nothing: show only that one instead.
                if (next.length === 0) onChange([m]);
                // Every pickable variant on again is the whole family.
                else onChange(next.length < available.length ? next : null);
              }}
            >
              {m}
            </button>
          );
        })}
        {collapsible && (
          <button type="button" className="btn-link small" aria-expanded={expanded} onClick={() => setExpanded((x) => !x)}>
            {expanded ? 'Fewer' : `+${hidden} more`}
          </button>
        )}
        {!all && (
          <button type="button" className="btn-link small" onClick={() => onChange(null)}>
            All variants
          </button>
        )}
      </div>
      {missing > 0 && (expanded || !collapsible || shown.some((m) => !pickable.has(m))) && (
        <p className="fine muted">
          Dimmed {missing === 1 ? 'variant has' : 'variants have'} too few rated perfumes to list on {missing === 1 ? 'its' : 'their'} own,
          but {missing === 1 ? 'it counts' : 'they count'} in the whole family.
        </p>
      )}
    </fieldset>
  );
}

function Filters({
  filters, setFilter, minFloor,
}: { filters: NoteFilters; setFilter: <K extends keyof NoteFilters>(k: K, v: NoteFilters[K]) => void; minFloor: number }) {
  const voteOptions = [...new Set([...MIN_VOTE_OPTIONS.filter((v) => v >= minFloor), filters.minVotes])].sort((a, b) => a - b);
  return (
    <div className="stack-sm">
      <div className="notes-filters">
        <label className="field">
          <span className="label">Min votes</span>
          <select value={filters.minVotes} onChange={(e) => setFilter('minVotes', Number(e.target.value))}>
            {voteOptions.map((v) => (
              <option key={v} value={v}>{v.toLocaleString()}+</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Gender</span>
          <select value={filters.gender} onChange={(e) => setFilter('gender', e.target.value as NoteFilters['gender'])}>
            <option value="any">Any</option>
            <option value="m">Masculine</option>
            <option value="f">Feminine</option>
            <option value="u">Unisex</option>
          </select>
        </label>
        <label className="field">
          <span className="label">Season</span>
          <select value={filters.season} onChange={(e) => setFilter('season', e.target.value as NoteFilters['season'])}>
            <option value="any">Any</option>
            {SEASONS.map((s) => (
              <option key={s} value={s}>{cap(s)}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="label">Position</span>
          <select value={filters.position} onChange={(e) => setFilter('position', e.target.value as NoteFilters['position'])}>
            <option value="any">Any</option>
            <option value="t">Top</option>
            <option value="m">Heart</option>
            <option value="b">Base</option>
          </select>
        </label>
        <label className="field">
          <span className="label">Sort</span>
          <select
            value={filters.sort}
            aria-describedby="notes-sort-hint"
            onChange={(e) => setFilter('sort', e.target.value as NoteFilters['sort'])}
          >
            <option value="weight">Prominence</option>
            <option value="votes">Votes</option>
            <option value="rating">Rating</option>
          </select>
        </label>
      </div>
      <p id="notes-sort-hint" className="fine muted">
        Many perfumes tie at weight 100. Prominence orders those by accord strength; sort by Votes to see the
        best-known ones first.
      </p>
    </div>
  );
}

function Results({ rows, pool, accord, showMatched }: { rows: NoteRow[]; pool: number; accord: string | null; showMatched: boolean }) {
  const [shown, setShown] = useState(PAGE);
  if (rows.length === 0) {
    return (
      <Empty title="No perfumes match">
        <p>None of the top {pool.toLocaleString()} by prominence pass these filters. Try fewer votes, another season or position, or switch more variants on.</p>
      </Empty>
    );
  }
  return (
    <div className="stack-sm">
      <p className="small muted" role="status">
        {rows.length === pool
          ? `Top ${pool.toLocaleString()} by prominence, most-voted first among ties`
          : `${rows.length.toLocaleString()} of the top ${pool.toLocaleString()} by prominence (most-voted first among ties) match your filters`}
        . Filters and sorting apply within these.
      </p>
      <ol className="notes-list">
        {rows.slice(0, shown).map((r, i) => (
          <ResultRow key={r[C.id]} rank={i + 1} row={r} accord={accord} showMatched={showMatched} />
        ))}
      </ol>
      {shown < rows.length && (
        <button type="button" className="btn btn-block" onClick={() => setShown((n) => n + PAGE)}>
          Show {Math.min(PAGE, rows.length - shown)} more
        </button>
      )}
    </div>
  );
}

export function ResultRow({ rank, row, accord, showMatched }: { rank: number; row: NoteRow; accord: string | null; showMatched: boolean }) {
  const url = fragranticaUrl(row[C.id], row[C.slug]);
  const weight = pct(row[C.weight]);
  const accordStrength = pct(row[C.accord]);
  const seasons = topSeasons(row);
  const year = row[C.year];
  return (
    <li className="notes-row">
      <span className="notes-rank num" aria-label={`Rank ${rank}`}>{rank}</span>
      <div className="notes-main">
        <div className="notes-title">
          <span className="frag-name">{row[C.name]}</span>
          <span className="muted small">
            {row[C.brand]}
            {year ? ` · ${year}` : ''}
          </span>
        </div>
        {/* Weight saturates at 100 for many perfumes; the thinner accord bar tells those apart. */}
        <div className="notes-bars">
          <span className="notes-bar" aria-hidden title={`Note weight ${weight} of 100`}>
            <span style={{ width: `${weight}%` }} />
          </span>
          <span className="num small"><strong className="notes-digits">{weight}</strong><span className="sr-only"> note weight out of 100</span></span>
          {accord && (
            <>
              <span className="notes-bar notes-bar-accord" aria-hidden title={`${accord} accord ${accordStrength} of 100`}>
                <span style={{ width: `${accordStrength}%` }} />
              </span>
              <span className="num fine muted notes-accord">
                {accord} accord <span className="notes-digits">{accordStrength}</span>
              </span>
            </>
          )}
        </div>
        <p className="notes-meta small">
          {showMatched && <span className="notes-matched">{row[C.matched]}</span>}
          <span>{POSITION_LABEL[row[C.position]] ?? ''}</span>
        </p>
        <p className="notes-meta small muted">
          <span className="num">★ {row[C.rating].toFixed(2)}</span>
          <span className="num">{row[C.votes].toLocaleString()} votes</span>
          <span>{GENDER_LABEL[row[C.gender]] ?? ''}</span>
          {seasons.length > 0 && <span title="Seasons with 25%+ of votes">{seasons.map(cap).join(' / ')}</span>}
          {url && (
            <a className="notes-link" href={url} target="_blank" rel="noopener noreferrer">
              Fragrantica<span aria-hidden> ↗</span><span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
        </p>
      </div>
    </li>
  );
}

function ResultsSkeleton() {
  return (
    <ol className="notes-list" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <li key={i} className="notes-row">
          <span className="skeleton" style={{ width: 20, height: 20 }} />
          <div className="notes-main">
            <span className="skeleton skeleton-text" style={{ '--w': '55%' } as React.CSSProperties} />
            <span className="skeleton skeleton-text" style={{ '--w': '80%' } as React.CSSProperties} />
          </div>
        </li>
      ))}
    </ol>
  );
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="alert" role="alert">
      <p>Couldn’t load note data. {message}</p>
      <button type="button" className="btn btn-sm" onClick={onRetry}>Try again</button>
    </div>
  );
}

function Attribution({ data }: { data: NotesData }) {
  const { source, generated } = data.index;
  const sourceUrl = safeHttpsUrl(source.url);
  return (
    <footer className="notes-credit fine muted">
      Note data from the{' '}
      {sourceUrl ? (
        <a href={sourceUrl} target="_blank" rel="noopener noreferrer">“{source.name}” dataset</a>
      ) : (
        <>“{source.name}” dataset</>
      )}{' '}
      on Kaggle by Le Decanteur, from Fragrantica community votes, licensed{' '}
      <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer">{source.license || 'CC BY-NC-SA 4.0'}</a>. Snapshot {generated}.
    </footer>
  );
}
