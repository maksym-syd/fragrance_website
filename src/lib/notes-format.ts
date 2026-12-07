// On-disk format of the note-prominence index built by scripts/build-notes.ts from the
// Fragrantica Kaggle dataset (CC BY-NC-SA 4.0). Files live in public/notes/.

/** public/notes/index-<hash>.json */
export interface NotesIndex {
  version: 1;
  /** Source dataset date, e.g. "2026-09-20". */
  generated: string;
  source: { name: string; url: string; license: string };
  /** Perfumes with fewer votes than this are not in any file. */
  minVotes: number;
  /** Every individual note name, exactly as Fragrantica spells it. Never renamed. */
  notes: NoteRef[];
  /** Groups of related note names (e.g. Oud = Oud + Agarwood (Oud) + Cambodian Oud ...). */
  families: FamilyRef[];
}

export interface NoteRef {
  name: string;
  /** Path relative to public/notes/, e.g. "n/agarwood-oud-1a2b3c.json". */
  file: string;
  /** Perfumes in the file. */
  count: number;
  /** Ids of the families this note belongs to (may be empty or several). */
  families: string[];
  /**
   * The accord this note file's accord column measures: the note's own accord ("Rose" -> rose),
   * else its family's ("Cambodian Oud" -> oud), else null (the column is then all 0).
   * Optional: older indexes don't have it.
   */
  accord?: string | null;
}

export interface FamilyRef {
  id: string; // "oud"
  label: string; // "Oud"
  /** Original note names in this family, most common first. */
  members: string[];
  /** Accord with the same meaning, if one exists (e.g. "oud"), else null. */
  accord: string | null;
  file: string; // "f/oud-1a2b3c.json"
  count: number;
}

/**
 * A note file or family file. Rows are CHOSEN (up to the cap) by weight desc, then votes desc,
 * then id asc, so the most-voted perfumes survive the many ties at weight 100. They're WRITTEN in
 * display order: weight desc, then accord strength desc, then votes desc, then id asc.
 */
export interface NoteFile {
  /** Columns of each row, in this order. */
  rows: NoteRow[];
}

/**
 * [id, name, brand, year (0 = unknown), gender ("m" | "f" | "u"), rating (0-5, 2 decimals),
 *  votes, weight (0-100), matched note name (for families: which member matched; for a note
 *  file: that note), position ("t" top | "m" heart | "b" base | "f" flat),
 *  accord strength (0-100, the family's/note's matching accord, 0 if none),
 *  seasons [winter, spring, summer, autumn] as % of season votes (ints, 0s if no votes)]
 * Fragrantica URL = https://www.fragrantica.com/perfume/<slug>-<id>.html — so also:
 * slug (e.g. "Creed/Aventus") as the last column.
 */
export type NoteRow = [
  id: number,
  name: string,
  brand: string,
  year: number,
  gender: 'm' | 'f' | 'u',
  rating: number,
  votes: number,
  weight: number,
  matched: string,
  position: 't' | 'm' | 'b' | 'f',
  accord: number,
  seasons: [number, number, number, number],
  slug: string,
];
