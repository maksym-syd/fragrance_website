// Want-to-smell list. Rows live in public.wants (migration 007).
export interface Want {
  id: string;
  room_id: string;
  member_id: string;
  /** Fragrantica id, for a catalog perfume. Null for an entry made from a room bottle. */
  fid: number | null;
  /** Room bottle id. Null for a catalog perfume nobody has added to the room. */
  fragrance_id: string | null;
  /** Copied when added, so the entry still reads after a bottle is removed or the catalog changes. */
  name: string;
  house: string;
  created_at: string;
}

export type WantTarget =
  | { kind: 'fid'; fid: number; name: string; house: string }
  | { kind: 'bottle'; fragrance_id: string; name: string; house: string };
