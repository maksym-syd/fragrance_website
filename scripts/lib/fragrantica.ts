// Parses the Fragrantica Kaggle dataset (perfumes.csv, CC BY-NC-SA 4.0) and builds the
// note-prominence index described in src/lib/notes-format.ts. Pure: no file system access.
// The CSV is untrusted data: every field is treated as plain text and nothing is evaluated.
import { createHash } from 'node:crypto';
import type { FamilyRef, NoteFile, NoteRef, NoteRow, NotesIndex } from '../../src/lib/notes-format';
import {
  ALIASES, BASE_MIN_PERFUMES, buildFamilies, EXCLUSIONS, EXTRA_BASES, EXTRA_FAMILIES, FAMILY_ACCORDS, FORM_WORDS, slugify, type Family,
} from '../../src/lib/families';
import { parseCsv } from './parfumo';

// The family rules moved to src/lib/families.ts so Search can use them; re-exported for callers.
export * from '../../src/lib/families';

export const SOURCE = {
  name: 'Fragrantica Perfumes (Kaggle, by Le Decanteur)',
  url: 'https://www.kaggle.com/datasets/ledecanteur/fragrantica-perfumes',
  license: 'CC BY-NC-SA 4.0',
};

export type Position = NoteRow[9];

export interface Weighted {
  name: string;
  weight: number;
}

export interface NoteHit {
  weight: number;
  position: Position;
}

export interface Perfume {
  id: number;
  slug: string;
  name: string;
  brand: string;
  year: number;
  gender: 'm' | 'f' | 'u';
  rating: number;
  votes: number;
  /** [winter, spring, summer, autumn] as % of season votes. */
  seasons: [number, number, number, number];
  /** Accord name -> strength. */
  accords: Map<string, number>;
  /** Note name -> strongest occurrence. Includes 0-weight notes. */
  notes: Map<string, NoteHit>;
}

export interface ParseStats {
  rows: number;
  /** Rows whose fields could not be read (wrong column count, bad id or note entry). */
  malformed: number;
  /** Rows where every note weight is 0 (nobody voted the ingredients) or there are no notes. */
  unvoted: number;
  perfumes: number;
}

const REQUIRED = [
  'id', 'slug', 'name', 'brand', 'year', 'gender', 'rating_avg', 'vote_count',
  'winter', 'spring', 'summer', 'autumn', 'accords', 'notes_top', 'notes_middle', 'notes_base', 'notes_flat',
] as const;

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

/** Season vote counts -> integer percentages; all zeros when nobody voted. */
export function seasonPercents(counts: number[]): [number, number, number, number] {
  const total = counts.reduce((a, b) => a + b, 0);
  const pct = counts.map((c) => (total > 0 ? Math.round((c * 100) / total) : 0));
  return [pct[0], pct[1], pct[2], pct[3]];
}

const int = (s: string) => {
  const n = Number.parseInt(s, 10);
  return Number.isFinite(n) ? n : 0;
};

const GENDER: Record<string, 'm' | 'f' | 'u'> = { male: 'm', female: 'f', unisex: 'u' };

/** Every perfume with at least one voted note. Malformed and unvoted rows are counted and skipped. */
export function readPerfumes(csvText: string): { perfumes: Perfume[]; stats: ParseStats } {
  const [header, ...raw] = parseCsv(csvText);
  const col = new Map(header.map((h, i) => [h.trim(), i]));
  for (const c of REQUIRED) if (!col.has(c)) throw new Error(`perfumes.csv is missing the "${c}" column`);
  const stats: ParseStats = { rows: 0, malformed: 0, unvoted: 0, perfumes: 0 };
  const perfumes: Perfume[] = [];
  for (const r of raw) {
    if (r.length === 1 && r[0] === '') continue; // trailing newline
    stats.rows++;
    const get = (c: string) => (r[col.get(c)!] ?? '').trim();
    try {
      if (r.length !== header.length) throw new Error('column count');
      const id = Number(get('id'));
      if (!Number.isInteger(id) || id <= 0) throw new Error('id');
      const flat = parseWeighted(get('notes_flat'));
      const notes = mergeNotes([
        ['t', parseWeighted(get('notes_top'))],
        ['m', parseWeighted(get('notes_middle'))],
        ['b', parseWeighted(get('notes_base'))],
        ['f', flat],
      ]);
      const accords = new Map(parseWeighted(get('accords')).map((a) => [a.name, a.weight]));
      if (![...notes.values()].some((n) => n.weight > 0)) { stats.unvoted++; continue; }
      const rating = Number(get('rating_avg'));
      perfumes.push({
        id,
        slug: get('slug'),
        name: get('name'),
        brand: get('brand'),
        year: int(get('year')),
        gender: GENDER[get('gender')] ?? 'u',
        rating: Number.isFinite(rating) ? Math.round(rating * 100) / 100 : 0,
        votes: int(get('vote_count')),
        seasons: seasonPercents(['winter', 'spring', 'summer', 'autumn'].map((c) => int(get(c)))),
        accords,
        notes,
      });
    } catch {
      stats.malformed++;
    }
  }
  stats.perfumes = perfumes.length;
  return { perfumes, stats };
}

// ---------------------------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------------------------

export const shortHash = (body: string, len = 8) => createHash('sha256').update(body).digest('hex').slice(0, len);

export interface BuildOptions {
  generated: string;
  minVotes: number;
  /** Max rows per note file. */
  cap: number;
  /** Max rows per family file. */
  familyCap: number;
  /** Notes need at least this many qualifying perfumes for a file. */
  minPerfumes: number;
}

// Row caps per file. The UI filters (gender, season, min votes, position) run on a file's rows,
// so files need enough rows for filtered views; families get more because they are the main search.
// Measured on the 2026-09-20 dataset (note cap / family cap -> MB gzipped, whole folder):
// 600/600 10.8, 200/200 5.7, 100/100 3.8, 50/50 2.5. Each file is fetched on its own.
export const DEFAULTS: Omit<BuildOptions, 'generated'> = { minVotes: 20, cap: 300, familyCap: 1000, minPerfumes: 3 };

// The dataset has no per-note vote counts, and weight is normalised so a perfume's strongest
// note is 100: thousands of perfumes tie there (Rose 3020, Vanilla 3207 at minVotes 20). So which
// rows go INTO a file and the order they're shown in are two different sorts.

/**
 * Selection, up to the cap: weight desc, then votes desc, then id. Among ties this keeps the
 * most-voted perfumes, so a famous rose with a mid-strength rose accord isn't dropped.
 */
export const selectRows = (a: NoteRow, b: NoteRow) => b[7] - a[7] || b[6] - a[6] || a[0] - b[0];

/**
 * Display order ("prominence"), how the chosen rows are written: weight desc, then the matching
 * accord's strength desc (a separate community-voted score that splits the ties at 100), then
 * votes desc, then id. src/lib/notes.ts sorts the same way.
 */
export const compareRows = (a: NoteRow, b: NoteRow) => b[7] - a[7] || b[10] - a[10] || b[6] - a[6] || a[0] - b[0];

function makeRow(p: Perfume, matched: string, hit: NoteHit, accord: string | null): NoteRow {
  return [
    p.id, p.name, p.brand, p.year, p.gender, p.rating, p.votes, hit.weight, matched, hit.position,
    accord ? (p.accords.get(accord) ?? 0) : 0, p.seasons, p.slug,
  ];
}

const encodeFile = (rows: NoteRow[], cap: number): string => {
  const file: NoteFile = { rows: [...rows].sort(selectRows).slice(0, cap).sort(compareRows) };
  // One row per line: still valid JSON, and diffs of rebuilds stay readable.
  return `{"rows":[\n${file.rows.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`;
};

export interface BuildResult {
  index: NotesIndex;
  /** File name of the index, "index-<hash>.json". */
  indexFile: string;
  indexBody: string;
  /** Path relative to public/notes/ -> body. */
  files: Map<string, string>;
  families: Family[];
  /** Perfumes per note (weight > 0) among the qualifying perfumes, for every note. */
  counts: Map<string, number>;
  /** Perfumes per family id before the cap. */
  familyTotals: Map<string, number>;
  qualifying: number;
}

/** Builds every file of public/notes/ from parsed perfumes. Same input, same bytes. */
export function buildNotes(all: Perfume[], opts: BuildOptions): BuildResult {
  const perfumes = all.filter((p) => p.votes >= opts.minVotes).sort((a, b) => a.id - b.id);

  const byNote = new Map<string, Perfume[]>();
  const accordNames = new Set<string>();
  for (const p of perfumes) {
    for (const a of p.accords.keys()) accordNames.add(a);
    for (const [note, hit] of p.notes) {
      if (hit.weight <= 0) continue;
      if (!byNote.has(note)) byNote.set(note, []);
      byNote.get(note)!.push(p);
    }
  }
  const counts = new Map([...byNote].map(([n, ps]) => [n, ps.length]));
  const families = buildFamilies(counts, accordNames);
  const accordLower = new Map([...accordNames].map((a) => [a.toLowerCase(), a]));

  const files = new Map<string, string>();
  const put = (dir: string, label: string, body: string) => {
    const path = `${dir}/${slugify(label)}-${shortHash(body)}.json`;
    files.set(path, body);
    return path;
  };

  const familyTotals = new Map<string, number>();
  const familyRefs: FamilyRef[] = families.map((f) => {
    const rows: NoteRow[] = [];
    for (const p of perfumes) {
      let best: [string, NoteHit] | null = null;
      for (const m of f.members) {
        const hit = p.notes.get(m);
        if (hit && hit.weight > 0 && (!best || hit.weight > best[1].weight)) best = [m, hit];
      }
      if (best) rows.push(makeRow(p, best[0], best[1], f.accord));
    }
    familyTotals.set(f.id, rows.length);
    const count = Math.min(rows.length, opts.familyCap);
    return { id: f.id, label: f.label, members: f.members, accord: f.accord, file: put('f', f.id, encodeFile(rows, opts.familyCap)), count };
  });

  const familiesOf = new Map<string, string[]>();
  for (const f of families) for (const m of f.members) familiesOf.set(m, [...(familiesOf.get(m) ?? []), f.id]);

  const noteRefs: NoteRef[] = [];
  const names = [...byNote.keys()].filter((n) => byNote.get(n)!.length >= opts.minPerfumes);
  names.sort((a, b) => counts.get(b)! - counts.get(a)! || a.localeCompare(b));
  for (const note of names) {
    const fams = familiesOf.get(note) ?? [];
    // The note's own accord ("Rose" -> rose), else its family's ("Bulgarian Rose" -> rose).
    const accord = accordLower.get(note.toLowerCase()) ?? families.find((f) => fams.includes(f.id) && f.accord)?.accord ?? null;
    const rows = byNote.get(note)!.map((p) => makeRow(p, note, p.notes.get(note)!, accord));
    noteRefs.push({ name: note, file: put('n', note, encodeFile(rows, opts.cap)), count: Math.min(rows.length, opts.cap), families: fams, accord });
  }

  const index: NotesIndex = {
    version: 1,
    generated: opts.generated,
    source: SOURCE,
    minVotes: opts.minVotes,
    notes: noteRefs,
    families: familyRefs,
  };
  const indexBody = JSON.stringify(index);
  return { index, indexFile: `index-${shortHash(indexBody, 10)}.json`, indexBody, files, families, counts, familyTotals, qualifying: perfumes.length };
}

const md = (s: string) => s.replace(/[\\|*_`[\]<>]/g, (c) => `\\${c}`);

/** docs/notes-families.md: every family with its members and counts, plus the editable tables. */
export function familiesMarkdown(out: BuildResult): string {
  const n = (note: string) => out.counts.get(note) ?? 0;
  const lines = [
    '# Note families',
    '',
    'Generated by `npm run build-notes` from the Fragrantica Kaggle dataset. Do not edit this file:',
    'edit the tables in `scripts/lib/fragrantica.ts` (`ALIASES`, `EXCLUSIONS`, `EXTRA_FAMILIES`,',
    '`EXTRA_BASES`, `FAMILY_ACCORDS`) and rebuild.',
    '',
    'Families are an extra layer: every original note name stays searchable on its own.',
    '',
    '**Rule.** A note joins the family of the base note named by its last word ("Bulgarian Rose" →',
    'Rose, "Pink Pepper" → Pepper; "Orange Blossom" joins nothing because "Blossom" is no base).',
    `Trailing form words (${[...FORM_WORDS].join(', ')}) are skipped ("Vanilla Absolute" → Vanilla), text in`,
    'parentheses is tried first ("Agarwood (Oud)" → Oud), and words split on spaces only, so',
    '"Lily-of-the-Valley" is one word. Base notes are one-word notes in at least',
    `${BASE_MIN_PERFUMES} perfumes, plus ${EXTRA_BASES.join(', ')} and every alias target. Families need 2+ members.`,
    '',
    `Counts are perfumes with >= ${out.index.minVotes} votes where the note has weight > 0, before the`,
    'per-file row cap. Members are listed most common first.',
    '',
    `**Files are not complete lists.** Each note file holds the top ${DEFAULTS.cap} perfumes and each family file`,
    `the top ${DEFAULTS.familyCap}, chosen by the note's weight, then votes (then id), and shown by weight, then the matching accord's strength, then votes. A family row uses its`,
    'strongest member note. The "Perfumes" column below is the full count; the file has at most the cap.',
    '',
    `## Families (${out.index.families.length})`,
    '',
    '| Family | Accord | Perfumes | Members |',
    '| --- | --- | ---: | --- |',
  ];
  const fams = [...out.families].sort((a, b) => a.label.localeCompare(b.label));
  for (const f of fams) {
    const members = f.members.map((m) => `${md(m)} (${n(m)})`).join(', ');
    lines.push(`| ${md(f.label)} | ${f.accord ? md(f.accord) : '—'} | ${out.familyTotals.get(f.id)} | ${members} |`);
  }
  lines.push('', '## Aliases (note → family)', '', '| Note | Family |', '| --- | --- |');
  for (const [a, b] of Object.entries(ALIASES)) lines.push(`| ${md(a)} (${n(a)}) | ${md(b)} |`);
  lines.push('', '## Exclusions (note is kept out of this family)', '', '| Note | Not in |', '| --- | --- |');
  for (const [a, b] of Object.entries(EXCLUSIONS)) lines.push(`| ${md(a)} (${n(a)}) | ${md(b)} |`);
  lines.push('', '## Extra families (note is also in)', '', '| Note | Also in |', '| --- | --- |');
  for (const [a, b] of Object.entries(EXTRA_FAMILIES)) lines.push(`| ${md(a)} (${n(a)}) | ${b.map(md).join(', ')} |`);
  lines.push('', '## Family → accord overrides', '', '| Family | Accord |', '| --- | --- |');
  for (const [a, b] of Object.entries(FAMILY_ACCORDS)) lines.push(`| ${md(a)} | ${md(b)} |`);
  lines.push('');
  return lines.join('\n');
}
