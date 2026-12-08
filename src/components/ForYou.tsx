import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { RoomApi } from '../hooks/useRoom';
import { loadCatalog, type Catalog } from '../lib/catalog';
import type { Profiles } from '../lib/fragrantica-format';
import type { FamilyRef } from '../lib/notes-format';
import { loadNotesIndex, peekNotesIndex } from '../lib/notes';
import { formatScore, indexRankings, SCALE_LEGEND, type RankIndex } from '../lib/overlap';
import { loadProfiles, peekProfiles, rowForBottle } from '../lib/profiles';
import { PROFILE_FILES } from '../lib/profiles-manifest';
import { allTastes, blindSpots, rankedRoomRows, recommend, whyText, type Audience, type Recommendation } from '../lib/recommend';
import {
  coverage, familyVariants, MIN_PERSON, MIN_RESOLVED, tagVectors, tendencies, tendencyText, tierSignature,
  type PersonTaste, type TagVectors, type WeightedTag,
} from '../lib/taste-weighted';
import type { Member } from '../lib/types';
import { SectionHead } from './ui';

type Load =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; profiles: Profiles; catalog: Catalog | null; families: FamilyRef[] };

/**
 * "For you": taste and picks from the Fragrantica table's exact note weights. Loads the table
 * (and, best effort, the catalog and the note families) when the view opens.
 */
export default function ForYou({ api }: { api: RoomApi }) {
  const [load, setLoad] = useState<Load>(() => {
    const p = peekProfiles();
    return p ? { status: 'ready', profiles: p, catalog: null, families: peekNotesIndex()?.index.families ?? [] } : { status: 'loading' };
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    // The catalog and families only improve matching and grouping; the table is the one we need.
    const catalog = loadCatalog().catch(() => null);
    const families = loadNotesIndex().then((d) => d.index.families, () => [] as FamilyRef[]);
    loadProfiles().then(
      async (profiles) => {
        const [c, f] = await Promise.all([catalog, families]);
        if (live) setLoad({ status: 'ready', profiles, catalog: c, families: f });
      },
      () => live && setLoad({ status: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  if (load.status === 'loading') {
    return (
      <div className="foryou stack-lg" aria-busy="true">
        <p className="muted small">Loading the Fragrantica table…</p>
        <span className="skeleton skeleton-text" style={{ ['--w' as string]: '70%' }} />
        <span className="skeleton skeleton-text" style={{ ['--w' as string]: '50%' }} />
      </div>
    );
  }
  if (load.status === 'failed' && !PROFILE_FILES) {
    return (
      <div className="nose-card">
        <p className="muted">Weighted taste and picks are coming: they need the Fragrantica table, which isn’t published yet.</p>
      </div>
    );
  }
  if (load.status === 'failed') {
    return (
      <div className="nose-card stack-sm">
        <p>Weighted taste and picks need the Fragrantica table, which couldn’t be loaded.</p>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setLoad({ status: 'loading' }); setAttempt((n) => n + 1); }}>
          Try again
        </button>
      </div>
    );
  }
  return <ForYouView api={api} profiles={load.profiles} catalog={load.catalog} families={load.families} />;
}

type ViewApi = Pick<RoomApi, 'me' | 'members' | 'fragrances' | 'rankings' | 'room'>;

export function ForYouView({ api, profiles, catalog, families }: { api: ViewApi; profiles: Profiles; catalog: Catalog | null; families: FamilyRef[] }) {
  const me = api.me!;
  const members = useMemo(() => [me, ...api.members.filter((m) => m.id !== me.id)], [api.members, me]);
  const nameOf = (id: string) => (id === me.id ? 'You' : api.members.find((m) => m.id === id)?.display_name ?? '—');

  const d = useMemo(() => {
    const v = tagVectors(profiles.table, families);
    const rows = new Map<string, number>();
    for (const f of api.fragrances) {
      const r = rowForBottle(catalog, profiles, f);
      if (r !== null) rows.set(f.id, r);
    }
    const idx = indexRankings(api.rankings);
    const tastes = allTastes(members.map((m) => m.id), idx, rows, v);
    const roomRows = rankedRoomRows(idx, rows);
    // Bottles in the room but unranked still shouldn't be recommended.
    const allRows = [...new Set([...roomRows, ...rows.values()])];
    return { v, rows, idx, tastes, roomRows, allRows, cov: coverage(api.fragrances.map((f) => f.id), rows, idx) };
  }, [profiles, families, catalog, api.fragrances, api.rankings, members]);

  const enoughRoom = d.cov.resolved >= MIN_RESOLVED;

  return (
    <div className="foryou stack-lg">
      <p className="foryou-coverage small">
        Based on <strong className="num">{d.cov.resolved}</strong> of <span className="num">{d.cov.ranked}</span> ranked
        bottles that matched a Fragrantica perfume.
        {d.cov.ranked > d.cov.resolved && (
          <span className="muted"> Bottles typed by hand or missing from Fragrantica’s well-voted list aren’t counted.</span>
        )}
      </p>

      {!enoughRoom ? (
        <div className="nose-card">
          <p className="muted">
            {d.cov.ranked === 0
              ? 'Nothing is ranked yet.'
              : `That’s too few to read anything from: this needs ${MIN_RESOLVED}+ matched bottles.`}{' '}
            Adding bottles from the catalog suggestions makes them match. <Link to=".." className="btn-link">Rank fragrances</Link>
          </p>
        </div>
      ) : (
        <>
          <WeightedNose meId={me.id} members={members} tastes={d.tastes} idx={d.idx} rows={d.rows} v={d.v} />
          <Picks api={api} members={members} tastes={d.tastes} v={d.v} exclude={d.allRows} nameOf={nameOf} />
          <BlindSpots api={api} v={d.v} roomRows={d.roomRows} exclude={d.allRows} />
        </>
      )}

      <p className="fine muted">
        Weights, ratings and votes: {profiles.table.source.name}, {profiles.table.source.license} ({profiles.table.generated}).
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------

function WeightedNose({ meId, members, tastes, idx, rows, v }: {
  meId: string; members: Member[]; tastes: PersonTaste[]; idx: RankIndex; rows: Map<string, number>; v: TagVectors;
}) {
  const [who, setWho] = useState(meId);
  const person = members.find((m) => m.id === who) ?? members[0];
  const isMe = person.id === meId;
  const taste = tastes.find((x) => x.memberId === person.id)!;
  const subject = isMe ? 'You' : person.display_name;
  const extra = useMemo(() => ({
    s: tierSignature(person.id, 2, idx, rows, v),
    d: tierSignature(person.id, -2, idx, rows, v),
    trends: tendencies(person.id, idx, rows, v.table),
  }), [person.id, idx, rows, v]);

  return (
    <section className="stack-sm">
      <SectionHead title="Your nose, weighted" hint={taste.bottles ? `${taste.bottles} matched` : undefined} />
      {members.length > 1 && (
        <div className="seg seg-scroll" role="group" aria-label="Whose nose">
          {members.map((m) => (
            <button key={m.id} type="button" aria-pressed={m.id === person.id} onClick={() => setWho(m.id)}>
              {m.id === meId ? 'You' : m.display_name}
            </button>
          ))}
        </div>
      )}
      <div className="nose-card stack-sm">
        {taste.bottles < MIN_PERSON ? (
          <p className="muted">
            {taste.bottles === 0
              ? `None of ${isMe ? 'your' : `${person.display_name}’s`} ranked bottles matched a Fragrantica perfume yet.`
              : `${MIN_PERSON - taste.bottles} more matched ${MIN_PERSON - taste.bottles === 1 ? 'bottle' : 'bottles'} needed (${taste.bottles} so far).`}
          </p>
        ) : (
          <>
            {taste.loves.length === 0 && taste.avoids.length === 0 && (
              <p className="muted">Nothing stands out yet: no note or accord on 3+ bottles pulls {isMe ? 'your' : 'their'} tiers up or down.</p>
            )}
            <div className="nose-grid">
              {taste.loves.length > 0 && <TagList title={`${subject} love`} items={taste.loves} memberId={person.id} idx={idx} rows={rows} v={v} />}
              {taste.avoids.length > 0 && <TagList title={`${subject} avoid`} items={taste.avoids} memberId={person.id} idx={idx} rows={rows} v={v} />}
            </div>
            {(extra.s || extra.d) && (
              <ul className="foryou-lines">
                {extra.s && extra.s.tags.length > 0 && (
                  <li>
                    {isMe ? 'Your' : `${person.display_name}’s`} <strong>S</strong> tier averages{' '}
                    {extra.s.tags.map((x, i) => (
                      <span key={x.tag}>{i > 0 && ', '}{x.label.toLowerCase()} <span className="num">{x.avg}</span></span>
                    ))}{' '}
                    <span className="muted">({extra.s.bottles} bottles)</span>
                  </li>
                )}
                {extra.d && extra.d.tags.length > 0 && (
                  <li>
                    {isMe ? 'Your' : 'Their'} <strong>D</strong> tier averages{' '}
                    {extra.d.tags.map((x, i) => (
                      <span key={x.tag}>{i > 0 && ', '}{x.label.toLowerCase()} <span className="num">{x.avg}</span></span>
                    ))}{' '}
                    <span className="muted">({extra.d.bottles} bottles)</span>
                  </li>
                )}
              </ul>
            )}
            {extra.trends.length > 0 && (
              <ul className="foryou-lines">
                {extra.trends.map((x) => <li key={x.key}>{tendencyText(x, subject)}.</li>)}
              </ul>
            )}
            <p className="scale-legend">
              Score: weighted average tier ({SCALE_LEGEND}); a bottle where the note is at 100 counts five times one where it’s
              at 20. Lists need 3+ bottles with the note. Tier averages: note weight 0–100.
            </p>
          </>
        )}
      </div>
    </section>
  );
}

function TagList({ title, items, memberId, idx, rows, v }: {
  title: string; items: WeightedTag[]; memberId: string; idx: RankIndex; rows: Map<string, number>; v: TagVectors;
}) {
  return (
    <div className="nose-col">
      <h3 className="label">{title}</h3>
      <ul className="weighted-list">
        {items.map((x) => (
          <li key={x.tag}>
            {x.kind === 'family' ? (
              <details>
                <summary><TagLine x={x} /></summary>
                <ul className="variant-list">
                  {familyVariants(memberId, x.tag, idx, rows, v).map((n) => (
                    <li key={n.name}>
                      <span className="variant-name">{n.name}</span>
                      <span className="num muted small">
                        {n.count} {n.count === 1 ? 'bottle' : 'bottles'} · avg {formatScore(n.avg)} · weight {n.weight}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : (
              <div className="weighted-row"><TagLine x={x} /></div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function TagLine({ x }: { x: WeightedTag }) {
  return (
    <>
      <span className="nose-tag">{x.kind === 'family' ? x.label.toLowerCase() : x.label}</span>
      <span className="nose-kind">{x.kind === 'accord' ? 'accord' : x.kind === 'family' ? 'notes' : 'note'}</span>
      <span className="nose-lift num">{formatScore(x.avg)}</span>
      <span className="nose-count num muted">
        {x.count}<span className="sr-only"> bottles</span>
      </span>
    </>
  );
}

// ---------------------------------------------------------------------------

function Picks({ api, members, tastes, v, exclude, nameOf }: {
  api: ViewApi; members: Member[]; tastes: PersonTaste[]; v: TagVectors; exclude: number[]; nameOf: (id: string) => string;
}) {
  const me = api.me!;
  const counted = tastes.filter((x) => x.bottles >= MIN_PERSON);
  const groupOk = counted.length >= 2;
  const meOk = counted.some((x) => x.memberId === me.id);
  const [mode, setMode] = useState<'group' | 'me'>(groupOk ? 'group' : 'me');
  const audience: Audience = mode === 'group' && groupOk ? { kind: 'group' } : { kind: 'member', memberId: me.id };
  const [more, setMore] = useState(false);
  const recs = useMemo(() => recommend(v, tastes, audience, exclude, 16), [v, tastes, audience.kind, exclude]);
  const shown = more ? recs : recs.slice(0, 6);

  return (
    <section className="stack-sm">
      <SectionHead title="Picks" hint="Nobody here has ranked these" />
      {groupOk && meOk && (
        <div className="seg" role="group" aria-label="Pick for">
          <button type="button" aria-pressed={audience.kind === 'group'} onClick={() => setMode('group')}>For all of us</button>
          <button type="button" aria-pressed={audience.kind === 'member'} onClick={() => setMode('me')}>For me</button>
        </div>
      )}
      {!meOk && !groupOk ? (
        <p className="muted">Picks need {MIN_PERSON}+ matched bottles from at least one person.</p>
      ) : recs.length === 0 ? (
        <p className="muted">No well-rated perfume fits yet. Rank a few more bottles.</p>
      ) : (
        <>
          <ul className="pick-list">
            {shown.map((r) => <PickCard key={r.row} rec={r} api={api} v={v} audience={audience} nameOf={nameOf} />)}
          </ul>
          {recs.length > 6 && (
            <button className="btn btn-ghost btn-sm" onClick={() => setMore(!more)} aria-expanded={more}>
              {more ? 'Show fewer' : `Show ${recs.length - 6} more`}
            </button>
          )}
          <p className="scale-legend">
            {audience.kind === 'group'
              ? `Scored on what ${members.length > 2 ? 'everyone here ranks' : 'both of you rank'} high, weighted by how strong each note is. Notes someone strongly dislikes count against a pick.`
              : 'Scored on what you rank high, weighted by how strong each note is. Notes you strongly dislike count against a pick.'}{' '}
            Only perfumes rated 3.5+ by 100+ people on Fragrantica.
          </p>
        </>
      )}
    </section>
  );
}

function PickCard({ rec, api, v, audience, nameOf }: { rec: Recommendation; api: ViewApi; v: TagVectors; audience: Audience; nameOf: (id: string) => string }) {
  const t = v.table;
  const r = rec.row;
  const fid = t.id[r];
  const code = api.room!.code;
  const meId = api.me!.id;
  const notes: string[] = [];
  for (let i = t.noteStart[r]; i < t.noteStart[r + 1] && notes.length < 4; i++) notes.push(t.notes[t.noteId[i]]);
  return (
    <li className="pick">
      <div className="pick-head">
        <span className="pick-name">{t.name[r]}</span>
        <span className="pick-rating num" title={`${t.votes[r].toLocaleString()} ratings on Fragrantica`}>
          ★ {(t.rating[r] / 100).toFixed(2)} <span className="muted">· {compact(t.votes[r])}</span>
        </span>
      </div>
      <p className="small muted">
        {t.brands[t.brand[r]]}{t.year[r] ? ` · ${t.year[r]}` : ''}
      </p>
      <p className="pick-why">{whyText(rec, audience, (id) => nameOf(id), meId)}.</p>
      {rec.caution.length > 0 && (
        <p className="small pick-caution">
          Has some {rec.caution.map((c) => c.label.toLowerCase()).join(', ')}, which someone here avoids.
        </p>
      )}
      <p className="small muted pick-notes">{notes.join(' · ')}</p>
      <div className="pick-actions">
        <Link className="btn btn-sm" to={`/r/${code}/add?fid=${fid}`}>Add to room</Link>
        <Link className="btn btn-ghost btn-sm" to={`/r/${code}/search?like=${fid}`}>Smells like…</Link>
      </div>
    </li>
  );
}

const compact = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

// ---------------------------------------------------------------------------

function BlindSpots({ api, v, roomRows, exclude }: { api: ViewApi; v: TagVectors; roomRows: number[]; exclude: number[] }) {
  const spots = useMemo(() => {
    const s = blindSpots(v, roomRows);
    // A pick shouldn't be a bottle the room has but hasn't ranked.
    const has = new Set(exclude);
    return s.map((x) => (x.pick !== null && has.has(x.pick) ? { ...x, pick: null } : x));
  }, [v, roomRows, exclude]);
  if (spots.length === 0) return null;
  const t = v.table;
  const code = api.room!.code;
  return (
    <section className="stack-sm">
      <SectionHead title="Blind spots" hint="Common on Fragrantica, rare here" />
      <ul className="blind-list">
        {spots.map((s) => (
          <li key={s.tag}>
            <div className="blind-head">
              <span className="blind-tag">{s.kind === 'family' ? s.label.toLowerCase() : s.label}{s.kind === 'accord' && <span className="nose-kind"> accord</span>}</span>
              <span className="small muted num">
                in {Math.round(s.prevalence * 100)}% of perfumes · {s.tried === 0 ? 'none' : s.tried} of {roomRows.length} here
              </span>
            </div>
            {s.pick !== null && (
              <p className="small">
                Try <strong>{t.name[s.pick]}</strong> by {t.brands[t.brand[s.pick]]}{' '}
                <span className="muted num">(★ {(t.rating[s.pick] / 100).toFixed(2)})</span>{' '}
                <Link className="btn-link" to={`/r/${code}/add?fid=${t.id[s.pick]}`}>Add to room</Link>
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
