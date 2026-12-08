// TEMPORARY: until the profile data branch lands, RoomApi has no owned/wears yet. Deleted at the
// merge, when callers read api.owned / api.addOwned / … directly.
import type { RoomApi, WriteResult } from '../hooks/useRoom';
import type { Owned, OwnedKind, ShelfTarget, Wear } from '../lib/profile';

export interface ShelfApi {
  owned: Owned[];
  wears: Wear[];
  addOwned: (target: ShelfTarget, kind: OwnedKind) => Promise<WriteResult>;
  removeOwned: (id: string) => Promise<WriteResult>;
  ownedFor: (target: ShelfTarget, memberId?: string) => Owned | undefined;
  addWear: (target: ShelfTarget, note?: string) => Promise<WriteResult>;
  removeWear: (id: string) => Promise<WriteResult>;
}

const NO_OWNED: Owned[] = [];
const NO_WEARS: Wear[] = [];
const notYet = async (): Promise<WriteResult> => ({ ok: false, message: 'Not available yet' });
const none = () => undefined;

export function shelfOf(api: RoomApi): ShelfApi {
  const a = api as RoomApi & Partial<ShelfApi>;
  return {
    owned: a.owned ?? NO_OWNED,
    wears: a.wears ?? NO_WEARS,
    addOwned: a.addOwned ?? notYet,
    removeOwned: a.removeOwned ?? notYet,
    ownedFor: a.ownedFor ?? none,
    addWear: a.addWear ?? notYet,
    removeWear: a.removeWear ?? notYet,
  };
}
