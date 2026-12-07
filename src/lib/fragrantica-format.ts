// Types only: the per-perfume Fragrantica profiles file and its decoded form. Built from the
// Fragrantica Kaggle dataset (CC BY-NC-SA 4.0) by the catalog build; loaded by profiles.ts.
// Everything in it is scraped third-party text: render as plain text only.

/** Where a note sits: top, middle (heart), base, or flat (the perfume has no pyramid). */
export type NotePosition = 't' | 'm' | 'b' | 'f';
/** Index of a position in ProfilesFile.n triplets. */
export const POSITION_CODES: NotePosition[] = ['t', 'm', 'b', 'f'];

/**
 * public/catalog/profiles-<hash>.json. Parallel columns, one row per Fragrantica perfume that
 * some catalog entry links to (CatalogEntry.fid). Ids are unique and sorted ascending.
 */
export interface ProfilesFile {
  version: 1;
  /** Source dataset date, e.g. "2026-09-20". */
  generated: string;
  source: { name: string; url: string; license: string };
  /** `similar` keeps links with at least this many up votes... */
  similarMinUp: number;
  /** ...and at least this many times more up than down votes. */
  similarMinRatio: number;
  /** ...and at most this many per perfume, most up votes first. */
  similarMax: number;
  /** Note names exactly as Fragrantica spells them ("Agarwood (Oud)"). Never renamed or folded. */
  notes: string[];
  /** Accord names as Fragrantica spells them ("white floral"). */
  accords: string[];
  id: number[];
  /** "Creed/Aventus": URL = https://www.fragrantica.com/perfume/<slug>-<id>.html */
  slug: string[];
  /** Fragrantica rating vote count. */
  votes: number[];
  /** Average rating × 100 (0–500), 0 = none. */
  rating: number[];
  /** Official gender label index: 0 male, 1 female, 2 unisex, -1 unknown. */
  gender: number[];
  /** Flattened [noteIdx, weight 0–100, positionIdx (POSITION_CODES)] triplets, strongest first. */
  n: number[][];
  /** Flattened [accordIdx, strength 0–100] pairs, strongest first. */
  a: number[][];
  /**
   * Flattened [fid, up, down] triplets from `similar.reminds_me_of`, filtered as above and to
   * ids that are themselves rows of this file, so every suggestion can be added as a bottle.
   */
  s: number[][];
}

/** [original note name, weight 0–100, position]. All weights 0 = nobody voted the notes yet. */
export type ProfileNote = [name: string, weight: number, position: NotePosition];
/** [accord name, strength 0–100]. */
export type ProfileAccord = [name: string, strength: number];
/** [Fragrantica id, up votes, down votes] for "smells like". Counts ≥ 1000 are approximate. */
export type SimilarLink = [fid: number, up: number, down: number];

export type ProfileGender = 'm' | 'f' | 'u' | null;

export interface FragranticaProfile {
  id: number;
  slug: string;
  votes: number;
  /** 0–5 with two decimals, or null when there's no rating. */
  rating: number | null;
  gender: ProfileGender;
  /** Strongest first. */
  notes: ProfileNote[];
  /** Strongest first. */
  accords: ProfileAccord[];
  /** Most up votes first; every fid is also in the same Profiles. */
  similar: SimilarLink[];
}

export interface Profiles {
  generated: string;
  source: ProfilesFile['source'];
  byId: Map<number, FragranticaProfile>;
  /** Vocabularies, in file order (most common first). */
  notes: string[];
  accords: string[];
}
