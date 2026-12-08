// Shared helpers for reading the Fragrantica Kaggle dataset (perfumes.csv, CC BY-NC-SA 4.0), used
// by the table build (scripts/lib/fragrantica-table.ts). Pure: no file system access. The CSV is
// untrusted data: every field is treated as plain text and nothing is evaluated.
// The note-family rules live in src/lib/families.ts (shared with the app).
import type { NotePosition } from '../../src/lib/fragrantica-format';

export const SOURCE = {
  name: 'Fragrantica Perfumes (Kaggle, by Le Decanteur)',
  url: 'https://www.kaggle.com/datasets/ledecanteur/fragrantica-perfumes',
  license: 'CC BY-NC-SA 4.0',
};

export type Position = NotePosition;

export interface Weighted {
  name: string;
  weight: number;
}

export interface NoteHit {
  weight: number;
  position: Position;
}

/**
 * "Name:weight|Name:weight" -> entries. Names may contain ':' so each entry splits on the
 * last one. Throws on an entry without a numeric 0..100 weight.
 */
export function parseWeighted(raw: string): Weighted[] {
  if (!raw.trim()) return [];
  return raw.split('|').map((entry) => {
    const i = entry.lastIndexOf(':');
    const name = entry.slice(0, i).trim();
    const weight = Number(entry.slice(i + 1));
    if (i <= 0 || !name || !/^\d+(\.\d+)?$/.test(entry.slice(i + 1).trim()) || weight > 100) {
      throw new Error(`bad weighted entry: ${JSON.stringify(entry.slice(0, 80))}`);
    }
    return { name, weight };
  });
}

/** Merges the tiers: a note listed twice keeps its highest weight and that position. */
export function mergeNotes(tiers: Array<[Position, Weighted[]]>): Map<string, NoteHit> {
  const out = new Map<string, NoteHit>();
  for (const [position, list] of tiers) {
    for (const { name, weight } of list) {
      const cur = out.get(name);
      if (!cur || weight > cur.weight) out.set(name, { weight, position });
    }
  }
  return out;
}

