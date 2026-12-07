// Note prominence search: lazy loader plus pure search/filter/sort. Data files are fetched at
// runtime from public/notes/ (see scripts/build-notes.ts), so none of it lands in the JS bundle.
// Everything in them comes from a scraped third-party dataset: render as plain text only.
import type { FamilyRef, NoteFile, NoteRef, NoteRow, NotesIndex } from './notes-format';
import { NOTES_INDEX } from './notes-manifest';
import { fold } from './reference';

// Column positions in a NoteRow, so call sites read as words.
export const C = {
  id: 0, name: 1, brand: 2, year: 3, gender: 4, rating: 5, votes: 6, weight: 7,
  matched: 8, position: 9, accord: 10, seasons: 11, slug: 12,
} as const;

export const SEASONS = ['winter', 'spring', 'summer', 'autumn'] as const;
export type Season = (typeof SEASONS)[number];
/** A season counts for a perfume when at least this share of its season votes go to it. */
export const SEASON_SHARE = 25;

export const POSITION_LABEL: Record<NoteRow[9], string> = { t: 'top notes', m: 'heart notes', b: 'base notes', f: 'no pyramid' };
export const GENDER_LABEL: Record<NoteRow[4], string> = { m: 'masculine', f: 'feminine', u: 'unisex' };

// ---------- loading ----------

/** The index plus folded names for search, built once per load. */
export interface NotesData {
  index: NotesIndex;
  familyById: Map<string, FamilyRef>;
  noteByName: Map<string, NoteRef>;
  foldedNotes: string[];
  foldedFamilies: string[];
  /** Folded member names per family, same order as family.members. */
  foldedMembers: string[][];
}

export function prepareIndex(index: NotesIndex): NotesData {
  if (index?.version !== 1 || !Array.isArray(index.notes) || !Array.isArray(index.families)) {
    throw new Error('Unknown notes index format');
  }
  return {
    index,
    familyById: new Map(index.families.map((f) => [f.id, f])),
    noteByName: new Map(index.notes.map((n) => [n.name, n])),
    foldedNotes: index.notes.map((n) => fold(n.name)),
    foldedFamilies: index.families.map((f) => fold(f.label)),
    foldedMembers: index.families.map((f) => f.members.map(fold)),
  };
}

/** Paths come from our own index, but still: plain relative .json paths only. */
export function isSafeDataPath(file: string): boolean {
  return /^[A-Za-z0-9_-][\w.-]*(\/[\w.-]+)*\.json$/.test(file) && !file.split('/').includes('..');
}

async function getJson<T>(file: string, fetcher: typeof fetch): Promise<T> {
  if (!isSafeDataPath(file)) throw new Error(`Bad notes file path: ${file}`);
  const res = await fetcher(`/notes/${file}`);
  if (!res.ok) throw new Error(`Notes request failed (${res.status})`);
  return (await res.json()) as T;
}

let indexPending: Promise<NotesData> | null = null;
let indexReady: NotesData | null = null;
const filePending = new Map<string, Promise<NoteRow[]>>();
const fileReady = new Map<string, NoteRow[]>();

/** Fetch once and share. A failure isn't cached, so the next try can retry. */
export function loadNotesIndex(fetcher: typeof fetch = fetch): Promise<NotesData> {
  indexPending ??= getJson<NotesIndex>(NOTES_INDEX, fetcher)
    .then((raw) => (indexReady = prepareIndex(raw)))
    .catch((err) => {
      indexPending = null;
      throw err;
    });
  return indexPending;
}

/** The index if it has already loaded, so a revisit renders without a flash. */
export const peekNotesIndex = () => indexReady;

export function loadNoteFile(file: string, fetcher: typeof fetch = fetch): Promise<NoteRow[]> {
  let p = filePending.get(file);
  if (!p) {
    p = getJson<NoteFile>(file, fetcher)
      .then((f) => {
        if (!Array.isArray(f?.rows)) throw new Error('Unknown notes file format');
        fileReady.set(file, f.rows);
        return f.rows;
      })
      .catch((err) => {
        filePending.delete(file);
        throw err;
      });
    filePending.set(file, p);
  }
  return p;
}

export const peekNoteFile = (file: string) => fileReady.get(file);

/** Test hook: forget everything loaded. */
export function resetNotes() {
  indexPending = null;
  indexReady = null;
  filePending.clear();
  fileReady.clear();
}

// ---------- search ----------

export type Suggestion =
  | { kind: 'family'; family: FamilyRef; /** Set when the query matched a member, not the label. */ via?: string }
  | { kind: 'note'; note: NoteRef; families: FamilyRef[] };

export const suggestionKey = (s: Suggestion) => (s.kind === 'family' ? `f:${s.family.id}` : `n:${s.note.name}`);

/** 0 exact, 1 prefix, 2 a word starts with the query, 3 substring, -1 no match. */
function textTier(hay: string, q: string): number {
  if (hay === q) return 0;
  if (hay.startsWith(q)) return 1;
  if (` ${hay}`.includes(` ${q}`)) return 2;
  if (hay.includes(q)) return 3;
  return -1;
}

/**
 * Families and individual notes together, best text match first. At the same match quality a
 * family comes before a note, then bigger lists first. A family also matches through its members
 * ("agarwood" finds Oud), one step below a direct match. An empty query lists families first.
 */
export function searchNotes(data: NotesData, query: string, limit = 10): Suggestion[] {
  const q = fold(query);
  const scored: { s: Suggestion; tier: number; kind: number; count: number }[] = [];
  data.index.families.forEach((family, i) => {
    let tier = q ? textTier(data.foldedFamilies[i], q) : 0;
    let via: string | undefined;
    if (tier === -1) {
      for (let m = 0; m < family.members.length; m++) {
        const t = textTier(data.foldedMembers[i][m], q);
        if (t !== -1 && (tier === -1 || t + 0.5 < tier)) {
          tier = t + 0.5;
          via = family.members[m];
        }
      }
    }
    if (tier !== -1) scored.push({ s: { kind: 'family', family, via }, tier, kind: 0, count: family.count });
  });
  data.index.notes.forEach((note, i) => {
    const tier = q ? textTier(data.foldedNotes[i], q) : 1;
    if (tier === -1) return;
    const families = note.families.map((id) => data.familyById.get(id)).filter((f): f is FamilyRef => !!f);
    scored.push({ s: { kind: 'note', note, families }, tier, kind: 1, count: note.count });
  });
  scored.sort((a, b) => a.tier - b.tier || a.kind - b.kind || b.count - a.count);
  return scored.slice(0, limit).map((x) => x.s);
}

// ---------- selection, filters, URL ----------

export type Selection = { kind: 'family'; id: string } | { kind: 'note'; name: string };

export type SortKey = 'weight' | 'votes' | 'rating';
export interface NoteFilters {
  minVotes: number;
  gender: 'any' | NoteRow[4];
  season: 'any' | Season;
  position: 'any' | 't' | 'm' | 'b';
  sort: SortKey;
}

export const MIN_VOTE_OPTIONS = [20, 50, 200, 1000];
export const DEFAULT_FILTERS: NoteFilters = { minVotes: 50, gender: 'any', season: 'any', position: 'any', sort: 'weight' };

export interface NotesState {
  selection: Selection | null;
  /** For a family: the members still switched on. null = all of them. */
  members: string[] | null;
  filters: NoteFilters;
}

const oneOf = <T extends string>(v: string | null, allowed: readonly T[], fallback: T): T =>
  v !== null && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;

/** URL -> state. Anything unknown (stale link, hand-edited URL) falls back to the default. */
export function readNotesParams(params: URLSearchParams, data: NotesData | null): NotesState {
  const familyId = params.get('family');
  const noteName = params.get('note');
  let selection: Selection | null = null;
  let members: string[] | null = null;
  if (familyId && (!data || data.familyById.has(familyId))) {
    selection = { kind: 'family', id: familyId };
    const only = params.getAll('only');
    const family = data?.familyById.get(familyId);
    if (only.length) {
      // Only members with their own file can be picked; all of those on is the whole family.
      const pickable = family && data ? availableMembers(data, family) : null;
      const kept = pickable ? pickable.filter((m) => only.includes(m)) : only;
      members = kept.length && (!pickable || kept.length < pickable.length) ? kept : null;
    }
  } else if (noteName && (!data || data.noteByName.has(noteName))) {
    selection = { kind: 'note', name: noteName };
  }
  const min = Number(params.get('min'));
  return {
    selection,
    members,
    filters: {
      minVotes: Number.isInteger(min) && min >= 0 && params.has('min') ? min : DEFAULT_FILTERS.minVotes,
      gender: oneOf(params.get('g'), ['any', 'm', 'f', 'u'] as const, 'any'),
      season: oneOf(params.get('season'), ['any', ...SEASONS] as const, 'any'),
      position: oneOf(params.get('pos'), ['any', 't', 'm', 'b'] as const, 'any'),
      sort: oneOf(params.get('sort'), ['weight', 'votes', 'rating'] as const, 'weight'),
    },
  };
}

/** State -> URL, leaving defaults out so links stay short. */
export function writeNotesParams(state: NotesState): URLSearchParams {
  const p = new URLSearchParams();
  const { selection, members, filters: f } = state;
  if (selection?.kind === 'family') {
    p.set('family', selection.id);
    for (const m of members ?? []) p.append('only', m);
  } else if (selection?.kind === 'note') {
    p.set('note', selection.name);
  }
  if (f.minVotes !== DEFAULT_FILTERS.minVotes) p.set('min', String(f.minVotes));
  if (f.gender !== 'any') p.set('g', f.gender);
  if (f.season !== 'any') p.set('season', f.season);
  if (f.position !== 'any') p.set('pos', f.position);
  if (f.sort !== 'weight') p.set('sort', f.sort);
  return p;
}

/** The files a selection needs: the family file, plus each switched-on member's file if narrowed. */
export function filesFor(data: NotesData, selection: Selection | null, members: string[] | null): string[] {
  if (!selection) return [];
  if (selection.kind === 'note') {
    const note = data.noteByName.get(selection.name);
    return note ? [note.file] : [];
  }
  const family = data.familyById.get(selection.id);
  if (!family) return [];
  if (!members) return [family.file];
  return [family.file, ...members.map((m) => data.noteByName.get(m)?.file).filter((f): f is string => !!f)];
}

/**
 * Members that have their own note file. A member with too few rated perfumes has none (it isn't
 * in index.notes), so it can't be picked on its own; its perfumes still count in the whole family.
 */
export const availableMembers = (data: NotesData, family: FamilyRef) => family.members.filter((m) => data.noteByName.has(m));

/**
 * Which accord a note file's accord column measures: the note's own accord ("Rose" -> rose), else
 * its first family's ("Cambodian Oud" -> oud). The index doesn't name it, so this mirrors the
 * build script: a family accord, unless the note has none, then the note's own name.
 */
export function noteAccordLabel(data: NotesData, note: NoteRef): string {
  const family = data.index.families.find((f) => note.families.includes(f.id) && f.accord);
  const own = note.name.toLowerCase();
  return family?.accord && family.accord.toLowerCase() !== own ? family.accord : own;
}

// ---------- rows ----------

/**
 * Rows for a family narrowed to some members. The family file keeps only each perfume's strongest
 * member, so a perfume with Oud 90 and Cambodian Oud 60 is listed as Oud there and would vanish
 * when only Cambodian Oud is on. Instead, merge the members' own files: per perfume, the strongest
 * switched-on member wins. Accord strength comes from the family row (the family's accord).
 */
export function narrowToMembers(familyRows: NoteRow[], memberRows: NoteRow[][], members: string[]): NoteRow[] {
  const on = new Set(members);
  const familyAccord = new Map(familyRows.map((r) => [r[C.id], r[C.accord]]));
  const best = new Map<number, NoteRow>();
  for (const rows of memberRows) {
    for (const r of rows) {
      if (!on.has(r[C.matched])) continue;
      const prev = best.get(r[C.id]);
      if (!prev || r[C.weight] > prev[C.weight]) best.set(r[C.id], r);
    }
  }
  const out = [...best.values()].map((r): NoteRow => {
    const copy = [...r] as NoteRow;
    copy[C.accord] = familyAccord.get(r[C.id]) ?? 0;
    return copy;
  });
  return out.sort(byWeight);
}

export const seasonShare = (row: NoteRow, season: Season) => row[C.seasons][SEASONS.indexOf(season)] ?? 0;

export function filterRows(rows: NoteRow[], f: NoteFilters): NoteRow[] {
  return rows.filter(
    (r) =>
      r[C.votes] >= f.minVotes &&
      (f.gender === 'any' || r[C.gender] === f.gender) &&
      (f.season === 'any' || seasonShare(r, f.season) >= SEASON_SHARE) &&
      (f.position === 'any' || r[C.position] === f.position),
  );
}

const byWeight = (a: NoteRow, b: NoteRow) => b[C.weight] - a[C.weight] || b[C.votes] - a[C.votes] || a[C.id] - b[C.id];
const byVotes = (a: NoteRow, b: NoteRow) => b[C.votes] - a[C.votes] || byWeight(a, b);
const byRating = (a: NoteRow, b: NoteRow) => b[C.rating] - a[C.rating] || byVotes(a, b);

/** New array; the input (shared, cached) is never reordered. */
export function sortRows(rows: NoteRow[], sort: SortKey): NoteRow[] {
  return [...rows].sort(sort === 'votes' ? byVotes : sort === 'rating' ? byRating : byWeight);
}

/** Seasons with at least SEASON_SHARE of the votes, strongest first. Empty when nobody voted. */
export function topSeasons(row: NoteRow): Season[] {
  return SEASONS.map((s, i) => [s, row[C.seasons][i] ?? 0] as const)
    .filter(([, v]) => v >= SEASON_SHARE)
    .sort((a, b) => b[1] - a[1])
    .map(([s]) => s);
}

// ---------- links ----------

/** Built only from the numeric id and the slug's path segments, each URL-encoded. */
export function fragranticaUrl(id: number, slug: string): string | null {
  if (!Number.isSafeInteger(id) || id <= 0 || typeof slug !== 'string') return null;
  const parts = slug.split('/').filter(Boolean);
  if (parts.length === 0 || parts.some((p) => p === '.' || p === '..')) return null;
  return `https://www.fragrantica.com/perfume/${parts.map(encodeURIComponent).join('/')}-${id}.html`;
}

/** An https URL from the data, or null; anything else (javascript:, data:, junk) is dropped. */
export function safeHttpsUrl(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}
