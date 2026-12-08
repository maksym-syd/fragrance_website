import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { RoomApi } from '../hooks/useRoom';
import { isEmail, normalizeEmail } from '../lib/normalize';
import { ROOM_DELETE_BLOCKED } from '../lib/roomState';
import { roomLink } from '../lib/site';
import MemberLink from './MemberLink';
import { ConfirmButton, CopyButton } from './ui';

export default function MembersPanel({ api }: { api: RoomApi }) {
  const room = api.room!;
  const me = api.me!;
  const owner = api.members.find((m) => m.user_id === room.owner_id);
  const link = roomLink(room.code);

  return (
    <div className="members-layout">
      <div className="stack">
        <section className="card stack-sm">
          <h2 className="h2">Share</h2>
          <p className="muted small">
            {room.join_by_code
              ? <>Anyone who signs in with this link or the code <strong className="mono">{room.code}</strong> can join.</>
              : <>Only people on the invite list can open this link{api.isOwner ? '' : `. ${owner?.display_name ?? 'The owner'} manages the list`}.</>}
          </p>
          <div className="share-row">
            <code className="share-link ellipsis">{link}</code>
            <CopyButton text={link} label="Copy link" />
          </div>
        </section>

        <NameEditor api={api} />

        <section className="stack-sm">
          <h2 className="h2">Members</h2>
          <ul className="member-list">
            {api.members.map((m) => (
              <li key={m.id} className="member">
                <span className="avatar" aria-hidden>{m.display_name.slice(0, 1).toUpperCase()}</span>
                <span className="member-text">
                  <span>
                    <MemberLink member={m} />
                    {m.id === me.id && <span className="muted"> (you)</span>}
                  </span>
                  {api.isOwner && <span className="muted small ellipsis">{m.email}</span>}
                </span>
                {m.user_id === room.owner_id && <span className="pill">Owner</span>}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {api.isOwner && (
        <div className="stack">
          <InviteManager api={api} />
          <DangerZone api={api} />
        </div>
      )}
    </div>
  );
}

function NameEditor({ api }: { api: RoomApi }) {
  const [name, setName] = useState(api.me!.display_name);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const changed = name.trim() !== api.me!.display_name && name.trim().length > 0;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const res = await api.rename(name);
    setMsg(res.ok ? { kind: 'success', text: 'Name updated' } : { kind: 'error', text: res.message ?? 'Could not rename' });
  }

  return (
    <form className="card stack-sm" onSubmit={onSubmit}>
      <h2 className="h2">Your name here</h2>
      <div className="share-row">
        <input aria-label="Display name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        <button className="btn" disabled={!changed}>Save</button>
      </div>
      {msg && <p className={`${msg.kind} small`} role="status">{msg.text}</p>}
    </form>
  );
}

/** Opens the owner's own mail app, so the invite comes from someone the friend knows (and avoids spam folders). */
function inviteMailto(email: string, roomName: string, link: string) {
  const subject = `Join "${roomName}" on Scent Tiers`;
  const body = `Hey! I added you to our fragrance tier list "${roomName}".\n\nOpen this link and sign in with Google using ${email} (or ask for an email link):\n${link}\n`;
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function InviteManager({ api }: { api: RoomApi }) {
  const link = roomLink(api.room!.code);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const joined = new Set(api.members.map((m) => m.email));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const clean = normalizeEmail(email);
    if (!isEmail(clean)) return setError('Enter a valid email');
    setError('');
    const res = await api.addInvite(clean);
    if (res.ok) setEmail('');
    else setError(res.message ?? 'Could not invite');
  }

  return (
    <section className="card stack-sm">
      <h2 className="h2">Who can join</h2>
      <label className="switch-row">
        <input
          type="checkbox"
          role="switch"
          checked={api.room!.join_by_code}
          onChange={(e) => api.setJoinByCode(e.target.checked)}
        />
        <span>
          <strong>Anyone with the code can join</strong>
          <span className="muted small block">
            {api.room!.join_by_code
              ? 'They still sign in; they’re added to the list below automatically.'
              : 'Invite-only: only emails on the list below can join.'}
          </span>
        </span>
      </label>
      <p className="muted small">
        Add the email each friend signs in with. <strong>This doesn’t email them</strong> — use “Send link” or share the
        room link yourself. Removing someone only keeps them out while code joining is off.
      </p>
      <form className="share-row" onSubmit={onSubmit}>
        <input
          type="email"
          inputMode="email"
          aria-label="Friend’s email"
          placeholder="friend@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <button className="btn btn-primary">Invite</button>
      </form>
      {error && <p className="error small" role="alert">{error}</p>}

      {api.invites.length === 0 ? (
        <p className="muted small">No one invited yet.</p>
      ) : (
        <ul className="invite-list">
          {api.invites.map((inv) => (
            <li key={inv.email} className="invite">
              <div className="invite-main">
                <span className="small ellipsis">{inv.email}</span>
                <span className={`pill ${joined.has(inv.email) ? '' : 'pill-accent'}`}>
                  {joined.has(inv.email) ? 'Joined' : 'Pending'}
                </span>
              </div>
              {!joined.has(inv.email) && (
                <a className="btn-link small" href={inviteMailto(inv.email, api.room!.name, link)}>Send link</a>
              )}
              <ConfirmButton
                label="Remove"
                confirmLabel="Remove access"
                className="btn-link danger small"
                prompt={
                  joined.has(inv.email) ? (
                    <>They’ll lose access immediately and <strong>their rankings will be deleted</strong>.</>
                  ) : (
                    <>Remove this invite?</>
                  )
                }
                onConfirm={() => api.removeInvite(inv.email)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DangerZone({ api }: { api: RoomApi }) {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  return (
    <section className="card card-danger stack-sm">
      <h2 className="h2">Delete room</h2>
      <p className="muted small">Removes every fragrance, ranking and invite for everyone. This can’t be undone.</p>
      <ConfirmButton
        label="Delete this room…"
        confirmLabel="Delete forever"
        prompt={<>Delete <strong>{api.room!.name}</strong> for everyone?</>}
        onConfirm={async () => {
          setError('');
          const res = await api.deleteRoom();
          if (res.ok) navigate('/', { replace: true });
          // RLS-blocked (0 rows) already reads as a full sentence; anything else gets wrapped.
          else if (res.message === ROOM_DELETE_BLOCKED) setError(ROOM_DELETE_BLOCKED);
          else setError(`Couldn’t delete the room: ${res.message ?? 'something went wrong'}.`);
        }}
      />
      {error && <p className="error small" role="alert">{error}</p>}
    </section>
  );
}
