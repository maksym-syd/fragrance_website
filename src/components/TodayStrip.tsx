import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useCatalog } from '../hooks/useCatalog';
import type { RoomApi } from '../hooks/useRoom';
import { peekProfiles } from '../lib/profiles';
import type { Wear } from '../lib/profile';
import { todayStrip } from '../lib/shelf';
import { wantKey, type WantsIndex } from '../lib/wants-view';
import MemberLink from './MemberLink';
import { useShelfTools } from './Shelf';

/**
 * "Today: Dana – Aventus · Sam – Santal 33": each member's newest wear in the viewer's own day.
 * Hidden until somebody has worn something today. `now` and `timeZone` are for tests.
 */
export default function TodayStrip({ api, onOpen, now, timeZone }: {
  api: RoomApi; onOpen: (id: string) => void; now?: Date; timeZone?: string;
}) {
  const { catalog } = useCatalog();
  const tools = useShelfTools(api, catalog, peekProfiles());
  const meId = api.me?.id;
  const entries = useMemo(
    () => todayStrip(tools.wears, api.members, now ?? new Date(), timeZone),
    [tools.wears, api.members, now, timeZone],
  );
  if (entries.length === 0) return null;
  const code = api.room!.code;
  const iWore = entries.some((e) => e.member.id === meId);

  return (
    <section className="today" aria-labelledby="today-label">
      <h2 id="today-label" className="today-label">Today</h2>
      <ul className="today-list">
        {entries.map(({ member, wear }) => (
          <li key={member.id} className="today-item">
            <MemberLink member={member} you={member.id === meId} />
            <span className="today-dash" aria-hidden> – </span>
            <span className="sr-only"> wore </span>
            <Perfume wear={wear} idx={tools.idx} code={code} onOpen={onOpen} />
            {wear.note && <span className="today-note muted"> “{wear.note}”</span>}
          </li>
        ))}
      </ul>
      {!iWore && (
        <p className="today-prompt small muted">
          What are you wearing? Mark it from any bottle, or <Link to={`/r/${code}/search`}>find it in Search</Link>.
        </p>
      )}
    </section>
  );
}

/** A room bottle opens its sheet; a catalog perfume opens its smell-alikes; else just the name. */
function Perfume({ wear, idx, code, onOpen }: { wear: Wear; idx: WantsIndex; code: string; onOpen: (id: string) => void }) {
  const key = wantKey(wear, idx);
  const bottleId = key.startsWith('b:') && idx.bottles.has(key.slice(2)) ? key.slice(2) : null;
  const bottle = bottleId ? idx.bottles.get(bottleId)! : null;
  const name = bottle?.name ?? wear.name;
  const title = `${name}, ${bottle?.house ?? wear.house}`;
  if (bottleId) {
    return (
      <button type="button" className="today-perfume" title={title} onClick={() => onOpen(bottleId)}>
        {name}
      </button>
    );
  }
  if (wear.fid !== null) {
    return (
      <Link className="today-perfume" title={title} to={`/r/${code}/search?like=${wear.fid}`}>
        {name}
      </Link>
    );
  }
  return <span className="today-perfume" title={title}>{name}</span>;
}
