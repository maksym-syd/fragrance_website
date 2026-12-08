import type { PostgrestError, RealtimePostgresChangesPayload, User } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { dedupeKey } from '../lib/normalize';
import { looseKey } from '../lib/reference';
import {
  afterLoad,
  FRAGRANCE_REMOVE_BLOCKED,
  INVITE_REMOVE_BLOCKED,
  NOTICE_MS,
  requireRows,
  ROOM_DELETE_BLOCKED,
  shortName,
  tierFailLabel,
  unrankedLabel,
  type LoadOutcome,
  type LoadState,
  type Notice,
} from '../lib/roomState';
import type { Owned, OwnedKind, ProfilePatch, ShelfTarget, Wear } from '../lib/profile';
import {
  cleanNote,
  findOwned,
  isMissingColumn,
  linkOwned,
  linkSignatures,
  linkWears,
  membersAfterBottleRemoved,
  newOwned,
  newWear,
  OWNED_REMOVE_BLOCKED,
  ownedAfterBottleRemoved,
  ownedFailLabel,
  PROFILE_NOT_READY,
  profileColumns,
  sortWears,
  unownedLabel,
  unwornLabel,
  upsertOwned,
  upsertWear,
  wantsAfterOwned,
  WEAR_REMOVE_BLOCKED,
  wearFailLabel,
  wearsAfterBottleRemoved,
  withoutMember,
  withProfile,
} from '../lib/shelfState';
import { db } from '../lib/supabase';
import type { Fragrance, FragrancePatch, Invite, Member, NewFragrance, Ranking, Room, Tier } from '../lib/types';
import {
  afterBottleRemoved,
  afterMemberRemoved,
  afterRanked,
  findWant,
  newWant,
  unwantedLabel,
  upsertWant,
  WANT_REMOVE_BLOCKED,
  wantFailLabel,
} from '../lib/wantState';
import type { Want, WantTarget } from '../lib/wants';

export type { Notice, RoomStatus } from '../lib/roomState';
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface RoomData {
  room: Room | null;
  members: Member[];
  fragrances: Fragrance[];
  rankings: Ranking[];
  invites: Invite[];
  wants: Want[];
  /** Collections and wear diaries (migration 008). Empty until 008 is applied. */
  owned: Owned[];
  /** Newest first. */
  wears: Wear[];
}

export interface WriteResult<T = unknown> {
  ok: boolean;
  data?: T | null;
  message?: string;
}

const EMPTY: RoomData = { room: null, members: [], fragrances: [], rankings: [], invites: [], wants: [], owned: [], wears: [] };

/**
 * PostgREST's "no such table" (PGRST205) or Postgres's (42P01): migration 007 (wants) or 008
 * (owned, wears) isn't applied yet. The room still loads, just with those lists empty.
 */
const isMissingTable = (err: PostgrestError | null) => err?.code === 'PGRST205' || err?.code === '42P01';

const rankKey = (r: Pick<Ranking, 'member_id' | 'fragrance_id'>) => `${r.member_id}:${r.fragrance_id}`;

function upsertBy<T>(list: T[], item: T, key: (t: T) => string): T[] {
  const k = key(item);
  const i = list.findIndex((x) => key(x) === k);
  if (i === -1) return [...list, item];
  const next = list.slice();
  next[i] = item;
  return next;
}

/** Rows from before migration 003 (or a stale realtime payload) may lack the detail columns. */
function withDetails(row: Fragrance): Fragrance {
  return {
    ...row,
    perfumers: row.perfumers ?? [],
    accords: row.accords ?? [],
    notes_top: row.notes_top ?? [],
    notes_heart: row.notes_heart ?? [],
    notes_base: row.notes_base ?? [],
    release_year: row.release_year ?? null,
  };
}

/** The same bottle already in `list`? Looser than the SQL index, so "Hermes" finds "Hermès". */
function findDuplicate(list: Fragrance[], name: string, house: string, ignoreId?: string): Fragrance | undefined {
  const strict = dedupeKey(name, house);
  const loose = looseKey(name, house);
  return list.find((x) => x.id !== ignoreId && (dedupeKey(x.name, x.house) === strict || looseKey(x.name, x.house) === loose));
}

export function friendlyError(err: PostgrestError | Error | null | undefined): string {
  if (!err) return 'Something went wrong';
  const code = 'code' in err ? err.code : undefined;
  if (code === '23505') return 'That already exists in this room';
  if (code === 'P0002') return 'Room not found or invite-only';
  if (code === '42501') return "You don't have permission to do that";
  return err.message || 'Something went wrong';
}

/** The error requireRows() reports when RLS silently deleted nothing. */
const blocked = (message: string) => () => ({ message }) as PostgrestError;

export function useRoom(code: string, user: User) {
  const [{ status, stale }, setLoadState] = useState<LoadState>({ status: 'loading', stale: false });
  const [data, setData] = useState<RoomData>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [save, setSave] = useState<SaveStatus>('idle');
  const [notice, setNotice] = useState<Notice | null>(null);
  /** Do public.owned and public.wears exist (migration 008)? Subscribing to a missing table breaks the channel. */
  const [hasShelf, setHasShelf] = useState(false);
  const saveTimer = useRef<number>();
  const noticeId = useRef(0);
  const myIdRef = useRef<string | null>(null);
  // Labels and undo read the latest rows without making every callback depend on them.
  const dataRef = useRef(data);
  dataRef.current = data;

  const finish = useCallback((outcome: LoadOutcome, message?: string) => {
    if (outcome.ok) setError(null);
    else setError(message ?? 'Something went wrong');
    setLoadState((prev) => afterLoad(prev, outcome));
  }, []);

  const load = useCallback(async () => {
    const fetchRoom = async () => {
      const client = db();
      const { data: room, error: roomErr } = await client.from('rooms').select('*').eq('code', code).maybeSingle();
      if (roomErr) {
        finish({ ok: false }, friendlyError(roomErr));
        return;
      }
      if (!room) {
        // RLS hides rooms you aren't invited to, so "doesn't exist" and "not invited" look the same.
        setData(EMPTY);
        finish({ ok: true, status: 'not-invited' });
        return;
      }
      const isOwner = room.owner_id === user.id;
      const [m, f, r, inv, w, o, wr] = await Promise.all([
        client.from('members').select('*').eq('room_id', room.id).order('joined_at'),
        client.from('fragrances').select('*').eq('room_id', room.id).order('created_at'),
        client.from('rankings').select('*').eq('room_id', room.id),
        isOwner
          ? client.from('invites').select('*').eq('room_id', room.id).order('created_at')
          : Promise.resolve({ data: [] as Invite[], error: null }),
        client.from('wants').select('*').eq('room_id', room.id).order('created_at'),
        client.from('owned').select('*').eq('room_id', room.id).order('created_at'),
        client.from('wears').select('*').eq('room_id', room.id).order('worn_at', { ascending: false }),
      ]);
      const optionalErr = (res: { error: PostgrestError | null }) => (isMissingTable(res.error) ? null : res.error);
      const firstErr = m.error || f.error || r.error || inv.error || optionalErr(w) || optionalErr(o) || optionalErr(wr);
      if (firstErr) {
        finish({ ok: false }, friendlyError(firstErr));
        return;
      }
      const members = ((m.data ?? []) as Member[]).map(withProfile);
      // Realtime only subscribes to the 008 tables once they exist (see the channel below).
      setHasShelf(!o.error && !wr.error);
      setData({
        room,
        members,
        fragrances: ((f.data ?? []) as Fragrance[]).map(withDetails),
        rankings: (r.data ?? []) as Ranking[],
        invites: (inv.data ?? []) as Invite[],
        wants: w.error ? [] : ((w.data ?? []) as Want[]),
        owned: o.error ? [] : ((o.data ?? []) as Owned[]),
        wears: wr.error ? [] : sortWears((wr.data ?? []) as Wear[]),
      });
      finish({ ok: true, status: members.some((x) => x.user_id === user.id) ? 'ready' : 'join' });
    };
    try {
      await fetchRoom();
    } catch (e) {
      // A dropped connection can throw instead of returning an error object.
      finish({ ok: false }, friendlyError(e instanceof Error ? e : null));
    }
  }, [code, user.id, finish]);

  useEffect(() => {
    setLoadState({ status: 'loading', stale: false });
    load();
  }, [load]);

  // Refetch when the tab regains focus, in case realtime missed something while asleep.
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  const roomId = data.room?.id;

  // Realtime: inserts/updates are filtered by room and RLS. Deletes can't be filtered by
  // Supabase and only carry primary keys, so we match them against local state.
  useEffect(() => {
    if (!roomId || status !== 'ready') return;
    const client = db();
    const filter = `room_id=eq.${roomId}`;
    type Row = Record<string, unknown>;

    type Table = 'members' | 'fragrances' | 'rankings' | 'wants' | 'owned' | 'wears';
    const onChange = (table: Table) => (p: RealtimePostgresChangesPayload<Row>) => {
      if (p.eventType === 'DELETE') {
        const old = p.old as Row;
        setData((d) => {
          if (table === 'wants') return { ...d, wants: d.wants.filter((x) => x.id !== old.id) };
          if (table === 'owned') return { ...d, owned: d.owned.filter((x) => x.id !== old.id) };
          if (table === 'wears') return { ...d, wears: d.wears.filter((x) => x.id !== old.id) };
          if (table === 'rankings') {
            const k = rankKey(old as unknown as Ranking);
            return { ...d, rankings: d.rankings.filter((x) => rankKey(x) !== k) };
          }
          if (table === 'fragrances') {
            return {
              ...d,
              fragrances: d.fragrances.filter((x) => x.id !== old.id),
              rankings: d.rankings.filter((x) => x.fragrance_id !== old.id),
              wants: afterBottleRemoved(d.wants, old.id as string),
              owned: ownedAfterBottleRemoved(d.owned, old.id as string),
              wears: wearsAfterBottleRemoved(d.wears, old.id as string),
              members: membersAfterBottleRemoved(d.members, old.id as string),
            };
          }
          return {
            ...d,
            members: d.members.filter((x) => x.id !== old.id),
            rankings: d.rankings.filter((x) => x.member_id !== old.id),
            wants: afterMemberRemoved(d.wants, old.id as string),
            owned: withoutMember(d.owned, old.id as string),
            wears: withoutMember(d.wears, old.id as string),
          };
        });
        // If *my* membership disappeared (uninvited), reload to show the right screen.
        if (table === 'members' && old.id === myIdRef.current) load();
        return;
      }
      const row = p.new as Row;
      if (row.room_id !== roomId) return;
      setData((d) => {
        if (table === 'wants') return { ...d, wants: upsertWant(d.wants, row as unknown as Want) };
        if (table === 'owned') {
          const owned = row as unknown as Owned;
          const before = d.owned.find((x) => x.id === owned.id);
          // An insert, or a link to a bottle, took that member's want for it off their list in the
          // database too. A change of kind didn't.
          const cleared = p.eventType === 'INSERT' || (owned.fragrance_id !== null && before?.fragrance_id !== owned.fragrance_id);
          return { ...d, owned: upsertOwned(d.owned, owned), wants: cleared ? wantsAfterOwned(d.wants, owned) : d.wants };
        }
        if (table === 'wears') return { ...d, wears: upsertWear(d.wears, row as unknown as Wear) };
        if (table === 'rankings') {
          const ranking = row as unknown as Ranking;
          return {
            ...d,
            rankings: upsertBy(d.rankings, ranking, rankKey),
            wants: afterRanked(d.wants, ranking.member_id, ranking.fragrance_id),
          };
        }
        if (table === 'fragrances') return { ...d, fragrances: upsertBy(d.fragrances, withDetails(row as unknown as Fragrance), (x) => x.id) };
        return { ...d, members: upsertBy(d.members, withProfile(row as unknown as Member), (x) => x.id) };
      });
    };

    const tables: Table[] = ['members', 'fragrances', 'rankings', 'wants', ...(hasShelf ? (['owned', 'wears'] as const) : [])];
    let channel = client.channel(`room:${roomId}`);
    for (const table of tables) {
      channel = channel
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter }, onChange(table))
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter }, onChange(table))
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table }, onChange(table));
    }
    let subscribedOnce = false;
    channel.subscribe((s) => {
      // After a reconnect, catch up on anything we missed.
      if (s === 'SUBSCRIBED') {
        if (subscribedOnce) load();
        subscribedOnce = true;
      }
    });
    return () => {
      client.removeChannel(channel);
    };
  }, [roomId, status, load, hasShelf]);

  const me = data.members.find((m) => m.user_id === user.id) ?? null;
  myIdRef.current = me?.id ?? null;
  const isOwner = !!data.room && data.room.owner_id === user.id;

  /** A toast. The newest replaces any older one; Room clears it after a while. */
  const showNotice = useCallback((n: Omit<Notice, 'id'>) => setNotice({ ...n, id: ++noticeId.current }), []);
  const dismissNotice = useCallback((id?: number) => setNotice((n) => (id === undefined || n?.id === id ? null : n)), []);

  /**
   * Wrap a write: show Saving…/Saved. On failure, say what failed (`label`), offer `retry` when
   * repeating the write is safe, and resync from the server.
   */
  const track = useCallback(
    async <T,>(
      label: string,
      fn: () => PromiseLike<{ data?: T | null; error: PostgrestError | null }>,
      retry?: () => void,
    ): Promise<WriteResult<T>> => {
      window.clearTimeout(saveTimer.current);
      setSave('saving');
      let res: { data?: T | null; error: PostgrestError | null };
      try {
        res = await fn();
      } catch (e) {
        res = { data: null, error: { message: e instanceof Error ? e.message : 'Network error' } as PostgrestError };
      }
      const { data: result, error: err } = res;
      if (err) {
        setSave('error');
        saveTimer.current = window.setTimeout(() => setSave('idle'), NOTICE_MS);
        showNotice({ tone: 'error', text: label, action: retry && { label: 'Retry', run: retry } });
        load();
        return { ok: false, message: friendlyError(err) };
      }
      setSave('saved');
      saveTimer.current = window.setTimeout(() => setSave('idle'), 2000);
      return { ok: true, data: result };
    },
    [load, showNotice],
  );

  type SetTier = (fragranceId: string, tier: Tier | null, opts?: { undo?: boolean }) => Promise<WriteResult | undefined>;
  const setTierRef = useRef<SetTier>();

  /**
   * Rank, re-rank or unrank one of my fragrances. Unranking deletes the row, so it offers Undo
   * unless the caller has its own (`{ undo: false }`, e.g. Quick rank stepping back).
   */
  const setTier = useCallback(
    async (fragranceId: string, tier: Tier | null, opts: { undo?: boolean } = {}): Promise<WriteResult | undefined> => {
      if (!me || !roomId) return;
      const key = rankKey({ member_id: me.id, fragrance_id: fragranceId });
      const name = dataRef.current.fragrances.find((f) => f.id === fragranceId)?.name;
      const previous = dataRef.current.rankings.find((x) => rankKey(x) === key)?.tier ?? null;
      const row: Ranking = {
        room_id: roomId,
        member_id: me.id,
        fragrance_id: fragranceId,
        tier: tier ?? 'C',
        updated_at: new Date().toISOString(),
      };
      setData((d) => ({
        ...d,
        rankings: tier ? upsertBy(d.rankings, row, rankKey) : d.rankings.filter((x) => rankKey(x) !== key),
        // Ranking it takes it off my want-to-smell list (the database does the same).
        wants: tier ? afterRanked(d.wants, me.id, fragranceId) : d.wants,
      }));
      if (!tier && previous && opts.undo !== false) {
        showNotice({
          tone: 'info',
          text: unrankedLabel(name),
          action: { label: 'Undo', run: () => setTierRef.current?.(fragranceId, previous, { undo: false }) },
        });
      }
      return track(
        tierFailLabel(name, tier),
        () =>
          tier
            ? db().from('rankings').upsert(row, { onConflict: 'member_id,fragrance_id' })
            : db().from('rankings').delete().eq('member_id', me.id).eq('fragrance_id', fragranceId),
        () => setTierRef.current?.(fragranceId, tier, { undo: false }),
      );
    },
    [me, roomId, track, showNotice],
  );
  setTierRef.current = setTier;

  /**
   * Point every member's want, collection entry, diary entry and signature scent for catalog
   * perfume `fid` at the bottle just added (link_wants; 008 extended it to the profile rows). The
   * bottle is already saved, so a failure here isn't the user's to fix: no toast, and the next load
   * (or another add) gets it right. Realtime carries the change to everyone else.
   */
  const linkWants = useCallback(async (room: string, fragranceId: string, fid: number) => {
    try {
      const { data: linked, error: err } = await db().rpc('link_wants', { p_room: room, p_fragrance: fragranceId, p_fid: fid });
      if (err) return;
      const rankedBy = new Set(
        dataRef.current.rankings.filter((r) => r.fragrance_id === fragranceId).map((r) => r.member_id),
      );
      setData((d) => {
        // Same order as the database: collections first, and each newly linked one clears its
        // owner's want for the bottle. Before 008 these lists are empty and nothing changes.
        const shelf = linkOwned(d.owned, fid, fragranceId);
        const wants = shelf.linked.reduce(wantsAfterOwned, d.wants);
        return {
          ...d,
          owned: shelf.owned,
          wears: linkWears(d.wears, fid, fragranceId),
          members: linkSignatures(d.members, fid, fragranceId),
          wants: ((linked ?? []) as Want[]).reduce(
            (list, row) => upsertWant(list, row),
            // Members who had already ranked the bottle lost their entry instead of having it linked.
            wants.filter((x) => !(x.fid === fid && x.fragrance_id === null && rankedBy.has(x.member_id))),
          ),
        };
      });
    } catch {
      // Network error: see above.
    }
  }, []);

  /**
   * Add a bottle. `opts.fid` is the Fragrantica id it was filled from (/add?fid=); every member's
   * want-to-smell entry, collection entry, diary entry and signature scent for that id is then
   * linked to the new bottle.
   */
  const addFragrance = useCallback(
    async (f: NewFragrance, opts: { fid?: number | null } = {}) => {
      if (!me || !roomId) return { ok: false, message: 'Not in a room' };
      const dupe = findDuplicate(data.fragrances, f.name, f.house);
      if (dupe) return { ok: false, message: `${dupe.name} by ${dupe.house} is already in this room` };
      const res = await track<Fragrance>(`Couldn’t add ${shortName(f.name)}`, () =>
        db()
          .from('fragrances')
          .insert({ ...f, name: f.name.trim(), house: f.house.trim(), room_id: roomId, added_by: me.id })
          .select()
          .single(),
      );
      if (res.ok && res.data) {
        const created = withDetails(res.data);
        setData((d) => ({ ...d, fragrances: upsertBy(d.fragrances, created, (x) => x.id) }));
        if (opts.fid) void linkWants(roomId, created.id, opts.fid);
      }
      return res;
    },
    [me, roomId, data.fragrances, track, linkWants],
  );

  /** Any member can edit. Other people's screens pick this up through the realtime UPDATE. */
  const updateFragrance = useCallback(
    async (id: string, patch: FragrancePatch) => {
      const dupe = findDuplicate(data.fragrances, patch.name, patch.house, id);
      if (dupe) return { ok: false, message: `${dupe.name} by ${dupe.house} is already in this room` };
      const name = dataRef.current.fragrances.find((x) => x.id === id)?.name ?? patch.name;
      const res = await track<Fragrance>(`Couldn’t save changes to ${shortName(name)}`, () =>
        db()
          .from('fragrances')
          .update({ ...patch, name: patch.name.trim(), house: patch.house.trim() })
          .eq('id', id)
          .select()
          .single(),
      );
      if (res.ok && res.data) {
        const updated = withDetails(res.data);
        setData((d) => ({ ...d, fragrances: upsertBy(d.fragrances, updated, (x) => x.id) }));
      }
      return res;
    },
    [data.fragrances, track],
  );

  /** Owner only, enforced by RLS. A blocked delete is 0 rows and no error, so count what came back. */

  const removeFragrance = useCallback(
    async (id: string) => {
      if (!isOwner) return { ok: false, message: FRAGRANCE_REMOVE_BLOCKED };
      const name = dataRef.current.fragrances.find((x) => x.id === id)?.name;
      setData((d) => ({
        ...d,
        fragrances: d.fragrances.filter((x) => x.id !== id),
        rankings: d.rankings.filter((x) => x.fragrance_id !== id),
        wants: afterBottleRemoved(d.wants, id),
        owned: ownedAfterBottleRemoved(d.owned, id),
        wears: wearsAfterBottleRemoved(d.wears, id),
        members: membersAfterBottleRemoved(d.members, id),
      }));
      // A blocked delete is reported as a failure, so track() shows it and reloads, bringing the bottle back.
      return track(`Couldn’t remove ${shortName(name)}`, async () =>
        requireRows(await db().from('fragrances').delete().eq('id', id).select('id'), blocked(FRAGRANCE_REMOVE_BLOCKED)),
      );
    },
    [isOwner, track],
  );

  // ---- Want to smell ---------------------------------------------------------------------

  const insertWant = useCallback(
    (row: Want, label: string): Promise<WriteResult<Want>> => {
      setData((d) => ({ ...d, wants: upsertWant(d.wants, row) }));
      return track<Want>(label, async () => {
        const res = await db().from('wants').insert(row).select().single();
        // Already on my list (another tab or device got there first): that's what was asked for.
        // Reload to swap the optimistic row for the one that is really there.
        if (res.error?.code === '23505') {
          void load();
          return { data: null, error: null };
        }
        return res;
      });
    },
    [track, load],
  );

  /** Put a perfume on my list. Idempotent: already there → ok. */
  const addWant = useCallback(
    async (target: WantTarget): Promise<WriteResult> => {
      if (!me || !roomId) return { ok: false, message: 'Not in a room' };
      const existing = findWant(dataRef.current.wants, target, me.id);
      if (existing) return { ok: true, data: existing };
      return insertWant(newWant(target, roomId, me.id, crypto.randomUUID()), wantFailLabel(target.name, true));
    },
    [me, roomId, insertWant],
  );

  /** Take an entry off my list, with Undo. Only my own rows (RLS agrees). */
  const removeWant = useCallback(
    async (id: string): Promise<WriteResult> => {
      const row = dataRef.current.wants.find((x) => x.id === id);
      if (!me || !row) return { ok: false, message: 'Not on the list' };
      if (row.member_id !== me.id) return { ok: false, message: WANT_REMOVE_BLOCKED };
      setData((d) => ({ ...d, wants: d.wants.filter((x) => x.id !== id) }));
      showNotice({
        tone: 'info',
        text: unwantedLabel(row.name),
        // Put back the same row (same id and date). If its bottle was removed meanwhile, fall back
        // to the catalog entry; an entry that was only a bottle has nothing left to point at.
        action: {
          label: 'Undo',
          run: () => {
            const gone = row.fragrance_id && !dataRef.current.fragrances.some((f) => f.id === row.fragrance_id);
            if (gone && row.fid === null) return;
            void insertWant(gone ? { ...row, fragrance_id: null } : row, wantFailLabel(row.name, true));
          },
        },
      });
      return track(wantFailLabel(row.name, false), async () =>
        requireRows(await db().from('wants').delete().eq('id', id).select('id'), blocked(WANT_REMOVE_BLOCKED)),
      );
    },
    [me, track, showNotice, insertWant],
  );

  /** `memberId`'s entry for `target` (default: mine). */
  const wantFor = useCallback(
    (target: WantTarget, memberId?: string): Want | undefined => findWant(data.wants, target, memberId ?? me?.id),
    [data.wants, me?.id],
  );

  // ---- Profiles: collection, wear diary, bio and signature (migration 008) ----------------

  /** Insert a collection row, optimistically. Already there (another tab got there first): set its kind instead. */
  const insertOwned = useCallback(
    (row: Owned, label: string): Promise<WriteResult<Owned>> => {
      setData((d) => ({ ...d, owned: upsertOwned(d.owned, row), wants: wantsAfterOwned(d.wants, row) }));
      return track<Owned>(label, async () => {
        const res = await db().from('owned').insert(row).select().single();
        if (res.error?.code === '23505') {
          const by = row.fid !== null ? db().from('owned').update({ kind: row.kind }).eq('member_id', row.member_id).eq('fid', row.fid)
            : db().from('owned').update({ kind: row.kind }).eq('member_id', row.member_id).eq('fragrance_id', row.fragrance_id!);
          const upd = await by.select();
          // Reload to swap the optimistic row for the one that is really there.
          void load();
          return { data: null, error: upd.error };
        }
        return res;
      });
    },
    [track, load],
  );

  /**
   * Put a perfume in my collection as `kind`. Already there → change its kind. Either way my
   * want-to-smell entry for it goes (the database does the same on insert).
   */
  const addOwned = useCallback(
    async (target: ShelfTarget, kind: OwnedKind): Promise<WriteResult> => {
      if (!me || !roomId) return { ok: false, message: 'Not in a room' };
      const existing = findOwned(dataRef.current.owned, target, me.id);
      if (!existing) return insertOwned(newOwned(target, kind, roomId, me.id, crypto.randomUUID()), ownedFailLabel(target.name, true));
      // A want added after the perfume went into my collection: the database only clears wants on
      // insert, so take it off here, as the contract for addOwned promises.
      const staleWants = dataRef.current.wants.filter((w) => !wantsAfterOwned([w], existing).length).map((w) => w.id);
      if (existing.kind === kind && staleWants.length === 0) return { ok: true, data: existing };
      setData((d) => ({ ...d, owned: upsertOwned(d.owned, { ...existing, kind }), wants: wantsAfterOwned(d.wants, existing) }));
      return track<Owned[]>(`Couldn’t change ${shortName(existing.name)} in your collection`, async () => {
        if (staleWants.length) {
          const del = await db().from('wants').delete().in('id', staleWants);
          if (del.error) return { data: null, error: del.error };
        }
        if (existing.kind === kind) return { data: [existing], error: null };
        return requireRows(await db().from('owned').update({ kind }).eq('id', existing.id).select(), blocked(OWNED_REMOVE_BLOCKED));
      });
    },
    [me, roomId, insertOwned, track],
  );

  /** Take an entry out of my collection, with Undo. Only my own rows (RLS agrees). */
  const removeOwned = useCallback(
    async (id: string): Promise<WriteResult> => {
      const row = dataRef.current.owned.find((x) => x.id === id);
      if (!me || !row) return { ok: false, message: 'Not in the collection' };
      if (row.member_id !== me.id) return { ok: false, message: OWNED_REMOVE_BLOCKED };
      setData((d) => ({ ...d, owned: d.owned.filter((x) => x.id !== id) }));
      showNotice({
        tone: 'info',
        text: unownedLabel(row.name),
        // Put back the same row. If its bottle was removed meanwhile, fall back to the catalog
        // entry; an entry that was only that bottle has nothing left to point at.
        action: {
          label: 'Undo',
          run: () => {
            const gone = row.fragrance_id && !dataRef.current.fragrances.some((f) => f.id === row.fragrance_id);
            if (gone && row.fid === null) return;
            void insertOwned(gone ? { ...row, fragrance_id: null } : row, ownedFailLabel(row.name, true));
          },
        },
      });
      return track(ownedFailLabel(row.name, false), async () =>
        requireRows(await db().from('owned').delete().eq('id', id).select('id'), blocked(OWNED_REMOVE_BLOCKED)),
      );
    },
    [me, track, showNotice, insertOwned],
  );

  /** `memberId`'s collection entry for `target` (default: mine). Matches like wantFor. */
  const ownedFor = useCallback(
    (target: ShelfTarget, memberId?: string): Owned | undefined => findOwned(data.owned, target, memberId ?? me?.id),
    [data.owned, me?.id],
  );

  const insertWear = useCallback(
    (row: Wear, label: string): Promise<WriteResult<Wear>> => {
      setData((d) => ({ ...d, wears: upsertWear(d.wears, row) }));
      return track<Wear>(label, async () => {
        const res = await db().from('wears').insert(row).select().single();
        // Same id already there (an Undo that raced realtime): that's what was asked for.
        if (res.error?.code === '23505') return { data: null, error: null };
        return res;
      });
    },
    [track],
  );

  /** Log that I'm wearing `target` now, with an optional one-line note. */
  const addWear = useCallback(
    async (target: ShelfTarget, note?: string): Promise<WriteResult> => {
      if (!me || !roomId) return { ok: false, message: 'Not in a room' };
      const cleaned = cleanNote(note);
      if (!cleaned.ok) return { ok: false, message: cleaned.message };
      return insertWear(newWear(target, cleaned.note, roomId, me.id, crypto.randomUUID()), wearFailLabel(target.name, true));
    },
    [me, roomId, insertWear],
  );

  /** Delete a diary entry, with Undo. Only my own rows. Undo puts back the same row, unlinked if its bottle went. */
  const removeWear = useCallback(
    async (id: string): Promise<WriteResult> => {
      const row = dataRef.current.wears.find((x) => x.id === id);
      if (!me || !row) return { ok: false, message: 'Not in the diary' };
      if (row.member_id !== me.id) return { ok: false, message: WEAR_REMOVE_BLOCKED };
      setData((d) => ({ ...d, wears: d.wears.filter((x) => x.id !== id) }));
      showNotice({
        tone: 'info',
        text: unwornLabel(row.name),
        action: {
          label: 'Undo',
          run: () => {
            const gone = row.fragrance_id && !dataRef.current.fragrances.some((f) => f.id === row.fragrance_id);
            void insertWear(gone ? { ...row, fragrance_id: null } : row, wearFailLabel(row.name, true));
          },
        },
      });
      return track(wearFailLabel(row.name, false), async () =>
        requireRows(await db().from('wears').delete().eq('id', id).select('id'), blocked(WEAR_REMOVE_BLOCKED)),
      );
    },
    [me, track, showNotice, insertWear],
  );

  /** Save my bio and signature scent. Only my own member row (RLS agrees). */
  const updateProfile = useCallback(
    async (patch: ProfilePatch): Promise<WriteResult> => {
      if (!me) return { ok: false, message: 'Not in a room' };
      const cols = profileColumns(patch);
      if (!cols.ok) return { ok: false, message: cols.message };
      const values = cols.values;
      setData((d) => ({ ...d, members: d.members.map((m) => (m.id === me.id ? { ...m, ...values } : m)) }));
      let missing = false;
      const res = await track<Member[]>('Couldn’t save your profile', async () => {
        const r = await db().from('members').update(values).eq('id', me.id).select();
        missing = isMissingColumn(r.error);
        return requireRows(r, blocked("You can only change your own profile"));
      });
      if (missing) res.message = PROFILE_NOT_READY;
      return res;
    },
    [me, track],
  );

  const join = useCallback(
    async (displayName: string) => {
      if (!roomId) return { ok: false, message: 'Room not found' };
      const { error: err } = await db().from('members').insert({ room_id: roomId, display_name: displayName.trim() });
      if (err) {
        return {
          ok: false,
          message: err.code === '23505' ? 'Someone in this room already uses that name' : friendlyError(err),
        };
      }
      await load();
      return { ok: true };
    },
    [roomId, load],
  );

  /** Join via the room code alone (works when the owner allows it). */
  const joinByCode = useCallback(
    async (displayName: string) => {
      const { error: err } = await db().rpc('join_room_by_code', { p_code: code, p_display_name: displayName.trim() });
      if (err) {
        return {
          ok: false,
          inviteOnly: err.code === 'P0002',
          message: err.code === '23505' ? 'Someone in this room already uses that name' : friendlyError(err),
        };
      }
      await load();
      return { ok: true, inviteOnly: false };
    },
    [code, load],
  );

  const setJoinByCodeRef = useRef<(open: boolean) => unknown>();
  const setJoinByCode = useCallback(
    async (open: boolean) => {
      if (!roomId) return { ok: false };
      setData((d) => (d.room ? { ...d, room: { ...d.room, join_by_code: open } } : d));
      return track(
        open ? 'Couldn’t turn on joining by code' : 'Couldn’t turn off joining by code',
        () => db().from('rooms').update({ join_by_code: open }).eq('id', roomId),
        () => void setJoinByCodeRef.current?.(open),
      );
    },
    [roomId, track],
  );

  setJoinByCodeRef.current = setJoinByCode;

  const rename = useCallback(
    async (displayName: string) => {
      if (!me) return { ok: false };
      const res = await track('Couldn’t change your name', () => db().from('members').update({ display_name: displayName.trim() }).eq('id', me.id));
      if (res.ok) {
        setData((d) => ({
          ...d,
          members: d.members.map((m) => (m.id === me.id ? { ...m, display_name: displayName.trim() } : m)),
        }));
      } else if (res.message === 'That already exists in this room') {
        res.message = 'Someone in this room already uses that name';
      }
      return res;
    },
    [me, track],
  );

  const addInvite = useCallback(
    async (email: string) => {
      if (!roomId) return { ok: false };
      const res = await track<Invite>(`Couldn’t invite ${email}`, () => db().from('invites').insert({ room_id: roomId, email }).select().single());
      if (res.ok && res.data) {
        const created = res.data;
        setData((d) => ({ ...d, invites: [...d.invites, created] }));
      } else if (res.message === 'That already exists in this room') {
        res.message = `${email} is already invited`;
      }
      return res;
    },
    [roomId, track],
  );

  const removeInvite = useCallback(
    async (email: string) => {
      if (!roomId) return { ok: false };
      const res = await track(`Couldn’t remove ${email}`, async () =>
        requireRows(
          await db().from('invites').delete().eq('room_id', roomId).eq('email', email).select('email'),
          blocked(INVITE_REMOVE_BLOCKED),
        ),
      );
      // Server-side trigger also removes their membership and rankings; reflect that.
      if (res.ok) await load();
      return res;
    },
    [roomId, track, load],
  );

  const deleteRoom = useCallback(async () => {
    if (!roomId) return { ok: false };
    return track('Couldn’t delete the room', async () =>
      requireRows(await db().from('rooms').delete().eq('id', roomId).select('id'), blocked(ROOM_DELETE_BLOCKED)),
    );
  }, [roomId, track]);

  return {
    status,
    /** A refetch failed after the room loaded; what's on screen is the last good copy. */
    stale,
    error,
    save,
    notice,
    dismissNotice,
    ...data,
    me,
    isOwner,
    reload: load,
    setTier,
    addFragrance,
    updateFragrance,
    removeFragrance,
    addWant,
    removeWant,
    wantFor,
    addOwned,
    removeOwned,
    ownedFor,
    addWear,
    removeWear,
    updateProfile,
    join,
    joinByCode,
    setJoinByCode,
    rename,
    addInvite,
    removeInvite,
    deleteRoom,
  };
}

export type RoomApi = ReturnType<typeof useRoom>;
