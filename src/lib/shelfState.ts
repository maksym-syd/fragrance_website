// Pure rules for profiles on the client: collections (owned), the wear diary (wears) and the
// profile columns on members. They mirror what migration 008 does in the database, so the screen
// is right before the server (or realtime) confirms it. Same shape as wantState.ts.
import { BIO_MAX, WEAR_NOTE_MAX, type MemberProfileFields, type Owned, type OwnedKind, type ProfilePatch, type ShelfTarget, type Wear } from './profile';
import { shortName } from './roomState';
import type { Member } from './types';
import type { Want } from './wants';

/** Same limits as the name/house check constraints. */
const NAME_MAX = 80;
const HOUSE_MAX = 60;

type Targeted = { fid: number | null; fragrance_id: string | null };
type Owns = Targeted & { member_id: string };

/** Does `row` stand for `target`? A fid target matches by fid, a bottle target by fragrance_id (as wantFor). */
export function matchesShelf(row: Targeted, target: ShelfTarget): boolean {
  return target.kind === 'fid' ? row.fid === target.fid : row.fragrance_id === target.fragrance_id;
}

export function findOwned(owned: Owned[], target: ShelfTarget, memberId: string | null | undefined): Owned | undefined {
  if (!memberId) return undefined;
  return owned.find((o) => o.member_id === memberId && matchesShelf(o, target));
}

const targetColumns = (target: ShelfTarget) => ({
  fid: target.kind === 'fid' ? target.fid : null,
  fragrance_id: target.kind === 'bottle' ? target.fragrance_id : null,
  name: target.name.trim().slice(0, NAME_MAX),
  house: target.house.trim().slice(0, HOUSE_MAX),
});

/** The row addOwned inserts. The id is made here, so the optimistic row is already the real one. */
export function newOwned(target: ShelfTarget, kind: OwnedKind, roomId: string, memberId: string, id: string, now = new Date()): Owned {
  return { id, room_id: roomId, member_id: memberId, ...targetColumns(target), kind, created_at: now.toISOString() };
}

/** The row addWear inserts; worn_at is now. `note` must already be cleaned by cleanNote. */
export function newWear(target: ShelfTarget, note: string | null, roomId: string, memberId: string, id: string, now = new Date()): Wear {
  return { id, room_id: roomId, member_id: memberId, ...targetColumns(target), note, worn_at: now.toISOString() };
}

/** Blank → null; too long → an error to show instead of writing. */
export function cleanNote(note: string | null | undefined): { ok: true; note: string | null } | { ok: false; message: string } {
  const n = (note ?? '').trim();
  if (!n) return { ok: true, note: null };
  if (n.length > WEAR_NOTE_MAX) return { ok: false, message: `Keep the note to ${WEAR_NOTE_MAX} characters` };
  return { ok: true, note: n };
}

/** Columns updateProfile writes. Blank bio → null; no signature → all four signature columns null. */
export function profileColumns(patch: ProfilePatch): { ok: true; values: MemberProfileFields } | { ok: false; message: string } {
  const bio = (patch.bio ?? '').trim();
  if (bio.length > BIO_MAX) return { ok: false, message: `Keep your bio to ${BIO_MAX} characters` };
  const s = patch.signature;
  const cols = s && targetColumns(s);
  if (cols && (!cols.name || !cols.house)) return { ok: false, message: 'A signature scent needs a name and a house' };
  return {
    ok: true,
    values: {
      bio: bio || null,
      signature_fid: cols?.fid ?? null,
      signature_fragrance_id: cols?.fragrance_id ?? null,
      signature_name: cols?.name ?? null,
      signature_house: cols?.house ?? null,
    },
  };
}

/** Member rows from before migration 008, or a stale realtime payload, lack the profile columns. */
export function withProfile<T extends Omit<Member, keyof MemberProfileFields> & Partial<MemberProfileFields>>(row: T): T & MemberProfileFields {
  return {
    ...row,
    bio: row.bio ?? null,
    signature_fid: row.signature_fid ?? null,
    signature_fragrance_id: row.signature_fragrance_id ?? null,
    signature_name: row.signature_name ?? null,
    signature_house: row.signature_house ?? null,
  };
}

/** Owning `row` takes that member's want for the same perfume (fid or bottle) off their list (trigger owned_clear_want). */
export function wantsAfterOwned(wants: Want[], row: Owns): Want[] {
  const next = wants.filter(
    (w) =>
      !(w.member_id === row.member_id &&
        ((row.fid !== null && w.fid === row.fid) || (row.fragrance_id !== null && w.fragrance_id === row.fragrance_id))),
  );
  return next.length === wants.length ? wants : next;
}

/** A bottle was removed: collection entries with a fid stay, unlinked; entries without one go. */
export function ownedAfterBottleRemoved(owned: Owned[], fragranceId: string): Owned[] {
  if (!owned.some((o) => o.fragrance_id === fragranceId)) return owned;
  return owned.flatMap((o) => {
    if (o.fragrance_id !== fragranceId) return [o];
    return o.fid === null ? [] : [{ ...o, fragrance_id: null }];
  });
}

/** A bottle was removed: every diary entry stays, unlinked. */
export function wearsAfterBottleRemoved(wears: Wear[], fragranceId: string): Wear[] {
  if (!wears.some((w) => w.fragrance_id === fragranceId)) return wears;
  return wears.map((w) => (w.fragrance_id === fragranceId ? { ...w, fragrance_id: null } : w));
}

/** A bottle was removed: signature scents keep their fid, name and house; only the link goes. */
export function membersAfterBottleRemoved<M extends MemberProfileFields>(members: M[], fragranceId: string): M[] {
  if (!members.some((m) => m.signature_fragrance_id === fragranceId)) return members;
  return members.map((m) => (m.signature_fragrance_id === fragranceId ? { ...m, signature_fragrance_id: null } : m));
}

/** A member left the room: their rows go with them (FK cascade). */
export function withoutMember<T extends { member_id: string }>(rows: T[], memberId: string): T[] {
  const next = rows.filter((r) => r.member_id !== memberId);
  return next.length === rows.length ? rows : next;
}

/** Insert or replace by id, keeping the order rows were added. */
export function upsertOwned(owned: Owned[], row: Owned): Owned[] {
  const i = owned.findIndex((o) => o.id === row.id);
  if (i === -1) return [...owned, row];
  const next = owned.slice();
  next[i] = row;
  return next;
}

// Compare instants, not strings: the server sends "…+00:00", the client "…Z".
const newestFirst = (a: Wear, b: Wear) => Date.parse(b.worn_at) - Date.parse(a.worn_at);

/** Insert or replace by id, keeping the diary newest first. */
export function upsertWear(wears: Wear[], row: Wear): Wear[] {
  return [...wears.filter((w) => w.id !== row.id), row].sort(newestFirst);
}

/** Newest first (the order the room loads them in). */
export function sortWears(wears: Wear[]): Wear[] {
  return [...wears].sort(newestFirst);
}

/**
 * A bottle was added from catalog perfume `fid` (link_wants). Collection entries for the fid point
 * at it, unless that member already has the bottle itself in their collection. Returns the rows
 * that were linked, so their owners' wants can be cleared too.
 */
export function linkOwned(owned: Owned[], fid: number, fragranceId: string): { owned: Owned[]; linked: Owned[] } {
  const hasBottle = new Set(owned.filter((o) => o.fragrance_id === fragranceId).map((o) => o.member_id));
  const linked: Owned[] = [];
  const next = owned.map((o) => {
    if (o.fid !== fid || o.fragrance_id !== null || hasBottle.has(o.member_id)) return o;
    const row = { ...o, fragrance_id: fragranceId };
    linked.push(row);
    return row;
  });
  return linked.length ? { owned: next, linked } : { owned, linked };
}

export function linkWears(wears: Wear[], fid: number, fragranceId: string): Wear[] {
  if (!wears.some((w) => w.fid === fid && w.fragrance_id === null)) return wears;
  return wears.map((w) => (w.fid === fid && w.fragrance_id === null ? { ...w, fragrance_id: fragranceId } : w));
}

export function linkSignatures<M extends MemberProfileFields>(members: M[], fid: number, fragranceId: string): M[] {
  if (!members.some((m) => m.signature_fid === fid && m.signature_fragrance_id === null)) return members;
  return members.map((m) =>
    m.signature_fid === fid && m.signature_fragrance_id === null ? { ...m, signature_fragrance_id: fragranceId } : m,
  );
}

/** PostgREST's "no such column" (PGRST204, schema cache) or Postgres's (42703): migration 008 isn't applied yet. */
export const isMissingColumn = (err: { code?: string } | null | undefined) => err?.code === 'PGRST204' || err?.code === '42703';

export const PROFILE_NOT_READY = 'Profiles aren’t switched on for this room yet. The room owner needs to apply database update 008.';
export const OWNED_REMOVE_BLOCKED = 'You can only change your own collection';
export const WEAR_REMOVE_BLOCKED = 'You can only change your own diary';

export function ownedFailLabel(name: string | undefined, adding: boolean): string {
  return adding ? `Couldn’t add ${shortName(name)} to your collection` : `Couldn’t remove ${shortName(name)} from your collection`;
}
export const unownedLabel = (name: string | undefined) => `Removed ${shortName(name)} from your collection`;

export function wearFailLabel(name: string | undefined, adding: boolean): string {
  return adding ? `Couldn’t log ${shortName(name)}` : `Couldn’t remove that wear of ${shortName(name)}`;
}
export const unwornLabel = (name: string | undefined) => `Removed a wear of ${shortName(name)}`;
