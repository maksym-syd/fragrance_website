// TEMPORARY: the RoomApi additions from the profile data branch, typed from the shared contract.
// Delete this file once that branch is merged, and use RoomApi directly.
import type { RoomApi, WriteResult } from '../hooks/useRoom';
import type { MemberProfileFields, Owned, OwnedKind, ProfilePatch, ShelfTarget, Wear } from '../lib/profile';
import type { Member } from '../lib/types';

export type ProfileMember = Member & Partial<MemberProfileFields>;

export type ProfileApi = Omit<RoomApi, 'members' | 'me'> & {
  members: ProfileMember[];
  me: ProfileMember | null;
  owned: Owned[];
  addOwned: (target: ShelfTarget, kind: OwnedKind) => Promise<WriteResult>;
  removeOwned: (id: string) => Promise<WriteResult>;
  ownedFor: (target: ShelfTarget, memberId?: string) => Owned | undefined;
  wears: Wear[];
  addWear: (target: ShelfTarget, note?: string) => Promise<WriteResult>;
  removeWear: (id: string) => Promise<WriteResult>;
  updateProfile: (patch: ProfilePatch) => Promise<WriteResult>;
};

const notYet = async (): Promise<WriteResult> => ({ ok: false, message: 'Profiles aren’t available yet' });
const NONE: never[] = [];

export function profileApi(api: RoomApi): ProfileApi {
  const a = api as unknown as Partial<ProfileApi> & RoomApi;
  return {
    ...a,
    owned: a.owned ?? NONE,
    wears: a.wears ?? NONE,
    addOwned: a.addOwned ?? notYet,
    removeOwned: a.removeOwned ?? notYet,
    ownedFor: a.ownedFor ?? (() => undefined),
    addWear: a.addWear ?? notYet,
    removeWear: a.removeWear ?? notYet,
    updateProfile: a.updateProfile ?? notYet,
  } as ProfileApi;
}
