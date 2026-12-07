// Types only: the Fragrantica perfume table (every perfume with >= minVotes votes and voted notes)
// and its decoded form. Built from the Fragrantica Kaggle dataset (CC BY-NC-SA 4.0); loaded by
// profiles.ts. It serves search, taste profiles, recommendations, "smells like" and room marks.
// Everything in it is scraped third-party text: render as plain text only.
//
// On disk it is two shards built together, fetched in parallel and cached forever by hash:
//   public/catalog/table-core-<hash>.json         identity, scalars, perfumers, accords
//   public/catalog/table-composition-<hash>.json  notes and "smells like"
// Rows are sorted by Fragrantica id; row r of one shard is row r of the other.
//
// Encoding rules (all integers):
// - Dictionaries (brands, perfumers, accords, notes, collections) are most common first.
// - Ragged columns are CSR streams: `xN[r]` items for row r, then the item fields as separate
//   flat arrays (`xId`, `xW`…), which compress better than interleaved tuples.
// - ×100 columns: rating, longevity, sillage, priceValue (0 = no votes).
// - Share columns are percentages rounded to steps of SHARE_STEP.

export const SHARE_STEP = 5;

/** Where a note sits: top, middle (heart), base, or flat (the perfume has no pyramid). */
export type NotePosition = 't' | 'm' | 'b' | 'f';
/** Values of ProfileCompositionFile.notePos, by index. */
export const POSITION_CODES: NotePosition[] = ['t', 'm', 'b', 'f'];

export type ProfileGender = 'm' | 'f' | 'u';
/** Values of ProfileCoreFile.gender (Fragrantica's official label), by index; -1 = unknown. */
export const GENDER_CODES: ProfileGender[] = ['m', 'f', 'u'];

/** Order of the 5 community gender shares per row. */
export const COMMUNITY_GENDER = ['female', 'female_leaning', 'unisex', 'male_leaning', 'male'] as const;
/** Order of the 4 season shares per row. */
export const SEASON_ORDER = ['winter', 'spring', 'summer', 'autumn'] as const;

export interface ProfileSource {
  name: string;
  url: string;
  license: string;
}

export interface ProfileCoreFile {
  version: 1;
  /** Source dataset date, e.g. "2026-09-20". */
  generated: string;
  source: ProfileSource;
  /** Perfumes with fewer rating votes than this, or with no voted note, are not in the table. */
  minVotes: number;

  brands: string[];
  /** Fragrantica URL prefix per brand ("Creed"). A brand name with two prefixes is two entries. */
  brandSlugs: string[];
  perfumers: string[];
  accords: string[];
  collections: string[];

  /** Fragrantica ids, delta-encoded: id[0], then id[r] - id[r-1]. Ascending. */
  idDelta: number[];
  name: string[];
  /**
   * URL slug tails that slugRule(name) doesn't produce, as [row, tail]. Full slug =
   * `${brandSlugs[brand[r]]}/${tail}`; URL = https://www.fragrantica.com/perfume/<slug>-<id>.html
   */
  slugFix: Array<[number, string]>;
  brand: number[];
  /** 0 = unknown. */
  year: number[];
  /** Index into collections, -1 = none. */
  collection: number[];
  /** Index into GENDER_CODES, -1 = unknown. */
  gender: number[];
  /** Average rating ×100 (0–500). */
  rating: number[];
  /** Rating votes. */
  votes: number[];
  longevity: number[]; // avg 1–5 ×100
  sillage: number[]; // avg 1–4 ×100
  priceValue: number[]; // avg 1–5 ×100 (1 overpriced … 5 great value)
  /** Voters on the aggregates below; 0 = none of them were captured. */
  people: number[];
  /** 5 per row, COMMUNITY_GENDER order, % of gender votes. All 0 = no votes. */
  genderVotes: number[];
  /** 4 per row, SEASON_ORDER, % of season votes. All 0 = no votes. */
  seasons: number[];
  /** % of day/night votes that say day (night = 100 - day); -1 = no votes. */
  day: number[];
  have: number[];
  had: number[];
  want: number[];

  perfN: number[];
  perfId: number[];
  /** Accords, strongest first. */
  accN: number[];
  accId: number[];
  /** Strength 0–100, in steps of SHARE_STEP. */
  accS: number[];
}

export interface ProfileCompositionFile {
  version: 1;
  /** Must equal the core file's row count. */
  size: number;
  /** Note names exactly as Fragrantica spells them ("Agarwood (Oud)"). Never renamed or folded. */
  notes: string[];
  /** `sim*` keeps "reminds me of" links with at least this many up votes… */
  similarMinUp: number;
  /** …and up >= this × down… */
  similarMinRatio: number;
  /** …at most this many per row, most up votes first, and only to rows of this table. */
  similarMax: number;

  /** Notes, strongest first. */
  noteN: number[];
  noteId: number[];
  /** Weight 0–100, exact. All 0 on a row never happens (such perfumes aren't in the table). */
  noteW: number[];
  /** Index into POSITION_CODES. */
  notePos: number[];

  simN: number[];
  /** Row (not id) of the similar perfume. */
  simRow: number[];
  /** Counts >= 1000 are approximate (Fragrantica abbreviates them). */
  simUp: number[];
  simDown: number[];
}

/**
 * Decoded, columnar: typed arrays indexed by row, built for scanning (filters, sorts, taste
 * maths) without allocating an object per perfume. Ragged columns use `xStart` offsets
 * (length size + 1): row r's items are xStart[r] … xStart[r+1]-1.
 */
export interface ProfileTable {
  size: number;
  generated: string;
  source: ProfileSource;
  minVotes: number;
  similarMinUp: number;
  similarMinRatio: number;
  similarMax: number;

  brands: string[];
  brandSlugs: string[];
  perfumers: string[];
  accords: string[];
  notes: string[];
  collections: string[];

  id: Int32Array;
  name: string[];
  slugFix: Map<number, string>;
  brand: Uint16Array;
  year: Uint16Array;
  collection: Int32Array;
  gender: Int8Array;
  rating: Uint16Array;
  votes: Uint32Array;
  longevity: Uint16Array;
  sillage: Uint16Array;
  priceValue: Uint16Array;
  people: Uint32Array;
  genderVotes: Uint8Array; // 5 per row
  seasons: Uint8Array; // 4 per row
  day: Int8Array;
  have: Uint32Array;
  had: Uint32Array;
  want: Uint32Array;

  perfStart: Uint32Array;
  perfId: Uint16Array;
  accStart: Uint32Array;
  accId: Uint16Array;
  accS: Uint8Array;
  noteStart: Uint32Array;
  noteId: Uint16Array;
  noteW: Uint8Array;
  notePos: Uint8Array;
  simStart: Uint32Array;
  simRow: Uint32Array;
  simUp: Uint32Array;
  simDown: Uint32Array;
}

/** What loadProfiles() resolves to. */
export interface Profiles {
  table: ProfileTable;
  /** Fragrantica id → row. */
  byId: Map<number, number>;
}

/** [original note name, weight 0–100, position]. */
export type ProfileNote = [name: string, weight: number, position: NotePosition];
/** [accord name, strength 0–100]. */
export type ProfileAccord = [name: string, strength: number];
/** [Fragrantica id, up votes, down votes] for "smells like". */
export type SimilarLink = [fid: number, up: number, down: number];

/** One row as a plain object, for detail views and small lists. Use the table for scans. */
export interface FragranticaProfile {
  row: number;
  id: number;
  name: string;
  brand: string;
  /** "Creed/Aventus" */
  slug: string;
  url: string;
  year: number | null;
  collection: string | null;
  gender: ProfileGender | null;
  /** 0–5, two decimals; null when no votes. */
  rating: number | null;
  votes: number;
  longevity: number | null;
  sillage: number | null;
  priceValue: number | null;
  people: number;
  /** % shares in COMMUNITY_GENDER order, or null when no votes. */
  communityGender: number[] | null;
  /** % shares in SEASON_ORDER, or null when no votes. */
  seasons: number[] | null;
  /** % day (night = 100 - day), or null when no votes. */
  day: number | null;
  have: number;
  had: number;
  want: number;
  perfumers: string[];
  /** Strongest first. */
  accords: ProfileAccord[];
  /** Strongest first. */
  notes: ProfileNote[];
  /** Most up votes first; every id is in the same table. */
  similar: SimilarLink[];
}
