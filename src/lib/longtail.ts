// The Fragrantica "long tail": every perfume in the dataset that the perfume table leaves out
// (fewer than the table's vote floor, or no voted notes), with just enough to find and add it.
// Lazily loaded like the table, only when someone searches for a perfume or opens a ?fid= that
// needs it. No profile: it never feeds taste, smells-like, For you or filtered search.
// Scraped third-party text (CC BY-NC-SA 4.0): render as plain text only.
//
// On disk: public/catalog/longtail-<hash>.json, built by scripts/build-catalog.ts. Columnar,
// rows sorted by Fragrantica id (delta-encoded). Notes, accords and perfumers are stored the way
// a bottle stores them: notes mapped with note-map.ts, accords mapped to the catalog's 21
// (accord-map.ts), supplier companies dropped. Notes are names only, per pyramid position.
import { CONCENTRATION_CODES, type CatalogEntry } from './catalog';
import type { ProfileSource } from './fragrantica-format';
import { LONGTAIL_FILE } from './longtail-manifest';
import { slugRule, splitConcentration, type Bottle } from './profiles';
import { canonicalHouse, fold, looseKey } from './reference';
import { EMPTY_STATE, type SearchState } from './search';

export interface LongTailFile {
  version: 1;
  generated: string;
  source: ProfileSource;
  /** Rows are the dataset's perfumes that are NOT in the table built with this vote floor. */
  tableMinVotes: number;
  /** A brand spelled with two URL prefixes is two entries. */
  brands: string[];
  /** Fragrantica URL prefixes that slugRule(brand) doesn't produce, as [brand index, prefix]. */
  brandSlugFix: Array<[number, string]>;
  /** Note names as bottles store them (lowercased, mapped). */
  notes: string[];
  /** Catalog (Parfumo) accords. */
  accords: string[];
  perfumers: string[];

  idDelta: number[];
  /** Name with the concentration split off (splitConcentration). */
  name: string[];
  /** Index into CONCENTRATION_CODES, -1 = none in the name. */
  conc: number[];
  brand: number[];
  /** 0 = unknown. */
  year: number[];
  /** Index into GENDER_CODES ('m', 'f', 'u'), -1 = unknown. */
  gender: number[];
  votes: number[];
  /** URL slug tails that tailSlugRule() doesn't produce, as [row, tail]. */
  slugFix: Array<[number, string]>;

  /** Notes per row and position: top, heart, base, flat (no pyramid). Stream order: all top, then heart, base, flat. */
  nTop: number[];
  nHeart: number[];
  nBase: number[];
  nFlat: number[];
  noteId: number[];
  accN: number[];
  accId: number[];
  perfN: number[];
  perfId: number[];
}

export interface LongTail {
  size: number;
  generated: string;
  source: ProfileSource;
  tableMinVotes: number;
  brands: string[];
  /** Fragrantica URL prefix per brand entry. */
  brandSlugs: string[];
  notes: string[];
  accords: string[];
  perfumers: string[];
  id: Int32Array;
  name: string[];
  conc: Int8Array;
  brand: Uint16Array;
  year: Uint16Array;
  gender: Int8Array;
  votes: Uint32Array;
  slugFix: Map<number, string>;
  /** noteStart[r*4 + p] … noteStart[r*4 + p + 1] - 1: row r's notes at position p (0 top … 3 flat). */
  noteStart: Uint32Array;
  noteId: Uint16Array;
  accStart: Uint32Array;
  accId: Uint8Array;
  perfStart: Uint32Array;
  perfId: Uint32Array;
  byId: Map<number, number>;
}

/** The words a concentration code stands for, as Fragrantica writes them in names. */
const CONC_WORDS = ['Eau de Toilette', 'Eau de Parfum', 'Parfum', 'Extrait de Parfum'];

/** The slug tail rebuilt from what the file keeps: Fragrantica slugs the full name, concentration included. */
export function tailSlugRule(name: string, conc: number): string {
  return slugRule(conc >= 0 ? `${name} ${CONC_WORDS[conc]}` : name);
}

function starts(counts: number[], size: number): Uint32Array {
  if (counts.length !== size) throw new Error('Long-tail columns disagree');
  const out = new Uint32Array(size + 1);
  for (let r = 0; r < size; r++) out[r + 1] = out[r] + counts[r];
  return out;
}

export function decodeLongTail(f: LongTailFile): LongTail {
  if (f?.version !== 1 || !Array.isArray(f.idDelta)) throw new Error('Unknown long-tail format');
  const size = f.idDelta.length;
  for (const col of [f.name, f.conc, f.brand, f.year, f.gender, f.votes, f.nTop, f.nHeart, f.nBase, f.nFlat]) {
    if (col.length !== size) throw new Error('Long-tail columns disagree');
  }
  const id = new Int32Array(size);
  for (let r = 0, acc = 0; r < size; r++) id[r] = acc += f.idDelta[r];
  // One offset per row and position, in stream order.
  const noteStart = new Uint32Array(size * 4 + 1);
  for (let r = 0, at = 0; r < size; r++) {
    const counts = [f.nTop[r], f.nHeart[r], f.nBase[r], f.nFlat[r]];
    for (let p = 0; p < 4; p++) {
      noteStart[r * 4 + p] = at;
      at += counts[p];
    }
    noteStart[r * 4 + 4] = at;
  }
  if (noteStart[size * 4] !== f.noteId.length) throw new Error('Long-tail columns disagree');
  const byId = new Map<number, number>();
  for (let r = 0; r < size; r++) byId.set(id[r], r);
  return {
    size,
    generated: f.generated,
    source: f.source,
    tableMinVotes: f.tableMinVotes,
    brands: f.brands,
    brandSlugs: (() => {
      const fix = new Map(f.brandSlugFix);
      return f.brands.map((b, i) => fix.get(i) ?? slugRule(b));
    })(),
    notes: f.notes,
    accords: f.accords,
    perfumers: f.perfumers,
    id,
    name: f.name,
    conc: Int8Array.from(f.conc),
    brand: Uint16Array.from(f.brand),
    year: Uint16Array.from(f.year),
    gender: Int8Array.from(f.gender),
    votes: Uint32Array.from(f.votes),
    slugFix: new Map(f.slugFix),
    noteStart,
    noteId: Uint16Array.from(f.noteId),
    accStart: starts(f.accN, size),
    accId: Uint8Array.from(f.accId),
    perfStart: starts(f.perfN, size),
    perfId: Uint32Array.from(f.perfId),
    byId,
  };
}

export function tailUrl(lt: LongTail, row: number): string {
  const tail = lt.slugFix.get(row) ?? tailSlugRule(lt.name[row], lt.conc[row]);
  return `https://www.fragrantica.com/perfume/${lt.brandSlugs[lt.brand[row]]}/${tail}-${lt.id[row]}.html`;
}

/** The brand as Fragrantica spells it. */
export const tailBrand = (lt: LongTail, row: number) => lt.brands[lt.brand[row]];

/** A long-tail row as a catalog-shaped entry, ready for the Add form (applyEntry). */
export function entryFromTail(lt: LongTail, row: number): CatalogEntry {
  const notesAt = (p: number) => {
    const out: string[] = [];
    for (let i = lt.noteStart[row * 4 + p]; i < lt.noteStart[row * 4 + p + 1]; i++) out.push(lt.notes[lt.noteId[i]]);
    return out;
  };
  const accords: string[] = [];
  for (let i = lt.accStart[row]; i < lt.accStart[row + 1]; i++) accords.push(lt.accords[lt.accId[i]]);
  const perfumers: string[] = [];
  for (let i = lt.perfStart[row]; i < lt.perfStart[row + 1]; i++) perfumers.push(lt.perfumers[lt.perfId[i]]);
  const flat = notesAt(3);
  return {
    name: lt.name[row],
    brand: canonicalHouse(tailBrand(lt, row)),
    year: lt.year[row] || null,
    concentration: CONCENTRATION_CODES[lt.conc[row]] ?? null,
    pop: 0,
    accords,
    top: notesAt(0),
    heart: notesAt(1),
    base: notesAt(2),
    perfumers,
    ...(flat.length ? { flat } : {}),
    fid: lt.id[row],
    source: 'fragrantica',
  };
}

// ---- text search ----------------------------------------------------------------------------

interface TailText {
  names: string[];
  hay: string[];
}
const texts = new WeakMap<LongTail, TailText>();

function textOf(lt: LongTail): TailText {
  let x = texts.get(lt);
  if (!x) {
    const brandFold = lt.brands.map((b) => fold(b));
    const names = lt.name.map((n) => fold(n));
    x = { names, hay: names.map((n, r) => ` ${n} ${brandFold[lt.brand[r]]}`) };
    texts.set(lt, x);
  }
  return x;
}

/**
 * The table's text tiers (search.ts textRanker), for long-tail rows: 0 exact name, 1 name prefix,
 * 2 word starts in the name, 3 word starts in name + brand, 4 substring; -1 no match.
 */
export function tailRanker(lt: LongTail, query: string): ((row: number) => number) | null {
  const q = fold(query);
  if (!q) return null;
  const tokens = q.split(' ').filter(Boolean);
  const { hay, names } = textOf(lt);
  return (r) => {
    const h = hay[r];
    for (const tok of tokens) if (!h.includes(tok)) return -1;
    const name = names[r];
    if (name === q) return 0;
    if (name.startsWith(q)) return 1;
    const padded = ` ${name}`;
    if (tokens.every((tok) => padded.includes(` ${tok}`))) return 2;
    if (tokens.every((tok) => h.includes(` ${tok}`))) return 3;
    return 4;
  };
}

export interface TailHit {
  row: number;
  tier: number;
}

/** Long-tail rows matching every word typed: best tier first, then most votes, then lowest id. */
export function searchTail(lt: LongTail, query: string, limit = 8, skip: (row: number) => boolean = () => false): TailHit[] {
  const rank = tailRanker(lt, query);
  if (!rank) return [];
  const hits: TailHit[] = [];
  for (let r = 0; r < lt.size; r++) {
    const tier = rank(r);
    if (tier >= 0) hits.push({ row: r, tier });
  }
  hits.sort((a, b) => a.tier - b.tier || lt.votes[b.row] - lt.votes[a.row] || lt.id[a.row] - lt.id[b.row]);
  const out: TailHit[] = [];
  for (const h of hits) {
    if (skip(h.row)) continue;
    out.push(h);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Whether the Search tab may list long-tail rows for this state: a plain text search, best match
 * first. Any note, accord or other filter, smells-like, or another sort, and they stay out: the
 * long tail has no votes, weights or ratings to filter or sort by.
 */
export function tailFitsSearch(s: SearchState): boolean {
  if (!s.q.trim()) return false;
  if ((s.sort !== null && s.sort !== 'relevance') || s.dir === 'asc') return false;
  const { q: _q, sort: _s, dir: _d, show: _show, ...rest } = s;
  const { q: _q2, sort: _s2, dir: _d2, show: _show2, ...empty } = EMPTY_STATE;
  return (Object.keys(empty) as Array<keyof typeof empty>).every((k) => {
    const v = rest[k];
    return Array.isArray(v) ? v.length === 0 : v === empty[k];
  });
}

/** Every long-tail row for a Search-tab state (tailFitsSearch), in searchTail's order; [] otherwise. */
export function tailRowsForSearch(lt: LongTail, s: SearchState): number[] {
  return tailFitsSearch(s) ? searchTail(lt, s.q, Infinity).map((h) => h.row) : [];
}

// ---- bottles --------------------------------------------------------------------------------

const keyIndexes = new WeakMap<LongTail, Map<string, number[]>>();

/** Long-tail rows by looseKey(name, house), built on first use. */
export function tailByKey(lt: LongTail): Map<string, number[]> {
  let idx = keyIndexes.get(lt);
  if (!idx) {
    idx = new Map();
    for (let r = 0; r < lt.size; r++) {
      const k = looseKey(lt.name[r], lt.brands[lt.brand[r]]);
      const list = idx.get(k);
      if (list) list.push(r);
      else idx.set(k, [r]);
    }
    keyIndexes.set(lt, idx);
  }
  return idx;
}

/**
 * A room bottle's long-tail row, or null: same name and house, then concentration, then year
 * must single out one row (rowForBottle's rule for the table). A name that still carries its
 * concentration ("Oud Eau de Parfum") is split the same way first.
 */
export function tailRowForBottle(lt: LongTail, bottle: Bottle): number | null {
  const split = splitConcentration(bottle.name);
  const concentration = bottle.concentration ?? split.concentration;
  let rows = tailByKey(lt).get(looseKey(split.name, bottle.house)) ?? [];
  if (rows.length > 1 && concentration) {
    const code = CONCENTRATION_CODES.indexOf(concentration);
    const same = rows.filter((r) => lt.conc[r] === code);
    if (same.length) rows = same;
  }
  if (rows.length > 1 && bottle.release_year) rows = rows.filter((r) => lt.year[r] === bottle.release_year);
  return rows.length === 1 ? rows[0] : null;
}

// ---- loading --------------------------------------------------------------------------------

let pending: Promise<LongTail> | null = null;
let ready: LongTail | null = null;

/** Fetch once and share. A failure isn't cached. Rejects while no file is built. */
export function loadLongTail(fetcher: typeof fetch = fetch, file: string | null = LONGTAIL_FILE): Promise<LongTail> {
  pending ??= (file
    ? fetcher(`/catalog/${file}`).then((res) => {
        if (!res.ok) throw new Error(`Long-tail request failed (${res.status})`);
        return res.json() as Promise<LongTailFile>;
      })
    : Promise.reject(new Error('No long-tail file built yet')))
    .then((f) => (ready = decodeLongTail(f)))
    .catch((err) => {
      pending = null;
      throw err;
    });
  return pending;
}

export const peekLongTail = () => ready;

/** Test hook. */
export function resetLongTail() {
  pending = null;
  ready = null;
}
