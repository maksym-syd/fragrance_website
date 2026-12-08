import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useCatalog } from '../hooks/useCatalog';
import { useProfiles } from '../hooks/useProfiles';
import type { RoomApi } from '../hooks/useRoom';
import { entryForBottle } from '../lib/profiles';
import { matchmaking, OWNS_TEXT, ownersByKey, type Owner } from '../lib/shelf';
import { groupWants, myWants, targetOf, type WantGroup } from '../lib/wants-view';
import MemberLink from './MemberLink';
import { Empty, SectionHead, TierLetter } from './ui';
import { useShelfTools, type ShelfTools } from './Shelf';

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
  const tools = useShelfTools(api, catalog, profiles);

  const me = api.me!;
  const groups = useMemo(() => groupWants(tools.wants, tools.idx, api.rankings, api.members), [tools.wants, tools.idx, api.rankings, api.members]);
  const mine = useMemo(() => myWants(groups, me.id), [groups, me.id]);
  const owners = useMemo(() => ownersByKey(tools.owned, tools.idx, api.members), [tools.owned, tools.idx, api.members]);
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
                <MatchLine group={group} owners={owners.get(group.key) ?? []} meId={me.id} />
                {others.length > 0 && (
                  <p className="small want-also">Also wanted by <Names people={others} meId={me.id} /></p>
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
                <EveryoneRow key={g.key} group={g} owners={owners.get(g.key) ?? []} meId={me.id} code={code} onOpen={onOpen} tools={tools} />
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

/**
 * Who can help: "Dana has a full bottle, Sam has a sample, Lee ranked it A" (owners first, since
 * they can bring it), or where the perfume stands in the room.
 */
function MatchLine({ group, owners, meId }: { group: WantGroup; owners: Owner[]; meId: string }) {
  const matches = matchmaking(owners, group.rankedBy);
  if (matches.length === 0) {
    const where = group.bottleId ? 'In the room. Nobody has ranked it yet.' : group.removed ? 'Removed from the room.' : 'Not in the room yet.';
    return <p className="small muted">{where}</p>;
  }
  const firstRanked = matches.findIndex((m) => m.type === 'ranked');
  return (
    <p className="small want-ranked">
      {matches.map((m, i) => {
        const me = m.memberId === meId;
        const who = me ? (i === 0 ? 'You' : 'you') : <MemberLink member={{ id: m.memberId, display_name: m.name }} />;
        return (
          <span key={m.memberId} className="want-rank">
            {i > 0 && ', '}
            {m.type === 'owns' ? (
              <span className={me ? '' : 'want-owner'}>
                {who} {me ? 'have' : 'has'} {OWNS_TEXT[m.kind]}
              </span>
            ) : (
              <>
                <span>{who}{i === firstRanked && ' ranked it'}</span>{' '}
                <TierLetter tier={m.tier} size="sm" title={`Tier ${m.tier}`} />
              </>
            )}
          </span>
        );
      })}
    </p>
  );
}

/** "Dana, Sam and you", with each friend linking to their profile. */
function Names({ people, meId }: { people: Array<{ memberId: string; name: string }>; meId: string }) {
  // You read better last.
  const ordered = [...people.filter((p) => p.memberId !== meId), ...people.filter((p) => p.memberId === meId)];
  return (
    <>
      {ordered.map((p, i) => (
        <span key={p.memberId}>
          {i > 0 && (i === ordered.length - 1 ? ' and ' : ', ')}
          {p.memberId === meId ? 'you' : <MemberLink member={{ id: p.memberId, display_name: p.name }} />}
        </span>
      ))}
    </>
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

function EveryoneRow({ group, owners, meId, code, onOpen, tools }: {
  group: WantGroup; owners: Owner[]; meId: string; code: string; onOpen: (id: string) => void; tools: ShelfTools;
}) {
  const target = targetOf(group);
  return (
    <li className="want">
      <WantHead group={group} onOpen={onOpen} count={group.wanters.length} />
      <p className="small want-who">Wanted by <Names people={group.wanters} meId={meId} /></p>
      <MatchLine group={group} owners={owners} meId={meId} />
      <div className="want-actions">
        {target && tools.control(target)}
        <PerfumeLinks group={group} code={code} onOpen={onOpen} />
      </div>
    </li>
  );
}
