// Search over the Fragrantica perfume table: URL state, filters, sorts in both directions.
// Pure apart from per-table caches (WeakMap), so it runs the same in tests, the app and a bench.
// Everything in the table is scraped third-party text: callers render it as plain text only.
import { familiesForTable } from './families';
import { POSITION_CODES, SEASON_ORDER, type NotePosition, type ProfileTable } from './fragrantica-format';
import { fold } from './reference';
import { similarTo, type SimilarHit } from './similar';
import type { Tier } from './types';

export type Season = (typeof SEASON_ORDER)[number];
export type Gender = 'm' | 'f' | 'u';

/** A note or family condition. `ref` is a note's original name, or "~<family id>". */
export interface NoteCond {
  ref: string;
  /** Minimum weight 1–100; 100 = the perfume's most prominent note. */
  min: number;
  pos: Exclude<NotePosition, 'f'> | null;
}
export interface AccordCond {
  accord: string;
  /** Minimum strength 1–100. */
  min: number;
}

export const SCALAR_SORTS = [
  'popularity', 'votes', 'rating', 'year', 'longevity', 'sillage', 'value', 'name',
  'winter', 'spring', 'summer', 'autumn', 'day',
] as const;
export type ScalarSort = (typeof SCALAR_SORTS)[number];
/**
 * A scalar field, "match" (smells-like order), "relevance" (text match), "n:<ref>" (note weight)
 * or "a:<accord>" (accord strength).
 */
export type SortKey = ScalarSort | 'match' | 'relevance' | `n:${string}` | `a:${string}`;
export type Dir = 'asc' | 'desc';

export interface SearchState {
  q: string;
  notes: NoteCond[];
  xNotes: string[];
  accords: AccordCond[];
  xAccords: string[];
  gender: Gender | null;
  lean: Gender | null;
  yearFrom: number | null;
  yearTo: number | null;
  minRating: number | null;
  minVotes: number | null;
  minLongevity: number | null;
  minSillage: number | null;
  minValue: number | null;
  season: Season | null;
  time: 'day' | 'night' | null;
  brands: string[];
  perfumers: string[];
  room: 'ranked' | 'unranked' | null;
  like: number | null;
  /** null = the default for the state (see effectiveSort). */
  sort: SortKey | null;
  dir: Dir | null;
  show: number;
}

export const PAGE = 50;
/** A season counts when it has at least this share of season votes. */
export const SEASON_MIN = 30;
/** Day/night: at least this share of day/night votes. */
export const TIME_MIN = 60;

export const EMPTY_STATE: SearchState = {
  q: '', notes: [], xNotes: [], accords: [], xAccords: [], gender: null, lean: null, yearFrom: null, yearTo: null,
  minRating: null, minVotes: null, minLongevity: null, minSillage: null, minValue: null, season: null, time: null,
  brands: [], perfumers: [], room: null, like: null, sort: null, dir: null, show: PAGE,
};

// ---------------------------------------------------------------------------------------------
// URL
// ---------------------------------------------------------------------------------------------

const GENDERS = ['m', 'f', 'u'] as const;
const POSITIONS = ['t', 'm', 'b'] as const;
const oneOf = <T extends string>(v: string | null, opts: readonly T[]): T | null => (opts as readonly string[]).includes(v ?? '') ? (v as T) : null;
const clampInt = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

function num(v: string | null, lo: number, hi: number, int = false): number | null {
  if (v === null || v.trim() === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) return null;
  return int ? Math.round(n) : Math.round(n * 100) / 100;
}

/** "Agarwood (Oud):70:b" -> { ref, min 70, pos b }. The ref is the rest, so names may hold anything. */
export function parseNoteCond(v: string): NoteCond | null {
  const m = v.match(/^(.+?)(?::(\d{1,3}))?(?::([tmb]))?$/);
  if (!m || !m[1].trim()) return null;
  return { ref: m[1], min: m[2] ? clampInt(Number(m[2]), 1, 100) : 1, pos: (m[3] as NoteCond['pos']) ?? null };
}
export const formatNoteCond = (c: NoteCond) => `${c.ref}${c.min > 1 || c.pos ? `:${c.min}` : ''}${c.pos ? `:${c.pos}` : ''}`;

export function parseAccordCond(v: string): AccordCond | null {
  const m = v.match(/^(.+?)(?::(\d{1,3}))?$/);
  if (!m || !m[1].trim()) return null;
  return { accord: m[1], min: m[2] ? clampInt(Number(m[2]), 1, 100) : 1 };
}
export const formatAccordCond = (c: AccordCond) => `${c.accord}${c.min > 1 ? `:${c.min}` : ''}`;

function isSortKey(v: string | null): v is SortKey {
  if (!v) return false;
  return (SCALAR_SORTS as readonly string[]).includes(v) || v === 'match' || v === 'relevance' || /^[na]:./.test(v);
}

const uniq = <T,>(xs: T[], key: (x: T) => string) => {
  const seen = new Set<string>();
  return xs.filter((x) => !seen.has(key(x)) && !!seen.add(key(x)));
};

/** URL -> state. Unknown or malformed values fall back to defaults; refs are checked later, against the table. */
export function readSearchParams(p: URLSearchParams): SearchState {
  const years = (p.get('y') ?? '').match(/^(\d{4})?-(\d{4})?$/);
  const like = num(p.get('like'), 1, 2 ** 31 - 1, true);
  const sort = p.get('sort');
  return {
    q: (p.get('q') ?? '').slice(0, 120),
    notes: uniq(p.getAll('n').map(parseNoteCond).filter((c): c is NoteCond => !!c), (c) => c.ref).slice(0, 8),
    xNotes: [...new Set(p.getAll('xn').filter(Boolean))].slice(0, 8),
    accords: uniq(p.getAll('a').map(parseAccordCond).filter((c): c is AccordCond => !!c), (c) => c.accord).slice(0, 8),
    xAccords: [...new Set(p.getAll('xa').filter(Boolean))].slice(0, 8),
    gender: oneOf(p.get('g'), GENDERS),
    lean: oneOf(p.get('lean'), GENDERS),
    yearFrom: years?.[1] ? Number(years[1]) : null,
    yearTo: years?.[2] ? Number(years[2]) : null,
    minRating: num(p.get('r'), 0, 5),
    minVotes: num(p.get('v'), 0, 1e7, true),
    minLongevity: num(p.get('lon'), 1, 5),
    minSillage: num(p.get('sil'), 1, 4),
    minValue: num(p.get('val'), 1, 5),
    season: oneOf(p.get('season'), SEASON_ORDER),
    time: oneOf(p.get('time'), ['day', 'night'] as const),
    brands: [...new Set(p.getAll('brand').filter(Boolean))].slice(0, 10),
    perfumers: [...new Set(p.getAll('by').filter(Boolean))].slice(0, 10),
    room: oneOf(p.get('room'), ['ranked', 'unranked'] as const),
    like,
    sort: isSortKey(sort) ? sort : null,
    dir: oneOf(p.get('dir'), ['asc', 'desc'] as const),
    show: clampInt(num(p.get('show'), PAGE, 5000, true) ?? PAGE, PAGE, 5000),
  };
}

/** State -> URL, defaults left out so links stay short. */
export function writeSearchParams(s: SearchState): URLSearchParams {
  const p = new URLSearchParams();
  if (s.like !== null) p.set('like', String(s.like));
  if (s.q.trim()) p.set('q', s.q);
  for (const c of s.notes) p.append('n', formatNoteCond(c));
  for (const x of s.xNotes) p.append('xn', x);
  for (const c of s.accords) p.append('a', formatAccordCond(c));
  for (const x of s.xAccords) p.append('xa', x);
  if (s.gender) p.set('g', s.gender);
  if (s.lean) p.set('lean', s.lean);
  if (s.yearFrom !== null || s.yearTo !== null) p.set('y', `${s.yearFrom ?? ''}-${s.yearTo ?? ''}`);
  if (s.minRating !== null) p.set('r', String(s.minRating));
  if (s.minVotes !== null) p.set('v', String(s.minVotes));
  if (s.minLongevity !== null) p.set('lon', String(s.minLongevity));
  if (s.minSillage !== null) p.set('sil', String(s.minSillage));
  if (s.minValue !== null) p.set('val', String(s.minValue));
  if (s.season) p.set('season', s.season);
  if (s.time) p.set('time', s.time);
  for (const b of s.brands) p.append('brand', b);
  for (const b of s.perfumers) p.append('by', b);
  if (s.room) p.set('room', s.room);
  if (s.sort) p.set('sort', s.sort);
  if (s.dir) p.set('dir', s.dir);
  if (s.show !== PAGE) p.set('show', String(s.show));
  return p;
}

/** Old Notes-tab links (/notes?family=oud&only=…&min=…&g=…&season=…&pos=…&sort=…) as a search. */
export function searchFromNotesParams(old: URLSearchParams): URLSearchParams {
  const s: SearchState = { ...EMPTY_STATE, notes: [] };
  const pos = oneOf(old.get('pos'), POSITIONS);
  const only = old.getAll('only').filter(Boolean);
  const family = old.get('family');
  const note = old.get('note');
  const ref = family ? (only.length === 1 ? only[0] : `~${family}`) : note;
  if (ref) s.notes = [{ ref, min: 1, pos }];
  const min = num(old.get('min'), 0, 1e7, true);
  s.minVotes = old.has('min') ? min : 50; // the Notes tab's default floor
  s.gender = oneOf(old.get('g'), GENDERS);
  s.season = oneOf(old.get('season'), SEASON_ORDER);
  const sort = old.get('sort');
  if (sort === 'votes' || sort === 'rating') s.sort = sort;
  return writeSearchParams(s);
}

// ---------------------------------------------------------------------------------------------
// Table indexes, built lazily once per table
// ---------------------------------------------------------------------------------------------

export { fold };

interface Index {
  t: ProfileTable;
  /** note id -> rows / item positions carrying it (weight > 0). */
  postStart: Uint32Array;
  postRow: Uint32Array;
  postItem: Uint32Array;
  noteIdByName: Map<string, number>;
  accordIdByName: Map<string, number>;
  orders: Map<string, Order>;
  weights: Map<string, Weights>;
  accordStrength: Map<number, Uint8Array>;
}

interface Weights {
  /** 0 = the perfume doesn't carry it (at that position). */
  w: Uint8Array;
  /** Which note matched, for families (note id + 1; 0 = none). */
  via: Uint16Array;
}

/** Rows sorted ascending by key, with missing values after; `key` keeps the group boundaries. */
interface Order {
  rows: Uint32Array;
  key: Float64Array;
  present: number;
}

const indexes = new WeakMap<ProfileTable, Index>();

export function searchIndex(t: ProfileTable): Index {
  let idx = indexes.get(t);
  if (idx) return idx;
  const counts = new Uint32Array(t.notes.length + 1);
  for (let i = 0; i < t.noteId.length; i++) if (t.noteW[i] > 0) counts[t.noteId[i] + 1]++;
  for (let n = 0; n < t.notes.length; n++) counts[n + 1] += counts[n];
  const postStart = counts.slice();
  const fill = counts.slice(0, t.notes.length);
  const postRow = new Uint32Array(postStart[t.notes.length]);
  const postItem = new Uint32Array(postRow.length);
  for (let r = 0; r < t.size; r++) {
    for (let i = t.noteStart[r]; i < t.noteStart[r + 1]; i++) {
      if (t.noteW[i] === 0) continue;
      const at = fill[t.noteId[i]]++;
      postRow[at] = r;
      postItem[at] = i;
    }
  }
  idx = {
    t, postStart, postRow, postItem,
    noteIdByName: new Map(t.notes.map((n, i) => [n, i])),
    accordIdByName: new Map(t.accords.map((a, i) => [a, i])),
    orders: new Map(),
    weights: new Map(),
    accordStrength: new Map(),
  };
  indexes.set(t, idx);
  return idx;
}

interface TextIndex {
  /** Folded name per row. */
  names: string[];
  /** Folded " name brand" per row. */
  hay: string[];
  /** Folded " perfumer perfumer" per row ('' when none). */
  people: string[];
}
const texts = new WeakMap<ProfileTable, TextIndex>();

function textIndex(t: ProfileTable): TextIndex {
  let x = texts.get(t);
  if (!x) {
    const names = t.name.map((n) => fold(n));
    const people = new Array<string>(t.size);
    for (let r = 0; r < t.size; r++) {
      let p = '';
      for (let i = t.perfStart[r]; i < t.perfStart[r + 1]; i++) p += ` ${fold(t.perfumers[t.perfId[i]])}`;
      people[r] = p;
    }
    x = { names, hay: names.map((n, r) => ` ${n} ${fold(t.brands[t.brand[r]])}`), people };
    texts.set(t, x);
  }
  return x;
}

/**
 * How well a row matches typed text, every word required: 0 exact name, 1 name prefix, 2 word
 * starts in the name, 3 word starts in name + brand, 4 substring (or, with `perfumers`, a word
 * only found among the perfumers); -1 no match. Null for an empty query. The one text matcher
 * for the table: Search's text box and Add's "search all of Fragrantica" both use it.
 */
export function textRanker(t: ProfileTable, query: string, perfumers = false): ((row: number) => number) | null {
  const q = fold(query);
  if (!q) return null;
  const tokens = q.split(' ').filter(Boolean);
  const { hay, names, people } = textIndex(t);
  return (r) => {
    const h = hay[r];
    let viaPeople = false;
    for (const tok of tokens) {
      if (h.includes(tok)) continue;
      if (perfumers && people[r].includes(tok)) viaPeople = true;
      else return -1;
    }
    if (viaPeople) return 4;
    const name = names[r];
    if (name === q) return 0;
    if (name.startsWith(q)) return 1;
    const padded = ` ${name}`;
    if (tokens.every((tok) => padded.includes(` ${tok}`))) return 2;
    if (tokens.every((tok) => h.includes(` ${tok}`))) return 3;
    return 4;
  };
}

/** Rows grouped by match tier, best first, most votes first within a tier. */
function rankedByText(t: ProfileTable, rank: (row: number) => number, rows: Iterable<number>): number[] {
  const buckets: number[][] = [[], [], [], [], []];
  for (const r of rows) {
    const tier = rank(r);
    if (tier >= 0) buckets[tier].push(r);
  }
  for (const b of buckets) b.sort((a, c) => t.votes[c] - t.votes[a] || t.id[a] - t.id[c]);
  return buckets.flat();
}

/**
 * Table rows whose name or brand match every word typed, best match first (see textRanker).
 * `skip` leaves rows out (already suggested, already in the room).
 */
export function searchTable(t: ProfileTable, query: string, limit = 8, skip: (row: number) => boolean = () => false): number[] {
  const rank = textRanker(t, query);
  if (!rank) return [];
  const all = Array.from({ length: t.size }, (_, r) => r);
  return rankedByText(t, rank, all).filter((r) => !skip(r)).slice(0, limit);
}

/** What a ref names, or null if the table doesn't know it. */
export function resolveRef(t: ProfileTable, ref: string): { kind: 'family'; id: string; label: string; accord: string | null } | { kind: 'note'; id: number; name: string } | null {
  if (ref.startsWith('~')) {
    const f = familiesForTable(t).byId.get(ref.slice(1));
    return f ? { kind: 'family', id: f.id, label: f.label, accord: f.accord } : null;
  }
  const id = searchIndex(t).noteIdByName.get(ref);
  return id === undefined ? null : { kind: 'note', id, name: ref };
}

/** The accord that measures a ref: a note's own accord ("Rose" -> rose), else its family's. */
export function accordForRef(t: ProfileTable, ref: string): string | null {
  const r = resolveRef(t, ref);
  if (!r) return null;
  if (r.kind === 'family') return r.accord;
  const own = t.accords.find((a) => a.toLowerCase() === r.name.toLowerCase());
  if (own) return own;
  const fams = familiesForTable(t);
  for (const fid of fams.ofNote[r.id]) {
    const acc = fams.byId.get(fid)?.accord;
    if (acc) return acc;
  }
  return null;
}

/** Per-row weight of a note or family (a family takes its strongest member), optionally at one position. */
export function weightsFor(t: ProfileTable, ref: string, pos: NoteCond['pos'] = null): Weights | null {
  const idx = searchIndex(t);
  const key = `${ref}\u0000${pos ?? ''}`;
  const hit = idx.weights.get(key);
  if (hit) return hit;
  const r = resolveRef(t, ref);
  if (!r) return null;
  const ids = r.kind === 'note' ? [r.id] : familiesForTable(t).memberIds.get(r.id)!;
  const posCode = pos ? POSITION_CODES.indexOf(pos) : -1;
  const w = new Uint8Array(t.size);
  const via = new Uint16Array(t.size);
  for (const id of ids) {
    for (let k = idx.postStart[id]; k < idx.postStart[id + 1]; k++) {
      const item = idx.postItem[k];
      if (posCode >= 0 && t.notePos[item] !== posCode) continue;
      const row = idx.postRow[k];
      if (t.noteW[item] > w[row]) {
        w[row] = t.noteW[item];
        via[row] = id + 1;
      }
    }
  }
  const out = { w, via };
  idx.weights.set(key, out);
  return out;
}

/** Per-row strength of an accord (0 = not listed), or null for an unknown accord. */
export function accordStrength(t: ProfileTable, accord: string): Uint8Array | null {
  const idx = searchIndex(t);
  const id = idx.accordIdByName.get(accord);
  if (id === undefined) return null;
  let s = idx.accordStrength.get(id);
  if (!s) {
    s = new Uint8Array(t.size);
    for (let r = 0; r < t.size; r++) {
      for (let i = t.accStart[r]; i < t.accStart[r + 1]; i++) if (t.accId[i] === id) s[r] = Math.max(1, t.accS[i]);
    }
    idx.accordStrength.set(id, s);
  }
  return s;
}

// ---------------------------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------------------------

/** Lean of the community gender vote: -2 (all female) … +2 (all male); NaN when nobody voted. */
export function leanScore(t: ProfileTable, r: number): number {
  const g = t.genderVotes;
  const o = r * 5;
  const total = g[o] + g[o + 1] + g[o + 2] + g[o + 3] + g[o + 4];
  if (!total) return NaN;
  return (-2 * g[o] - g[o + 1] + g[o + 3] + 2 * g[o + 4]) / total;
}
export function leanOf(t: ProfileTable, r: number): Gender | null {
  const s = leanScore(t, r);
  return Number.isNaN(s) ? null : s < -0.5 ? 'f' : s > 0.5 ? 'm' : 'u';
}

const nanIf0 = (v: number) => (v ? v : NaN);

/**
 * Sorting by an average (rating, longevity, sillage, value) counts it as if this many extra
 * voters had given the table's mean: 4.9 from 20 voters no longer tops 4.5 from 5,000. Rows still
 * show the raw average, and filters use it.
 */
export const AVERAGE_PRIOR = 50;

/** Shrunk averages: (avg × n + mean × prior) / (n + prior); NaN where the average is missing. */
function shrunk(t: ProfileTable, col: Uint16Array, count: (r: number) => number): Float64Array {
  let sum = 0;
  let n = 0;
  for (let r = 0; r < t.size; r++) if (col[r]) (sum += col[r], n++);
  const mean = n ? sum / n : 0;
  const k = new Float64Array(t.size);
  for (let r = 0; r < t.size; r++) {
    const c = count(r);
    k[r] = col[r] ? (col[r] * c + mean * AVERAGE_PRIOR) / (c + AVERAGE_PRIOR) : NaN;
  }
  return k;
}

function scalarKey(t: ProfileTable, field: ScalarSort): Float64Array {
  // Longevity, sillage and value votes come from the "people" who voted on them; when the
  // dataset didn't capture that count, the rating votes stand in.
  const voters = (r: number) => t.people[r] || t.votes[r];
  if (field === 'rating') return shrunk(t, t.rating, (r) => t.votes[r]);
  if (field === 'longevity') return shrunk(t, t.longevity, voters);
  if (field === 'sillage') return shrunk(t, t.sillage, voters);
  if (field === 'value') return shrunk(t, t.priceValue, voters);
  const k = new Float64Array(t.size);
  const season = SEASON_ORDER.indexOf(field as Season);
  for (let r = 0; r < t.size; r++) {
    switch (field) {
      case 'popularity': k[r] = t.have[r] + t.had[r] + t.want[r] || NaN; break;
      case 'votes': k[r] = t.votes[r]; break;
      case 'year': k[r] = nanIf0(t.year[r]); break;
      case 'day': k[r] = t.day[r] >= 0 ? t.day[r] : NaN; break;
      case 'name': break; // filled below
      default: {
        const o = r * 4;
        const any = t.seasons[o] + t.seasons[o + 1] + t.seasons[o + 2] + t.seasons[o + 3];
        k[r] = any ? t.seasons[o + season] : NaN;
      }
    }
  }
  if (field === 'name') {
    // Rank by name, then brand; equal names share a rank, so ties fall to the secondary order.
    const coll = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
    const rows = Array.from({ length: t.size }, (_, r) => r);
    rows.sort((a, b) => coll.compare(t.name[a], t.name[b]) || coll.compare(t.brands[t.brand[a]], t.brands[t.brand[b]]));
    let rank = 0;
    rows.forEach((r, i) => {
      if (i > 0) {
        const p = rows[i - 1];
        if (coll.compare(t.name[p], t.name[r]) || coll.compare(t.brands[t.brand[p]], t.brands[t.brand[r]])) rank++;
      }
      k[r] = rank;
    });
  }
  return k;
}

/** Ascending by key, ties by votes desc then id asc; missing (NaN) keys last, by votes. */
function buildOrder(t: ProfileTable, key: Float64Array, only?: ArrayLike<number>): Order {
  const src = only ? Array.from(only) : Array.from({ length: t.size }, (_, r) => r);
  const present: number[] = [];
  const missing: number[] = [];
  for (const r of src) (Number.isNaN(key[r]) ? missing : present).push(r);
  const tie = (a: number, b: number) => t.votes[b] - t.votes[a] || t.id[a] - t.id[b];
  present.sort((a, b) => key[a] - key[b] || tie(a, b));
  missing.sort(tie);
  return { rows: Uint32Array.from([...present, ...missing]), key, present: present.length };
}

/**
 * Walk an order in either direction. Descending reverses the key groups but keeps each group's
 * inner order, so ties stay most-voted first both ways; missing values stay last both ways.
 */
export function walkOrder(o: Order, dir: Dir, visit: (row: number) => boolean | void): void {
  const { rows, key, present } = o;
  if (dir === 'asc') {
    for (let i = 0; i < present; i++) if (visit(rows[i]) === false) return;
  } else {
    let end = present;
    while (end > 0) {
      const k = key[rows[end - 1]];
      let start = end - 1;
      while (start > 0 && key[rows[start - 1]] === k) start--;
      for (let i = start; i < end; i++) if (visit(rows[i]) === false) return;
      end = start;
    }
  }
  for (let i = present; i < rows.length; i++) if (visit(rows[i]) === false) return;
}

/** The cached order for a sort key, or null when the key names nothing in the table. */
export function orderFor(t: ProfileTable, sort: Exclude<SortKey, 'match' | 'relevance'>): Order | null {
  const idx = searchIndex(t);
  const hit = idx.orders.get(sort);
  if (hit) return hit;
  let order: Order | null = null;
  if (sort.startsWith('n:')) {
    const ref = sort.slice(2);
    const ws = weightsFor(t, ref);
    if (!ws) return null;
    // Weight, then the matching accord's strength: the many perfumes tied at 100 split on it.
    const acc = accordForRef(t, ref);
    const s = acc ? accordStrength(t, acc) : null;
    const key = new Float64Array(t.size).fill(NaN);
    const rows: number[] = [];
    for (let r = 0; r < t.size; r++) {
      if (!ws.w[r]) continue;
      key[r] = ws.w[r] * 1000 + (s ? s[r] : 0);
      rows.push(r);
    }
    order = buildOrder(t, key, rows);
  } else if (sort.startsWith('a:')) {
    const s = accordStrength(t, sort.slice(2));
    if (!s) return null;
    const key = new Float64Array(t.size).fill(NaN);
    const rows: number[] = [];
    for (let r = 0; r < t.size; r++) if (s[r]) (key[r] = s[r], rows.push(r));
    order = buildOrder(t, key, rows);
  } else if ((SCALAR_SORTS as readonly string[]).includes(sort)) {
    order = buildOrder(t, scalarKey(t, sort as ScalarSort));
  }
  if (order) idx.orders.set(sort, order);
  return order;
}

export const defaultDir = (sort: SortKey): Dir => (sort === 'name' ? 'asc' : 'desc');

/**
 * The sort a state actually uses: the chosen one, else smells-like order, else the first
 * note/accord's weight, else best text match when something is typed, else popularity.
 */
export function effectiveSort(s: SearchState): { sort: SortKey; dir: Dir } {
  const sort: SortKey =
    s.sort ??
    (s.like !== null ? 'match' : s.notes[0] ? `n:${s.notes[0].ref}` : s.accords[0] ? `a:${s.accords[0].accord}` : s.q.trim() ? 'relevance' : 'popularity');
  return { sort, dir: s.dir ?? defaultDir(sort) };
}

// ---------------------------------------------------------------------------------------------
// Running a search
// ---------------------------------------------------------------------------------------------

export interface SearchContext {
  /** Table rows of bottles someone in the room has ranked (for the room filter). */
  rankedRows?: Set<number> | null;
}

export interface SearchResult {
  /** Matching rows in display order. */
  rows: number[];
  sort: SortKey;
  dir: Dir;
  /** Refs and accords in the state that the table doesn't know (shown, ignored). */
  unknown: string[];
  /** Smells-like hits by row, when `like` is set. */
  similar: Map<number, SimilarHit> | null;
  /** Row of the `like` perfume, or null (unset or unknown id). */
  likeRow: number | null;
}

/** Brand indexes with this name (a brand with two URL prefixes is two entries). */
function brandIds(t: ProfileTable, names: string[]): Set<number> {
  const want = new Set(names);
  const out = new Set<number>();
  t.brands.forEach((b, i) => want.has(b) && out.add(i));
  return out;
}

export function runSearch(t: ProfileTable, byId: Map<number, number>, s: SearchState, ctx: SearchContext = {}): SearchResult {
  const unknown: string[] = [];
  const checks: Array<(r: number) => boolean> = [];

  for (const c of s.notes) {
    const ws = weightsFor(t, c.ref, c.pos);
    if (!ws) unknown.push(c.ref);
    else checks.push((r) => ws.w[r] >= c.min);
  }
  for (const ref of s.xNotes) {
    const ws = weightsFor(t, ref);
    if (!ws) unknown.push(ref);
    else checks.push((r) => ws.w[r] === 0);
  }
  for (const c of s.accords) {
    const st = accordStrength(t, c.accord);
    if (!st) unknown.push(c.accord);
    else checks.push((r) => st[r] >= c.min);
  }
  for (const a of s.xAccords) {
    const st = accordStrength(t, a);
    if (!st) unknown.push(a);
    else checks.push((r) => st[r] === 0);
  }
  if (s.gender) {
    const code = ['m', 'f', 'u'].indexOf(s.gender);
    checks.push((r) => t.gender[r] === code);
  }
  if (s.lean) {
    const lean = s.lean;
    checks.push((r) => leanOf(t, r) === lean);
  }
  if (s.yearFrom !== null || s.yearTo !== null) {
    const lo = s.yearFrom ?? 0;
    const hi = s.yearTo ?? 9999;
    checks.push((r) => t.year[r] > 0 && t.year[r] >= lo && t.year[r] <= hi);
  }
  if (s.minRating !== null) {
    const v = Math.round(s.minRating * 100);
    checks.push((r) => t.rating[r] > 0 && t.rating[r] >= v);
  }
  if (s.minVotes !== null) {
    const v = s.minVotes;
    checks.push((r) => t.votes[r] >= v);
  }
  for (const [col, min] of [[t.longevity, s.minLongevity], [t.sillage, s.minSillage], [t.priceValue, s.minValue]] as const) {
    if (min === null) continue;
    const v = Math.round(min * 100);
    checks.push((r) => col[r] > 0 && col[r] >= v);
  }
  if (s.season) {
    const k = SEASON_ORDER.indexOf(s.season);
    checks.push((r) => t.seasons[r * 4 + k] >= SEASON_MIN);
  }
  if (s.time === 'day') checks.push((r) => t.day[r] >= TIME_MIN);
  if (s.time === 'night') checks.push((r) => t.day[r] >= 0 && 100 - t.day[r] >= TIME_MIN);
  if (s.brands.length) {
    const ids = brandIds(t, s.brands);
    checks.push((r) => ids.has(t.brand[r]));
  }
  if (s.perfumers.length) {
    const ids = new Set(s.perfumers.map((p) => t.perfumers.indexOf(p)).filter((i) => i >= 0));
    checks.push((r) => {
      for (let i = t.perfStart[r]; i < t.perfStart[r + 1]; i++) if (ids.has(t.perfId[i])) return true;
      return false;
    });
  }
  if (s.room && ctx.rankedRows) {
    const ranked = ctx.rankedRows;
    const want = s.room === 'ranked';
    checks.push((r) => ranked.has(r) === want);
  }
  const rank = textRanker(t, s.q, true);
  if (rank) checks.push((r) => rank(r) >= 0);

  const likeRow = s.like !== null ? byId.get(s.like) ?? null : null;
  let similar: Map<number, SimilarHit> | null = null;
  if (s.like !== null) {
    similar = new Map();
    if (likeRow !== null) for (const h of similarTo(t, likeRow)) similar.set(h.row, h);
    const sim = similar;
    checks.unshift((r) => sim.has(r));
  }

  const pass = (r: number) => {
    for (const c of checks) if (!c(r)) return false;
    return true;
  };

  let { sort, dir } = effectiveSort(s);
  const rows: number[] = [];
  if (sort === 'match' && similar) {
    const hits = [...similar.values()];
    if (dir === 'asc') hits.reverse();
    for (const h of hits) if (pass(h.row)) rows.push(h.row);
    return { rows, sort, dir, unknown, similar, likeRow };
  }
  if (sort === 'relevance' && rank) {
    const hits = rankedByText(t, rank, Array.from({ length: t.size }, (_, r) => r));
    if (dir === 'asc') hits.reverse();
    for (const r of hits) if (pass(r)) rows.push(r);
    return { rows, sort, dir, unknown, similar, likeRow };
  }
  let order = sort === 'match' || sort === 'relevance' ? null : orderFor(t, sort);
  if (!order) {
    // An unknown note/accord, or "match" without a perfume: fall back to popularity.
    sort = 'popularity';
    if (!s.dir) dir = 'desc';
    order = orderFor(t, 'popularity')!;
  }
  walkOrder(order, dir, (r) => {
    if (pass(r)) rows.push(r);
  });
  return { rows, sort, dir, unknown, similar, likeRow };
}

// ---------------------------------------------------------------------------------------------
// Suggestions for the "add a note, family or accord" box
// ---------------------------------------------------------------------------------------------

export type Pick =
  | { kind: 'family'; ref: string; label: string; members: string[] }
  | { kind: 'note'; ref: string; label: string; families: string[]; count: number }
  | { kind: 'accord'; accord: string; label: string };

export function suggestPicks(t: ProfileTable, query: string, limit = 10): Pick[] {
  const q = fold(query.trim());
  const fams = familiesForTable(t);
  const scored: Array<[number, Pick]> = [];
  const rank = (label: string) => {
    const f = fold(label);
    if (!q) return 0;
    if (f === q) return 3;
    if (f.startsWith(q)) return 2;
    if (f.split(/[\s()-]+/).some((w) => w.startsWith(q))) return 1;
    return f.includes(q) ? 0.5 : -1;
  };
  for (const f of fams.families) {
    const s = rank(f.label);
    if (s >= 0) scored.push([s + 0.3, { kind: 'family', ref: `~${f.id}`, label: f.label, members: f.members }]);
  }
  t.accords.forEach((a) => {
    const s = rank(a);
    if (s >= 0) scored.push([s + 0.2, { kind: 'accord', accord: a, label: a }]);
  });
  if (q) {
    t.notes.forEach((n, i) => {
      const s = rank(n);
      if (s >= 0 && fams.noteCounts[i] > 0) {
        scored.push([s + Math.min(0.19, fams.noteCounts[i] / 1e5), { kind: 'note', ref: n, label: n, families: fams.ofNote[i], count: fams.noteCounts[i] }]);
      }
    });
  }
  const size = (p: Pick) => (p.kind === 'note' ? p.count : p.kind === 'family' ? p.members.length * 1000 : 500);
  scored.sort((a, b) => b[0] - a[0] || size(b[1]) - size(a[1]) || a[1].label.localeCompare(b[1].label));
  return scored.slice(0, limit).map(([, p]) => p);
}

/** Brands or perfumers matching a query, most perfumes first. */
export function suggestNames(t: ProfileTable, kind: 'brand' | 'perfumer', query: string, exclude: string[] = [], limit = 8): string[] {
  const q = fold(query.trim());
  if (!q) return [];
  const counts = new Map<string, number>();
  if (kind === 'brand') for (let r = 0; r < t.size; r++) counts.set(t.brands[t.brand[r]], (counts.get(t.brands[t.brand[r]]) ?? 0) + 1);
  else for (let i = 0; i < t.perfId.length; i++) counts.set(t.perfumers[t.perfId[i]], (counts.get(t.perfumers[t.perfId[i]]) ?? 0) + 1);
  return [...counts]
    .filter(([n]) => !exclude.includes(n) && fold(n).includes(q))
    .sort((a, b) => Number(fold(b[0]).startsWith(q)) - Number(fold(a[0]).startsWith(q)) || b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([n]) => n);
}

// ---------------------------------------------------------------------------------------------
// Room marks
// ---------------------------------------------------------------------------------------------

export interface RoomMark {
  member: string;
  tier: Tier;
}

const TIER_ORDER: Tier[] = ['S', 'A', 'B', 'C', 'D'];

/**
 * Who in the room ranked each table row, and in which tier. `rowOf` maps a room bottle to its
 * table row (rowForBottle), null when it doesn't resolve.
 */
export function roomMarks<F extends { id: string }>(
  fragrances: F[],
  rankings: Array<{ member_id: string; fragrance_id: string; tier: Tier }>,
  members: Array<{ id: string; display_name: string }>,
  rowOf: (f: F) => number | null,
): Map<number, RoomMark[]> {
  const names = new Map(members.map((m) => [m.id, m.display_name]));
  const rowByBottle = new Map<string, number>();
  for (const f of fragrances) {
    const row = rowOf(f);
    if (row !== null) rowByBottle.set(f.id, row);
  }
  const out = new Map<number, RoomMark[]>();
  for (const r of rankings) {
    const row = rowByBottle.get(r.fragrance_id);
    const member = names.get(r.member_id);
    if (row === undefined || !member) continue;
    const list = out.get(row) ?? [];
    if (!list.some((m) => m.member === member)) list.push({ member, tier: r.tier });
    out.set(row, list);
  }
  for (const list of out.values()) list.sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier) || a.member.localeCompare(b.member));
  return out;
}

/** "https://…" only; anything else (a malformed dataset URL) is dropped. */
export function safeHttpsUrl(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}
