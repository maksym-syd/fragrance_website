import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useCatalog } from '../hooks/useCatalog';
import { useProfiles } from '../hooks/useProfiles';
import type { RoomApi } from '../hooks/useRoom';
import { entryForBottle } from '../lib/profiles';
import { groupWants, joinNames, myWants, targetOf, type WantGroup } from '../lib/wants-view';
import { Empty, SectionHead, TierLetter } from './ui';
import { useWantTools, type WantTools } from './WantToggle';

/**
 * "Want to smell": my list, newest first, and everyone's, most wanted first. The point is
 * matchmaking: who here already has (and ranked) what you want to try, and whom to bring a
 * sample for.
 */
export default function WantToSmell({ api, onOpen }: { api: RoomApi; onOpen: (id: string) => void }) {
  const { catalog, status: catalogStatus } = useCatalog();
  const { wants, removeWant } = api;
  // The catalog relates most catalog wants to room bottles. Bottles added from a Search hit only
  // match through the Fragrantica table, so fetch it when a catalog want and a bottle are both
  // left unmatched.
  const needsTable = useMemo(() => {
    if (catalogStatus === 'loading') return false;
    const viaCatalog = new Set<number>();
    let unmatchedBottle = false;
    for (const f of api.fragrances) {
      const fid = catalog ? entryForBottle(catalog, f)?.fid : undefined;
      if (fid) viaCatalog.add(fid);
      else unmatchedBottle = true;
    }
    return unmatchedBottle && wants.some((w) => w.fid !== null && !w.fragrance_id && !viaCatalog.has(w.fid));
  }, [api.fragrances, catalog, catalogStatus, wants]);
  const { profiles } = useProfiles(needsTable);
  const tools = useWantTools(api, catalog, profiles);

  const me = api.me!;
  const groups = useMemo(() => groupWants(tools.wants, tools.idx, api.rankings, api.members), [tools.wants, tools.idx, api.rankings, api.members]);
  const mine = useMemo(() => myWants(groups, me.id), [groups, me.id]);
  const code = api.room!.code;
  const alone = api.members.length < 2;

  return (
    <div className="wants stack-lg">
      <section className="stack-sm">
        <SectionHead title="Your list" hint={mine.length ? `${mine.length} to smell` : undefined} />
        {mine.length === 0 ? (
          <Empty title="Nothing on your list yet">
            <p>
              Tap <strong>Want to smell</strong> on a perfume in Search or For you, or on a bottle here you haven’t tried. Your
              friends see the list, so whoever owns it can bring a sample.
            </p>
            <div className="row-wrap want-empty-links">
              <Link className="btn btn-sm" to={`/r/${code}/search`}>Search perfumes</Link>
              <Link className="btn btn-ghost btn-sm" to={`/r/${code}/overlap?view=foryou`}>See picks for you</Link>
            </div>
          </Empty>
        ) : (
          <ul className="want-list">
            {mine.map(({ group, mine: w, others }) => (
              <li key={group.key} className="want">
                <WantHead group={group} onOpen={onOpen} />
                <RankedLine group={group} meId={me.id} />
                {others.length > 0 && (
                  <p className="small want-also">Also wanted by {joinNames(others.map((o) => o.name))}</p>
                )}
                <div className="want-actions">
                  <PerfumeLinks group={group} code={code} onOpen={onOpen} />
                  {/* Ranking clears the want, except a catalog want for a bottle added by hand (never
                      linked to it): then you've smelled it, so offer the one-click clean-up. */}
                  {group.rankedBy.some((r) => r.memberId === me.id) ? (
                    <button type="button" className="btn btn-sm want-remove want-done" onClick={() => removeWant(w.id)}>
                      Ranked · remove<span className="sr-only"> {group.name}</span> from list
                    </button>
                  ) : (
                    <button type="button" className="btn btn-ghost btn-sm want-remove" onClick={() => removeWant(w.id)}>
                      Remove<span className="sr-only"> {group.name} from your list</span>
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="stack-sm">
        <SectionHead title="Everyone’s list" hint={groups.length ? 'Most wanted first' : undefined} />
        {groups.length === 0 ? (
          <p className="muted">
            {alone
              ? 'Once friends join, their lists show up here too, so you can see whom to bring a sample for.'
              : 'Nobody here has added anything yet. When they do, you’ll see whom to bring a sample for.'}
          </p>
        ) : (
          <>
            <ul className="want-list">
              {groups.map((g) => (
                <EveryoneRow key={g.key} group={g} meId={me.id} code={code} onOpen={onOpen} tools={tools} />
              ))}
            </ul>
            {alone && <p className="muted small">Only your list so far. Invite friends from Members to see theirs.</p>}
          </>
        )}
      </section>
    </div>
  );
}

function WantHead({ group, onOpen, count = 0 }: { group: WantGroup; onOpen: (id: string) => void; count?: number }) {
  const bottleId = group.bottleId;
  return (
    <div className="want-head">
      {bottleId ? (
        <button type="button" className="want-name want-open" onClick={() => onOpen(bottleId)}>
          {group.name}
        </button>
      ) : (
        <span className="want-name">{group.name}</span>
      )}
      <span className="muted small">{group.house}</span>
      {count > 1 && <span className="pill pill-accent want-count num">{count} want it</span>}
    </div>
  );
}

/** "Dana ranked it A, Sam C", with tier tiles, or where the perfume stands in the room. */
function RankedLine({ group, meId }: { group: WantGroup; meId: string }) {
  const { rankedBy } = group;
  if (rankedBy.length === 0) {
    const where = group.bottleId ? 'In the room. Nobody has ranked it yet.' : group.removed ? 'Removed from the room.' : 'Not in the room yet.';
    return <p className="small muted">{where}</p>;
  }
  return (
    <p className="small want-ranked">
      {rankedBy.map((r, i) => (
        <span key={r.memberId} className="want-rank">
          {i > 0 && ', '}
          <span>{r.memberId === meId ? 'You' : r.name}{i === 0 && ' ranked it'}</span>{' '}
          <TierLetter tier={r.tier} size="sm" title={`Tier ${r.tier}`} />
        </span>
      ))}
    </p>
  );
}

function PerfumeLinks({ group, code, onOpen }: { group: WantGroup; code: string; onOpen: (id: string) => void }) {
  const bottleId = group.bottleId;
  return (
    <>
      {bottleId ? (
        <button type="button" className="btn btn-sm" onClick={() => onOpen(bottleId)}>
          Open<span className="sr-only"> {group.name}</span>
        </button>
      ) : (
        group.fid !== null && (
          <Link className="btn btn-sm" to={`/r/${code}/add?fid=${group.fid}`}>
            Add to room<span className="sr-only">: {group.name}</span>
          </Link>
        )
      )}
      {group.fid !== null && (
        <Link className="btn btn-ghost btn-sm" to={`/r/${code}/search?like=${group.fid}`}>
          Smells like…<span className="sr-only"> {group.name}</span>
        </Link>
      )}
    </>
  );
}

function EveryoneRow({ group, meId, code, onOpen, tools }: { group: WantGroup; meId: string; code: string; onOpen: (id: string) => void; tools: WantTools }) {
  // "Dana, Sam and you": you read better last.
  const others = group.wanters.filter((w) => w.memberId !== meId).map((w) => w.name);
  const names = group.wanters.length > others.length ? [...others, 'you'] : others;
  const target = targetOf(group);
  return (
    <li className="want">
      <WantHead group={group} onOpen={onOpen} count={group.wanters.length} />
      <p className="small want-who">Wanted by {joinNames(names)}</p>
      <RankedLine group={group} meId={meId} />
      <div className="want-actions">
        {target && tools.toggle(target, 'btn-sm')}
        <PerfumeLinks group={group} code={code} onOpen={onOpen} />
      </div>
    </li>
  );
}
