// Pure rules for the want-to-smell list on the client. They mirror what migration 007 does in
// the database, so the screen is right before the server (or realtime) confirms it.
import { shortName } from './roomState';
import type { Want, WantTarget } from './wants';

/** Same limits as the fragrances/wants check constraints. */
const NAME_MAX = 80;
const HOUSE_MAX = 60;

/** Does `w` stand for `target`? A fid target matches by fid, a bottle target by fragrance_id. */
export function matchesTarget(w: Want, target: WantTarget): boolean {
  return target.kind === 'fid' ? w.fid === target.fid : w.fragrance_id === target.fragrance_id;
}

export function findWant(wants: Want[], target: WantTarget, memberId: string | null | undefined): Want | undefined {
  if (!memberId) return undefined;
  return wants.find((w) => w.member_id === memberId && matchesTarget(w, target));
}

/** The row addWant inserts. The id is made here, so the optimistic row is already the real one. */
export function newWant(target: WantTarget, roomId: string, memberId: string, id: string, now = new Date()): Want {
  return {
    id,
    room_id: roomId,
    member_id: memberId,
    fid: target.kind === 'fid' ? target.fid : null,
    fragrance_id: target.kind === 'bottle' ? target.fragrance_id : null,
    name: target.name.trim().slice(0, NAME_MAX),
    house: target.house.trim().slice(0, HOUSE_MAX),
    created_at: now.toISOString(),
  };
}

/** A member ranked a bottle: their want for it goes (trigger rankings_clear_want). */
export function afterRanked(wants: Want[], memberId: string, fragranceId: string): Want[] {
  const next = wants.filter((w) => !(w.member_id === memberId && w.fragrance_id === fragranceId));
  return next.length === wants.length ? wants : next;
}

/** A bottle was removed: entries with a fid stay, unlinked; entries without one go. */
export function afterBottleRemoved(wants: Want[], fragranceId: string): Want[] {
  if (!wants.some((w) => w.fragrance_id === fragranceId)) return wants;
  return wants.flatMap((w) => {
    if (w.fragrance_id !== fragranceId) return [w];
    return w.fid === null ? [] : [{ ...w, fragrance_id: null }];
  });
}

/** A member left the room: their list goes with them (FK cascade). */
export function afterMemberRemoved(wants: Want[], memberId: string): Want[] {
  const next = wants.filter((w) => w.member_id !== memberId);
  return next.length === wants.length ? wants : next;
}

/** Insert or replace by id, keeping the list in the order rows were added. */
export function upsertWant(wants: Want[], row: Want): Want[] {
  const i = wants.findIndex((w) => w.id === row.id);
  if (i === -1) return [...wants, row];
  const next = wants.slice();
  next[i] = row;
  return next;
}

export function wantFailLabel(name: string | undefined, adding: boolean): string {
  return adding ? `Couldn’t add ${shortName(name)} to your list` : `Couldn’t remove ${shortName(name)} from your list`;
}

export function unwantedLabel(name: string | undefined): string {
  return `Removed ${shortName(name)} from your list`;
}

export const WANT_REMOVE_BLOCKED = 'You can only change your own list';
