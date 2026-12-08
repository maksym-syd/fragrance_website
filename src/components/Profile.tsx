import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useCatalog } from '../hooks/useCatalog';
import type { RoomApi } from '../hooks/useRoom';
import type { Catalog } from '../lib/catalog';
import { indexRankings } from '../lib/overlap';
import { BIO_MAX, OWNED_LABEL, type OwnedKind, type ShelfTarget, type Wear } from '../lib/profile';
import {
  bottleOf,
  cleanBio,
  countsLine,
  initialOf,
  profileCounts,
  shelf,
  signatureOf,
  signatureOptions,
  topTiers,
  wearHistory,
  type ShelfItem,
  type SignatureOption,
} from '../lib/profile-view';
import { groupWants, myWants, wantsIndex, type WantsIndex } from '../lib/wants-view';
import Combobox from './Combobox';
import { profileApi, type ProfileApi, type ProfileMember } from './profile-api';
import { Empty, TierLetter } from './ui';
import { bottleFid } from './WantToggle';
import YourNose from './YourNose';

/** How many earlier wears show before "Show more", and how many each click adds. */
const HISTORY_STEP = 10;

/**
 * A member's profile: who they are, what they're wearing, what they own, what they love and what
 * they want to try. Your own profile can edit the bio and signature scent and remove your entries.
 */
export default function Profile({
  api: roomApi,
  memberId,
  onOpen,
  now,
}: {
  api: RoomApi;
  memberId: string;
  onOpen: (id: string) => void;
  /** For tests. Defaults to the time of each render. */
  now?: Date;
}) {
  const api = profileApi(roomApi);
  const { catalog } = useCatalog();
  const code = api.room!.code;
  const member = api.members.find((m) => m.id === memberId);
  const meId = api.me?.id ?? '';
  const isMe = member?.id === meId;

  const idx = useMemo(() => wantsIndex(api.fragrances, (f) => bottleFid(catalog, null, f)), [api.fragrances, catalog]);

  if (!member) {
    return (
      <div className="profile-missing">
        <Empty title="Not in this room">
          <p>This person isn’t a member of this room, or has left it.</p>
          <div className="row-wrap profile-empty-links">
            <Link className="btn btn-sm" to={`/r/${code}/members`}>See members</Link>
            <Link className="btn btn-ghost btn-sm" to={`/r/${code}`}>Back to the room</Link>
          </div>
        </Empty>
      </div>
    );
  }

  const name = member.display_name;
  const ctx: Ctx = { api, idx, member, isMe, name, code, onOpen };
  return (
    <div className="profile stack-lg">
      <ProfileHeader ctx={ctx} catalog={catalog} />
      <Wearing ctx={ctx} now={now ?? new Date()} />
      <Collection ctx={ctx} />
      <TopTiers ctx={ctx} />
      <TheirWants ctx={ctx} />
      <Nose ctx={ctx} />
    </div>
  );
}

interface Ctx {
  api: ProfileApi;
  idx: WantsIndex;
  member: ProfileMember;
  isMe: boolean;
  name: string;
  code: string;
  onOpen: (id: string) => void;
}

/** A perfume's name: a button that opens the tier sheet while the bottle is in the room. */
function PerfumeName({ name, bottleId, onOpen }: { name: string; bottleId: string | null; onOpen: (id: string) => void }) {
  return bottleId ? (
    <button type="button" className="want-name want-open" onClick={() => onOpen(bottleId)}>
      {name}
    </button>
  ) : (
    <span className="want-name">{name}</span>
  );
}

// ---------- header ----------

function ProfileHeader({ ctx, catalog }: { ctx: Ctx; catalog: Catalog | null }) {
  const { api, idx, member, isMe, name, onOpen } = ctx;
  const [editing, setEditing] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) editRef.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  const counts = useMemo(
    () =>
      profileCounts(member.id, {
        rankings: api.rankings,
        fragranceIds: new Set(api.fragrances.map((f) => f.id)),
        owned: api.owned,
        wants: api.wants,
        idx,
      }),
    [member.id, api.rankings, api.fragrances, api.owned, api.wants, idx],
  );
  const signature = signatureOf(member);
  const sigBottle = signature ? bottleOf(signature.kind === 'bottle' ? { fid: null, fragrance_id: signature.fragrance_id } : { fid: signature.fid, fragrance_id: null }, idx) : null;
  const sigShown = sigBottle ? idx.bottles.get(sigBottle) : null;

  return (
    <header className="profile-head">
      <span className="avatar profile-avatar" aria-hidden>{initialOf(name)}</span>
      <div className="profile-id">
        <p className="eyebrow">{isMe ? 'Your profile' : 'Member'}</p>
        <h2 className="display profile-name">{name}</h2>
        <p className="small muted num profile-counts">{countsLine(counts)}</p>
      </div>

      {editing ? (
        <ProfileEditor api={api} member={member} catalog={catalog} idx={idx} onDone={() => setEditing(false)} />
      ) : (
        <div className="profile-about">
          {member.bio ? (
            <p className="profile-bio">{member.bio}</p>
          ) : (
            isMe && <p className="muted small">No bio yet. Say what you like to wear, or what you’re hunting for.</p>
          )}
          {signature && (
            <p className="profile-signature">
              <span className="label">Signature scent</span>
              <span className="profile-sig-name">
                <PerfumeName name={sigShown?.name ?? signature.name} bottleId={sigBottle} onOpen={onOpen} />
                <span className="muted small">{sigShown?.house ?? signature.house}</span>
              </span>
            </p>
          )}
          {isMe && (
            <button ref={editRef} type="button" className="btn btn-sm profile-edit" onClick={() => setEditing(true)}>
              Edit profile
            </button>
          )}
        </div>
      )}
    </header>
  );
}

function ProfileEditor({
  api,
  member,
  catalog,
  idx,
  onDone,
}: {
  api: ProfileApi;
  member: ProfileMember;
  catalog: Catalog | null;
  idx: WantsIndex;
  onDone: () => void;
}) {
  const [bio, setBio] = useState(member.bio ?? '');
  const [signature, setSignature] = useState<ShelfTarget | null>(signatureOf(member));
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const options = useMemo(
    () => signatureOptions(query, api.fragrances, catalog, idx),
    [query, api.fragrances, catalog, idx],
  );

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await api.updateProfile({ bio: cleanBio(bio), signature });
    setBusy(false);
    if (res.ok) onDone();
    else setError(res.message ?? 'Couldn’t save your profile');
  }

  const left = BIO_MAX - bio.length;
  return (
    <form className="profile-editor card stack-sm" onSubmit={save} aria-label="Edit profile">
      <div className="field">
        <label className="label" htmlFor="profile-bio">Bio</label>
        <textarea
          id="profile-bio"
          rows={3}
          maxLength={BIO_MAX}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder="Woods and incense all winter. Still looking for the perfect fig."
          aria-describedby="profile-bio-count"
          autoFocus
        />
        <span id="profile-bio-count" className={`fine num profile-count ${left <= 20 ? 'is-low' : ''}`} aria-live="polite">
          {left} left
        </span>
      </div>

      <div className="field">
        <label className="label" htmlFor="profile-sig">Signature scent</label>
        {signature && (
          <div className="profile-sig-pick">
            <span className="profile-sig-name">
              <span className="want-name">{signature.name}</span>
              <span className="muted small">{signature.house}</span>
            </span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSignature(null)}>
              Clear<span className="sr-only"> signature scent</span>
            </button>
          </div>
        )}
        <Combobox<SignatureOption>
          id="profile-sig"
          value={query}
          onValueChange={setQuery}
          options={options}
          optionKey={(o) => o.key}
          renderOption={(o) => (
            <>
              <span className="combo-main">{o.target.name}</span>
              <span className="combo-sub">{o.sub}</span>
            </>
          )}
          onPick={(o) => {
            setSignature(o.target);
            setQuery('');
          }}
          onEnter={(e) => e.preventDefault()}
          placeholder={signature ? 'Pick another: search the room or Fragrantica' : 'Search the room or Fragrantica'}
          maxLength={80}
        />
      </div>

      {error && <p className="error" role="alert">{error}</p>}
      <div className="row-wrap">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDone} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// ---------- wearing ----------

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function Wearing({ ctx, now }: { ctx: Ctx; now: Date }) {
  const { api, member, isMe, name } = ctx;
  const [limit, setLimit] = useState(HISTORY_STEP);
  const h = wearHistory(api.wears, member.id, now, limit);
  const none = h.today.length === 0 && h.days.length === 0;

  return (
    <section className="stack-sm" aria-labelledby="profile-wearing">
      <header className="section-head" id="profile-wearing">
        <h2 className="h2">{isMe ? 'Wearing today' : `${name} today`}</h2>
      </header>
      {none ? (
        <Empty title={isMe ? 'Nothing logged yet' : 'No wears logged yet'}>
          <p>
            {isMe
              ? 'Tap Wearing on a bottle when you put a scent on. Your diary builds itself from there, and friends can see it.'
              : `When ${name} logs what they’re wearing, it shows up here.`}
          </p>
        </Empty>
      ) : (
        <>
          {h.today.length === 0 ? (
            <p className="muted">{isMe ? 'Nothing logged today yet.' : `${name} hasn’t logged a scent today.`}</p>
          ) : (
            <ul className="wear-list">
              {h.today.map((w) => <WearRow key={w.id} wear={w} ctx={ctx} today />)}
            </ul>
          )}
          {h.days.length > 0 && (
            <div className="wear-history stack-sm">
              <h3 className="label">Earlier</h3>
              {h.days.map((d) => (
                <div key={d.key} className="wear-day">
                  <h4 className="wear-day-label small">{d.label}</h4>
                  <ul className="wear-list">
                    {d.wears.map((w) => <WearRow key={w.id} wear={w} ctx={ctx} />)}
                  </ul>
                </div>
              ))}
              {h.hidden > 0 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLimit((l) => l + HISTORY_STEP)}>
                  Show more
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function WearRow({ wear, ctx, today = false }: { wear: Wear; ctx: Ctx; today?: boolean }) {
  const { api, idx, isMe, onOpen } = ctx;
  const bottleId = bottleOf(wear, idx);
  const bottle = bottleId ? idx.bottles.get(bottleId) : undefined;
  const name = bottle?.name ?? wear.name;
  return (
    <li className="wear">
      <div className="wear-main">
        <div className="want-head">
          <PerfumeName name={name} bottleId={bottleId} onOpen={onOpen} />
          <span className="muted small">{bottle?.house ?? wear.house}</span>
        </div>
        {wear.note && <p className="small wear-note">“{wear.note}”</p>}
      </div>
      {today && <time className="fine muted num wear-time" dateTime={wear.worn_at}>{timeOf(wear.worn_at)}</time>}
      {isMe && (
        <button type="button" className="btn btn-ghost btn-sm wear-remove" onClick={() => api.removeWear(wear.id)}>
          Delete<span className="sr-only"> {name} from your diary</span>
        </button>
      )}
    </li>
  );
}

// ---------- collection ----------

function Collection({ ctx }: { ctx: Ctx }) {
  const { api, idx, member, isMe, name, code } = ctx;
  const groups = useMemo(() => shelf(api.owned, member.id, idx), [api.owned, member.id, idx]);
  const [kind, setKind] = useState<OwnedKind | 'all'>('all');
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  // A filter for a kind that has since emptied falls back to everything.
  const current = kind !== 'all' && groups.some((g) => g.kind === kind) ? kind : 'all';
  const shown = current === 'all' ? groups : groups.filter((g) => g.kind === current);

  return (
    <section className="stack-sm" aria-labelledby="profile-collection">
      <header className="section-head" id="profile-collection">
        <h2 className="h2">Collection</h2>
        {total > 0 && <span className="label">{total} {total === 1 ? 'perfume' : 'perfumes'}</span>}
      </header>
      {total === 0 ? (
        <Empty title={isMe ? 'Your shelf is empty' : `${name}’s shelf is empty`}>
          <p>
            {isMe
              ? 'Mark what you own as a full bottle, decant or sample, and friends will know whom to ask for a spray.'
              : `Once ${name} adds what they own, you’ll know whom to ask for a sample.`}
          </p>
          {isMe && (
            <div className="row-wrap profile-empty-links">
              <Link className="btn btn-sm" to={`/r/${code}/search`}>Search perfumes</Link>
            </div>
          )}
        </Empty>
      ) : (
        <>
          {groups.length > 1 && (
            <div className="seg seg-scroll" role="group" aria-label="Show">
              <button type="button" aria-pressed={current === 'all'} onClick={() => setKind('all')}>
                All <span className="num muted">{total}</span>
              </button>
              {groups.map((g) => (
                <button key={g.kind} type="button" aria-pressed={current === g.kind} onClick={() => setKind(g.kind)}>
                  {OWNED_LABEL[g.kind]}s <span className="num muted">{g.items.length}</span>
                </button>
              ))}
            </div>
          )}
          {shown.map((g) => (
            <div key={g.kind} className="stack-sm">
              <h3 className="label">{OWNED_LABEL[g.kind]}s</h3>
              <ul className="want-list">
                {g.items.map((it) => <ShelfRow key={it.row.id} item={it} ctx={ctx} />)}
              </ul>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

function ShelfRow({ item, ctx }: { item: ShelfItem; ctx: Ctx }) {
  const { api, isMe, code, onOpen } = ctx;
  const { bottleId, fid, name } = item;
  return (
    <li className="want">
      <div className="want-head">
        <PerfumeName name={name} bottleId={bottleId} onOpen={onOpen} />
        <span className="muted small">{item.house}</span>
      </div>
      <div className="want-actions">
        {bottleId ? (
          <button type="button" className="btn btn-sm" onClick={() => onOpen(bottleId)}>
            Open<span className="sr-only"> {name}</span>
          </button>
        ) : (
          fid !== null && (
            <Link className="btn btn-sm" to={`/r/${code}/add?fid=${fid}`}>
              Add to room<span className="sr-only">: {name}</span>
            </Link>
          )
        )}
        {fid !== null && (
          <Link className="btn btn-ghost btn-sm" to={`/r/${code}/search?like=${fid}`}>
            Smells like…<span className="sr-only"> {name}</span>
          </Link>
        )}
        {isMe && (
          <button type="button" className="btn btn-ghost btn-sm want-remove" onClick={() => api.removeOwned(item.row.id)}>
            Remove<span className="sr-only"> {name} from your collection</span>
          </button>
        )}
      </div>
    </li>
  );
}

// ---------- top tiers ----------

function TopTiers({ ctx }: { ctx: Ctx }) {
  const { api, member, isMe, name, code, onOpen } = ctx;
  const tiers = useMemo(() => topTiers(member.id, api.rankings, api.fragrances), [member.id, api.rankings, api.fragrances]);
  return (
    <section className="stack-sm" aria-labelledby="profile-top">
      <header className="section-head" id="profile-top">
        <h2 className="h2">Top tiers</h2>
      </header>
      {tiers.length === 0 ? (
        <Empty title={isMe ? 'No favourites yet' : `${name} hasn’t picked favourites yet`}>
          <p>
            {isMe
              ? 'Bottles you put in S or A show up here.'
              : `Bottles ${name} puts in S or A show up here.`}
          </p>
          {isMe && (
            <div className="row-wrap profile-empty-links">
              <Link className="btn btn-sm" to={`/r/${code}`}>Rank fragrances</Link>
            </div>
          )}
        </Empty>
      ) : (
        <div className="profile-tiers">
          {tiers.map((t) => (
            <div key={t.tier} className="profile-tier">
              <TierLetter tier={t.tier} title={`Tier ${t.tier}`} />
              <ul className="profile-chips">
                {t.bottles.map((f) => (
                  <li key={f.id}>
                    <button type="button" className="chip" data-frag-id={f.id} onClick={() => onOpen(f.id)}>
                      <span className="chip-name">{f.name}</span>
                      <span className="chip-house">{f.house}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------- want to smell ----------

function TheirWants({ ctx }: { ctx: Ctx }) {
  const { api, idx, member, isMe, name, code, onOpen } = ctx;
  const list = useMemo(
    () => myWants(groupWants(api.wants, idx, api.rankings, api.members), member.id),
    [api.wants, idx, api.rankings, api.members, member.id],
  );
  const tab = `/r/${code}/wants`;
  return (
    <section className="stack-sm" aria-labelledby="profile-wants">
      <header className="section-head" id="profile-wants">
        <h2 className="h2">Want to smell</h2>
        {list.length > 0 && <Link className="btn-link small" to={tab}>{isMe ? 'Edit your list' : 'Everyone’s lists'}</Link>}
      </header>
      {list.length === 0 ? (
        <Empty title={isMe ? 'Nothing on your list yet' : `${name}’s list is empty`}>
          <p>
            {isMe
              ? 'Add perfumes you’d like to try, so whoever owns one can bring a sample.'
              : `If ${name} adds something you own, you could bring a sample.`}
          </p>
          <div className="row-wrap profile-empty-links">
            <Link className="btn btn-sm" to={tab}>Open Want to smell</Link>
          </div>
        </Empty>
      ) : (
        <ul className="want-list">
          {list.map(({ group }) => (
            <li key={group.key} className="want">
              <div className="want-head">
                <PerfumeName name={group.name} bottleId={group.bottleId} onOpen={onOpen} />
                <span className="muted small">{group.house}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------- nose ----------

function Nose({ ctx }: { ctx: Ctx }) {
  const { api, member } = ctx;
  const idx = useMemo(() => indexRankings(api.rankings), [api.rankings]);
  return <YourNose meId={api.me?.id ?? ''} members={api.members} fragrances={api.fragrances} idx={idx} personId={member.id} />;
}
