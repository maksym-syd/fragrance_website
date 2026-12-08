// Profiles: what members own, what they wear, and a short bio and signature scent.
// Rows live in public.owned, public.wears and new columns on public.members (migration 008).
import type { WantTarget } from './wants';

/** A catalog perfume (fid) or a room bottle, as Want to smell uses. */
export type ShelfTarget = WantTarget;

export type OwnedKind = 'bottle' | 'decant' | 'sample';
export const OWNED_KINDS: OwnedKind[] = ['bottle', 'decant', 'sample'];
export const OWNED_LABEL: Record<OwnedKind, string> = { bottle: 'Full bottle', decant: 'Decant', sample: 'Sample' };

export interface Owned {
  id: string;
  room_id: string;
  member_id: string;
  fid: number | null;
  fragrance_id: string | null;
  name: string;
  house: string;
  kind: OwnedKind;
  created_at: string;
}

export interface Wear {
  id: string;
  room_id: string;
  member_id: string;
  /** Both may be null: a wear outlives its bottle, and name/house keep it readable. */
  fid: number | null;
  fragrance_id: string | null;
  name: string;
  house: string;
  /** Optional one-liner, at most 140 characters. */
  note: string | null;
  worn_at: string;
}

export const BIO_MAX = 280;
export const WEAR_NOTE_MAX = 140;

/** New columns on members. After the data merge, Member in types.ts extends this. */
export interface MemberProfileFields {
  bio: string | null;
  signature_fid: number | null;
  signature_fragrance_id: string | null;
  signature_name: string | null;
  signature_house: string | null;
}

export interface ProfilePatch {
  bio: string | null;
  signature: ShelfTarget | null;
}

/** Profile URL for a member inside a room. */
export const profilePath = (code: string, memberId: string) => `/r/${code}/m/${memberId}`;
