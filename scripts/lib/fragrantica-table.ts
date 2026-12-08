// Builds the Fragrantica perfume table (src/lib/fragrantica-format.ts) from the Kaggle dataset
// (perfumes.csv + perfumes.jsonl, CC BY-NC-SA 4.0). Pure apart from readSimilar(), which streams
// the 0.5 GB JSONL. The dataset is untrusted: every field is validated, text is plain text with
// control characters removed, and rows that don't fit are counted and skipped.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { SHARE_STEP, type ProfileCompositionFile, type ProfileCoreFile } from '../../src/lib/fragrantica-format';
import { slugRule } from '../../src/lib/profiles';
import { mergeNotes, parseWeighted, SOURCE, type Position } from './fragrantica';
import type { LinkTarget } from './link';
import { parseCsv } from './parfumo';

export interface TableRow {
  id: number;
  slug: string;
  name: string;
  brand: string;
  year: number;
  collection: string;
  /** 0 male, 1 female, 2 unisex, -1 unknown (GENDER_CODES). */
  gender: number;
  rating: number; // ×100
  votes: number;
  longevity: number; // ×100
  sillage: number; // ×100
  priceValue: number; // ×100
  people: number;
  genderVotes: number[]; // 5 raw counts, COMMUNITY_GENDER order
  seasons: number[]; // 4 raw counts
  day: number;
  night: number;
  have: number;
  had: number;
  want: number;
  perfumers: string[];
  /** [lowercased name, strength], strongest first. */
  accords: Array<[string, number]>;
  /** [name as Fragrantica spells it, weight, position index], strongest first. */
  notes: Array<[string, number, number]>;
}

export interface TableStats {
  rows: number;
  malformed: number;
  badSlug: number;
  belowVotes: number;
  unvoted: number;
  kept: number;
}

const REQUIRED = [
  'id', 'slug', 'name', 'brand', 'year', 'collection', 'gender', 'rating_avg', 'vote_count', 'longevity_avg', 'sillage_avg',
  'price_value_avg', 'have', 'had', 'want', 'perceived_female', 'perceived_female_leaning', 'perceived_unisex',
  'perceived_male_leaning', 'perceived_male', 'winter', 'spring', 'summer', 'autumn', 'day', 'night', 'people',
  'accords', 'notes_top', 'notes_middle', 'notes_base', 'notes_flat', 'perfumers',
] as const;

const POS: Position[] = ['t', 'm', 'b', 'f'];
export const GENDER: Record<string, number> = { male: 0, female: 1, unisex: 2 };
/** Plain text: no control or format characters, single spaces. */
export const cleanText = (s: string) => s.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();
/** "Brand/Name": two non-empty parts, nothing that could break out of a URL path. */
export const SAFE_SLUG = /^[^\s/?#\\"'<>`]+\/[^\s/?#\\"'<>`]+$/;
export const MAX_TEXT = 200;

const count = (s: string) => {
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
};
const scaled = (s: string, max: number) => {
  const n = Number(s);
  return s.trim() && Number.isFinite(n) && n > 0 ? Math.round(Math.min(n, max) * 100) : 0;
};

/**
 * Table rows (>= minVotes votes and a voted note) plus a link target for EVERY readable row, so
 * catalog entries can link to low-vote pages too (the right page beats a popular wrong one).
 */
export function readTableRows(csv: string | string[][], minVotes: number): { rows: TableRow[]; targets: LinkTarget[]; stats: TableStats } {
  // Text, or the CSV already parsed (the build parses it once for the table and the long tail).
  const [header, ...raw] = typeof csv === 'string' ? parseCsv(csv) : csv;
  const col = new Map(header.map((h, i) => [h.trim(), i]));
  for (const c of REQUIRED) if (!col.has(c)) throw new Error(`perfumes.csv is missing the "${c}" column`);
  const stats: TableStats = { rows: 0, malformed: 0, badSlug: 0, belowVotes: 0, unvoted: 0, kept: 0 };
  const rows: TableRow[] = [];
  const targets: LinkTarget[] = [];
  const seen = new Set<number>();
  for (const r of raw) {
    if (r.length === 1 && r[0] === '') continue;
    stats.rows++;
    const get = (c: string) => r[col.get(c)!] ?? '';
    try {
      if (r.length !== header.length) throw new Error('column count');
      const id = Number(get('id'));
      if (!Number.isInteger(id) || id <= 0 || seen.has(id)) throw new Error('id');
      const votes = count(get('vote_count'));
      const name = cleanText(get('name'));
      const brand = cleanText(get('brand'));
      if (!name || !brand || name.length > MAX_TEXT || brand.length > MAX_TEXT) throw new Error('name');
      const year = count(get('year'));
      const slug = get('slug').trim();
      if (!SAFE_SLUG.test(slug) || slug.length > 2 * MAX_TEXT) { stats.badSlug++; continue; }
      seen.add(id);
      targets.push({ id, name, brand, year: year >= 1700 && year <= 2100 ? year : null, votes });
      if (votes < minVotes) { stats.belowVotes++; continue; }
      const merged = mergeNotes([
        ['t', parseWeighted(get('notes_top'))],
        ['m', parseWeighted(get('notes_middle'))],
        ['b', parseWeighted(get('notes_base'))],
        ['f', parseWeighted(get('notes_flat'))],
      ]);
      const notes = [...merged.entries()]
        .map(([n, h]): [string, number, number] => [cleanText(n), Math.round(h.weight), POS.indexOf(h.position)])
        .filter(([n]) => n && n.length <= MAX_TEXT);
      if (!notes.some(([, w]) => w > 0)) { stats.unvoted++; continue; }
      notes.sort((a, b) => b[1] - a[1] || a[2] - b[2] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      const accords = new Map<string, number>();
      for (const a of parseWeighted(get('accords'))) {
        const n = cleanText(a.name).toLowerCase();
        if (n && n.length <= MAX_TEXT) accords.set(n, Math.max(accords.get(n) ?? 0, Math.round(a.weight)));
      }
      rows.push({
        id,
        slug,
        name,
        brand,
        year: year >= 1700 && year <= 2100 ? year : 0,
        collection: cleanText(get('collection')).slice(0, MAX_TEXT),
        gender: GENDER[get('gender').trim()] ?? -1,
        rating: scaled(get('rating_avg'), 5),
        votes,
        longevity: scaled(get('longevity_avg'), 5),
        sillage: scaled(get('sillage_avg'), 4),
        priceValue: scaled(get('price_value_avg'), 5),
        people: count(get('people')),
        genderVotes: ['perceived_female', 'perceived_female_leaning', 'perceived_unisex', 'perceived_male_leaning', 'perceived_male'].map((c) => count(get(c))),
        seasons: ['winter', 'spring', 'summer', 'autumn'].map((c) => count(get(c))),
        day: count(get('day')),
        night: count(get('night')),
        have: count(get('have')),
        had: count(get('had')),
        want: count(get('want')),
        perfumers: [...new Set(get('perfumers').split('|').map(cleanText).filter((p) => p && p.length <= MAX_TEXT))],
        accords: [...accords.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)),
        notes,
      });
    } catch {
      stats.malformed++;
    }
  }
  rows.sort((a, b) => a.id - b.id);
  stats.kept = rows.length;
  targets.sort((a, b) => a.id - b.id);
  return { rows, targets, stats };
}

export interface SimilarOptions {
  minUp: number;
  minRatio: number;
  max: number;
}
export const SIMILAR_DEFAULTS: SimilarOptions = { minUp: 5, minRatio: 1, max: 10 };

/**
 * "Reminds me of" links from perfumes.jsonl for ids in `keep`, to ids in `keep`, filtered and
 * capped. Only lines whose id is wanted are parsed. Streams: the file is too big for one string.
 */
export async function readSimilar(jsonlPath: string, keep: Set<number>, opts: SimilarOptions = SIMILAR_DEFAULTS) {
  const out = new Map<number, Array<[number, number, number]>>();
  const lines = createInterface({ input: createReadStream(jsonlPath, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of lines) {
    const m = /^\{\s*"id"\s*:\s*(\d+)/.exec(line);
    if (!m || !keep.has(Number(m[1]))) continue;
    let d: { id?: unknown; similar?: { reminds_me_of?: unknown } };
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    if (d.id !== Number(m[1]) || !Array.isArray(d.similar?.reminds_me_of)) continue;
    const links: Array<[number, number, number]> = [];
    for (const x of d.similar.reminds_me_of as Array<Record<string, unknown>>) {
      const id = x?.id, up = x?.up_votes ?? 0, down = x?.down_votes ?? 0;
      if (!Number.isInteger(id) || !Number.isInteger(up) || !Number.isInteger(down)) continue;
      const [i, u, dn] = [id as number, up as number, down as number];
      if (i === d.id || !keep.has(i) || u < opts.minUp || u < opts.minRatio * dn || dn < 0) continue;
      if (!links.some((l) => l[0] === i)) links.push([i, u, dn]);
    }
    links.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    if (links.length) out.set(d.id as number, links.slice(0, opts.max));
  }
  return out;
}

/** Most frequent first, ties by code point: small numbers for common values, stable output. */
function dictionary<T>(values: T[], key: (v: T) => string): { list: T[]; index: Map<string, number> } {
  const counts = new Map<string, { v: T; n: number }>();
  for (const v of values) {
    const k = key(v);
    const c = counts.get(k);
    if (c) c.n++;
    else counts.set(k, { v, n: 1 });
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return { list: sorted.map(([, c]) => c.v), index: new Map(sorted.map(([k], i) => [k, i])) };
}

const share = (n: number, total: number) => (total ? Math.round((100 * n) / total / SHARE_STEP) * SHARE_STEP : 0);

export interface EncodeOptions {
  generated: string;
  minVotes: number;
  similar: SimilarOptions;
}

export function encodeTable(rows: TableRow[], similar: Map<number, Array<[number, number, number]>>, opts: EncodeOptions) {
  const rowOf = new Map(rows.map((r, i) => [r.id, i]));
  const prefix = (r: TableRow) => r.slug.slice(0, r.slug.indexOf('/'));
  const tail = (r: TableRow) => r.slug.slice(r.slug.indexOf('/') + 1);
  const brands = dictionary(rows.map((r) => [r.brand, prefix(r)] as const), ([b, p]) => `${b}\u0000${p}`);
  const perfumers = dictionary(rows.flatMap((r) => r.perfumers), (v) => v);
  const accords = dictionary(rows.flatMap((r) => r.accords.map(([a]) => a)), (v) => v);
  const notes = dictionary(rows.flatMap((r) => r.notes.map(([n]) => n)), (v) => v);
  const collections = dictionary(rows.map((r) => r.collection).filter(Boolean), (v) => v);
  const sims = rows.map((r) => (similar.get(r.id) ?? []).filter(([id]) => rowOf.has(id)));
  const core: ProfileCoreFile = {
    version: 1,
    generated: opts.generated,
    source: SOURCE,
    minVotes: opts.minVotes,
    brands: brands.list.map(([b]) => b),
    brandSlugs: brands.list.map(([, p]) => p),
    perfumers: perfumers.list,
    accords: accords.list,
    collections: collections.list,
    idDelta: rows.map((r, i) => (i ? r.id - rows[i - 1].id : r.id)),
    name: rows.map((r) => r.name),
    slugFix: rows.flatMap((r, i): Array<[number, string]> => (slugRule(r.name) === tail(r) ? [] : [[i, tail(r)]])),
    brand: rows.map((r) => brands.index.get(`${r.brand}\u0000${prefix(r)}`)!),
    year: rows.map((r) => r.year),
    collection: rows.map((r) => (r.collection ? collections.index.get(r.collection)! : -1)),
    gender: rows.map((r) => r.gender),
    rating: rows.map((r) => r.rating),
    votes: rows.map((r) => r.votes),
    longevity: rows.map((r) => r.longevity),
    sillage: rows.map((r) => r.sillage),
    priceValue: rows.map((r) => r.priceValue),
    people: rows.map((r) => r.people),
    genderVotes: rows.flatMap((r) => {
      const t = r.genderVotes.reduce((a, b) => a + b, 0);
      return r.genderVotes.map((v) => share(v, t));
    }),
    seasons: rows.flatMap((r) => {
      const t = r.seasons.reduce((a, b) => a + b, 0);
      return r.seasons.map((v) => share(v, t));
    }),
    day: rows.map((r) => (r.day + r.night ? share(r.day, r.day + r.night) : -1)),
    have: rows.map((r) => r.have),
    had: rows.map((r) => r.had),
    want: rows.map((r) => r.want),
    perfN: rows.map((r) => r.perfumers.length),
    perfId: rows.flatMap((r) => r.perfumers.map((p) => perfumers.index.get(p)!)),
    accN: rows.map((r) => r.accords.length),
    accId: rows.flatMap((r) => r.accords.map(([a]) => accords.index.get(a)!)),
    accS: rows.flatMap((r) => r.accords.map(([, s]) => Math.round(s / SHARE_STEP) * SHARE_STEP)),
  };
  const comp: ProfileCompositionFile = {
    version: 1,
    size: rows.length,
    notes: notes.list,
    similarMinUp: opts.similar.minUp,
    similarMinRatio: opts.similar.minRatio,
    similarMax: opts.similar.max,
    noteN: rows.map((r) => r.notes.length),
    noteId: rows.flatMap((r) => r.notes.map(([n]) => notes.index.get(n)!)),
    noteW: rows.flatMap((r) => r.notes.map(([, w]) => w)),
    notePos: rows.flatMap((r) => r.notes.map(([, , p]) => p)),
    simN: sims.map((s) => s.length),
    simRow: sims.flatMap((s) => s.map(([id]) => rowOf.get(id)!)),
    simUp: sims.flatMap((s) => s.map(([, u]) => u)),
    simDown: sims.flatMap((s) => s.map(([, , d]) => d)),
  };
  return { core, comp };
}
