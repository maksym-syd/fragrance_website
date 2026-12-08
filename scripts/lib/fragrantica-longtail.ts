// Builds the Fragrantica long tail (src/lib/longtail.ts): every readable perfume in perfumes.csv
// that the table leaves out, with name, house, year, gender, votes, notes by position (names
// only), accords and perfumers, stored the way a bottle stores them. Pure. The CSV is untrusted:
// fields are validated as for the table (fragrantica-table.ts) and bad rows are counted and skipped.
import { toParfumoAccords } from '../../src/lib/accord-map';
import { CONCENTRATION_CODES } from '../../src/lib/catalog';
import type { LongTailFile } from '../../src/lib/longtail';
import { tailSlugRule } from '../../src/lib/longtail';
import { toParfumoNotes } from '../../src/lib/note-map';
import { slugRule, splitConcentration } from '../../src/lib/profiles';
import { mergeNotes, parseWeighted, SOURCE, type Position } from './fragrantica';
import { cleanText, GENDER, MAX_TEXT, SAFE_SLUG } from './fragrantica-table';
import { isCompany, NON_FRAGRANCE_NAME } from './parfumo';

export interface TailRow {
  id: number;
  /** Concentration split off (splitConcentration). */
  name: string;
  /** Index into CONCENTRATION_CODES, -1 = none. */
  conc: number;
  brand: string;
  slugPrefix: string;
  slugTail: string;
  year: number;
  gender: number;
  votes: number;
  /** Bottle-style notes per position: top, heart, base, flat. */
  notes: [string[], string[], string[], string[]];
  accords: string[];
  perfumers: string[];
}

export interface TailStats {
  candidates: number;
  malformed: number;
  badSlug: number;
  notFragrance: number;
  /** No notes and no year: too little to be useful as a bottle. */
  empty: number;
  kept: number;
  withNotes: number;
  withYear: number;
}

const POSITIONS: Position[] = ['t', 'm', 'b', 'f'];
const count = (s: string) => {
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
};

/**
 * Every readable CSV row whose id is not in `tableIds`, minus products that aren't perfume (the
 * catalog's NON_FRAGRANCE_NAME rule: body and hair mists, aftershaves, deodorants…) and rows with
 * neither notes nor a year.
 */
export function readLongTail(csv: string[][], tableIds: Set<number>): { rows: TailRow[]; stats: TailStats } {
  const [header, ...raw] = csv;
  const col = new Map(header.map((h, i) => [h.trim(), i]));
  for (const c of ['id', 'slug', 'name', 'brand', 'year', 'gender', 'vote_count', 'accords', 'notes_top', 'notes_middle', 'notes_base', 'notes_flat', 'perfumers']) {
    if (!col.has(c)) throw new Error(`perfumes.csv is missing the "${c}" column`);
  }
  const stats: TailStats = { candidates: 0, malformed: 0, badSlug: 0, notFragrance: 0, empty: 0, kept: 0, withNotes: 0, withYear: 0 };
  const rows: TailRow[] = [];
  const seen = new Set<number>();
  for (const r of raw) {
    if (r.length === 1 && r[0] === '') continue;
    const get = (c: string) => r[col.get(c)!] ?? '';
    const id = Number(get('id'));
    if (tableIds.has(id)) continue;
    stats.candidates++;
    try {
      if (r.length !== header.length) throw new Error('column count');
      if (!Number.isInteger(id) || id <= 0 || seen.has(id)) throw new Error('id');
      const fullName = cleanText(get('name'));
      const brand = cleanText(get('brand'));
      if (!fullName || !brand || fullName.length > MAX_TEXT || brand.length > MAX_TEXT) throw new Error('name');
      const slug = get('slug').trim();
      if (!SAFE_SLUG.test(slug) || slug.length > 2 * MAX_TEXT) { stats.badSlug++; continue; }
      seen.add(id);
      if (NON_FRAGRANCE_NAME.test(fullName)) { stats.notFragrance++; continue; }
      const merged = mergeNotes(POSITIONS.map((p, i) => [p, parseWeighted(get(['notes_top', 'notes_middle', 'notes_base', 'notes_flat'][i]))]));
      // Names only: weights are meaningless this far down the tail. The CSV's order is kept.
      const at: [string[], string[], string[], string[]] = [[], [], [], []];
      for (const [n, h] of merged) {
        const name = cleanText(n);
        if (name && name.length <= MAX_TEXT) at[POSITIONS.indexOf(h.position)].push(name);
      }
      const notes = at.map(toParfumoNotes) as TailRow['notes'];
      const accords = parseWeighted(get('accords'))
        .map((a) => ({ name: cleanText(a.name).toLowerCase(), weight: a.weight }))
        .filter((a) => a.name && a.name.length <= MAX_TEXT)
        .sort((a, b) => b.weight - a.weight || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      const rawYear = count(get('year'));
      const year = rawYear >= 1700 && rawYear <= 2100 ? rawYear : 0;
      if (!year && notes.every((n) => !n.length)) { stats.empty++; continue; }
      const { name, concentration } = splitConcentration(fullName);
      const cut = slug.indexOf('/');
      rows.push({
        id,
        name,
        conc: concentration ? CONCENTRATION_CODES.indexOf(concentration) : -1,
        brand,
        slugPrefix: slug.slice(0, cut),
        slugTail: slug.slice(cut + 1),
        year,
        gender: GENDER[get('gender').trim()] ?? -1,
        votes: count(get('vote_count')),
        notes,
        accords: toParfumoAccords(accords.map((a) => a.name)),
        perfumers: [...new Set(get('perfumers').split('|').map(cleanText).filter((p) => p && p.length <= MAX_TEXT && !isCompany(p)))],
      });
    } catch {
      stats.malformed++;
    }
  }
  rows.sort((a, b) => a.id - b.id);
  stats.kept = rows.length;
  stats.withNotes = rows.filter((r) => r.notes.some((n) => n.length)).length;
  stats.withYear = rows.filter((r) => r.year).length;
  return { rows, stats };
}

/** Most frequent first, ties by code point. */
function dictionary(values: string[]): { list: string[]; index: Map<string, number> } {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  const list = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([v]) => v);
  return { list, index: new Map(list.map((v, i) => [v, i])) };
}

export function encodeLongTail(rows: TailRow[], opts: { generated: string; tableMinVotes: number }): LongTailFile {
  const brandKey = (r: TailRow) => `${r.brand}\u0000${r.slugPrefix}`;
  const brands = dictionary(rows.map(brandKey));
  const notes = dictionary(rows.flatMap((r) => r.notes.flat()));
  const accords = dictionary(rows.flatMap((r) => r.accords));
  const perfumers = dictionary(rows.flatMap((r) => r.perfumers));
  return {
    version: 1,
    generated: opts.generated,
    source: SOURCE,
    tableMinVotes: opts.tableMinVotes,
    brands: brands.list.map((k) => k.split('\u0000')[0]),
    brandSlugFix: brands.list.flatMap((k, i): Array<[number, string]> => {
      const [brand, prefix] = k.split('\u0000');
      return slugRule(brand) === prefix ? [] : [[i, prefix]];
    }),
    notes: notes.list,
    accords: accords.list,
    perfumers: perfumers.list,
    idDelta: rows.map((r, i) => (i ? r.id - rows[i - 1].id : r.id)),
    name: rows.map((r) => r.name),
    conc: rows.map((r) => r.conc),
    brand: rows.map((r) => brands.index.get(brandKey(r))!),
    year: rows.map((r) => r.year),
    gender: rows.map((r) => r.gender),
    votes: rows.map((r) => r.votes),
    slugFix: rows.flatMap((r, i): Array<[number, string]> => (tailSlugRule(r.name, r.conc) === r.slugTail ? [] : [[i, r.slugTail]])),
    nTop: rows.map((r) => r.notes[0].length),
    nHeart: rows.map((r) => r.notes[1].length),
    nBase: rows.map((r) => r.notes[2].length),
    nFlat: rows.map((r) => r.notes[3].length),
    noteId: rows.flatMap((r) => r.notes.flat().map((n) => notes.index.get(n)!)),
    accN: rows.map((r) => r.accords.length),
    accId: rows.flatMap((r) => r.accords.map((a) => accords.index.get(a)!)),
    perfN: rows.map((r) => r.perfumers.length),
    perfId: rows.flatMap((r) => r.perfumers.map((p) => perfumers.index.get(p)!)),
  };
}
