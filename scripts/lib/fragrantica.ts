// Parses the Fragrantica Kaggle dataset (perfumes.csv, CC BY-NC-SA 4.0) and builds the
// note-prominence index described in src/lib/notes-format.ts. Pure: no file system access.
// The CSV is untrusted data: every field is treated as plain text and nothing is evaluated.
import { createHash } from 'node:crypto';
import type { FamilyRef, NoteFile, NoteRef, NoteRow, NotesIndex } from '../../src/lib/notes-format';
import { parseCsv } from './parfumo';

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
// Families. Every original note keeps its own file; a family is an extra layer on top.
//
// Rule: a note joins the family of the base note named by its LAST word (the head noun:
// "Bulgarian Rose" -> Rose, "Pink Pepper" -> Pepper, "Orange Blossom" -> nothing, because
// "Blossom" is not a base), after dropping trailing form words ("Vanilla Absolute" -> Vanilla).
// Text in parentheses is tried first ("Agarwood (Oud)" -> Oud). Words are split on spaces only,
// so "Lily-of-the-Valley" and "Ylang-Ylang" are single words.
// Base notes are single-word notes in at least BASE_MIN_PERFUMES perfumes, plus EXTRA_BASES.
// The tables below override the rule. Edit them and rebuild; docs/notes-families.md lists
// the result for review.
// ---------------------------------------------------------------------------------------------

export const BASE_MIN_PERFUMES = 200;

/** Base notes that are not single words or not common enough, but deserve a family. */
export const EXTRA_BASES: string[] = ['Oud'];

/**
 * Note -> family base, overriding the rule. Used for synonyms ("Agarwood" is oud), misspellings
 * ("Vetyver") and names whose last word is not the material ("Rose Petals", "Orris Root").
 * A one-word alias also works as a head noun: "Somalian Olibanum" -> Frankincense.
 */
export const ALIASES: Record<string, string> = {
  // Synonyms
  Agarwood: 'Oud',
  'Mandarin Orange': 'Mandarin', // a mandarin, not an orange
  'Jasmine Sambac': 'Jasmine',
  'Baie Rose': 'Pepper', // French for pink pepper
  Olibanum: 'Frankincense',
  Orris: 'Iris',
  'Orris Root': 'Iris',
  'Iris Flower': 'Iris',
  Cassis: 'Black Currant',
  Blackcurrant: 'Black Currant',
  Lychee: 'Litchi',
  Cocoa: 'Cacao',
  'Cacao Pod': 'Cacao',
  Cedarwood: 'Cedar',
  Sandal: 'Sandalwood',
  'Tonka': 'Tonka Bean',
  Clove: 'Cloves',
  Citrus: 'Citruses',
  Resins: 'Resin',
  Civetta: 'Civet',
  'Juniper Berries': 'Juniper',
  'juniper berry': 'Juniper',
  'Woodsy Notes': 'Woody Notes',
  'Violet Leaves': 'Violet Leaf',
  'Ebony Wood': 'Ebony',
  'Petitgrain Paraguay': 'Petitgrain',
  'Ambrox Super': 'Ambroxan',
  Cypriol: 'Cypriol Oil or Nagarmotha',
  Nagarmotha: 'Cypriol Oil or Nagarmotha',
  'Lily of the Valley': 'Lily-of-the-Valley',
  'Ylang Ylang': 'Ylang-Ylang',
  'Tunisian Orange Blossom': 'Orange Blossom',
  'African Orange Flower': 'Orange Blossom',
  'French orange flower': 'Orange Blossom',
  'Valencia Orange Flower': 'Orange Blossom',
  'Yellow Water Lily': 'Water Lily',
  // Same material, other part of the name
  'Rose Petals': 'Rose',
  'Rose Water': 'Rose',
  'Rose de Mai': 'Rose',
  'Vanilla Bean': 'Vanilla',
  'Vanilla Pod': 'Vanilla',
  'Black Vanilla Husk': 'Vanilla',
  'Patchouli Leaf': 'Patchouli',
  'Indonesian Patchouli Leaf': 'Patchouli',
  'Tobacco Leaf': 'Tobacco',
  'Roasted Coffee Beans': 'Coffee',
  'Turkish Coffee Beans': 'Coffee',
  'oak moss': 'Oakmoss',
  // Misspellings
  Vanille: 'Vanilla',
  Vanila: 'Vanilla',
  Sandalowood: 'Sandalwood',
  Vetyver: 'Vetiver',
  Myrhh: 'Myrrh',
  Hiacynth: 'Hyacinth',
  Cardamon: 'Cardamom',
  Rhuburb: 'Rhubarb',
};

/** Notes that must not join the family the rule would give them (value: the wrongly matched base). */
export const EXCLUSIONS: Record<string, string> = {
  'Rock rose': 'Rose', // cistus, the labdanum plant
  'Mock Orange': 'Orange', // philadelphus, a white flower
  'Lime (Linden Blossom)': 'Lime', // lime tree = linden, not the fruit
  'Green Bell Pepper': 'Pepper', // capsicum, not peppercorn
  'Sweet Pepper': 'Pepper',
  'Water Pepper': 'Pepper', // a smartweed
  'Water Lily': 'Lily', // nymphaea: watery, not a lily (own family)
  'Ground Cherry': 'Cherry', // physalis
  'Rose Apple': 'Apple',
  'Star apple': 'Apple',
  // Never matched by the rule, listed so nobody "fixes" them in:
  Cloudberry: 'Oud',
  'Cypriol Oil or Nagarmotha': 'Oud',
};

/** Notes that genuinely belong to a second family as well (their rule/alias family stays). */
export const EXTRA_FAMILIES: Record<string, string[]> = {
  'Oud Smoke': ['Oud'],
};

/** Trailing words that describe the material's form, not what it is. */
export const FORM_WORDS = new Set(['absolute', 'oil', 'essence', 'extract', 'accord', 'co2', 'resinoid', 'tincture', 'infusion', 'notes', 'note']);

/** Family base -> accord with the same meaning, where the names differ. */
export const FAMILY_ACCORDS: Record<string, string> = {
  Musk: 'musky',
  Milk: 'milky',
  Smoke: 'smoky',
  Salt: 'salty',
  Moss: 'mossy',
  Oakmoss: 'mossy',
  Citruses: 'citrus',
  Fruits: 'fruity',
};

export interface Family {
  id: string;
  label: string;
  /** Most common first (by perfumes with the note voted > 0), then by name. */
  members: string[];
  accord: string | null;
}

const words = (s: string) => s.toLowerCase().split(/\s+/).filter(Boolean);

/** The base note a note's head noun names, or null. */
export function headBase(note: string, bases: Map<string, string>): string | null {
  const tries: string[] = [];
  const paren = note.match(/\(([^)]*)\)/);
  if (paren) tries.push(paren[1]);
  tries.push(note.replace(/\([^)]*\)/g, ' '));
  for (const t of tries) {
    const w = words(t);
    while (w.length > 1 && FORM_WORDS.has(w[w.length - 1])) w.pop();
    const head = w[w.length - 1];
    if (head && bases.has(head)) return bases.get(head)!;
  }
  return null;
}

/**
 * Groups notes into families. `counts` is how many perfumes carry each note (weight > 0);
 * only notes in it are grouped. Families with fewer than 2 members are dropped.
 */
export function buildFamilies(counts: Map<string, number>, accordNames: Iterable<string>): Family[] {
  const bases = new Map<string, string>(); // lower-cased single word -> base note name
  for (const [note, n] of counts) {
    if (n >= BASE_MIN_PERFUMES && words(note).length === 1 && !(note in ALIASES)) bases.set(note.toLowerCase(), note);
  }
  for (const b of [...EXTRA_BASES, ...Object.values(ALIASES)]) bases.set(b.toLowerCase(), b);
  // An alias also names its target as a head noun: "Agarwood Smoke" -> Oud.
  for (const [alias, b] of Object.entries(ALIASES)) if (words(alias).length === 1) bases.set(alias.toLowerCase(), b);

  const groups = new Map<string, Set<string>>();
  const add = (base: string, note: string) => {
    if (!groups.has(base)) groups.set(base, new Set());
    groups.get(base)!.add(note);
  };
  for (const note of counts.keys()) {
    let base: string | null;
    if (note in ALIASES) base = ALIASES[note];
    else if (bases.get(note.toLowerCase()) === note) base = note;
    else base = headBase(note, bases);
    if (base && EXCLUSIONS[note] === base) base = null;
    if (base) add(base, note);
    for (const extra of EXTRA_FAMILIES[note] ?? []) add(extra, note);
  }

  const accords = new Map([...accordNames].map((a) => [a.toLowerCase(), a]));
  const used = new Set<string>();
  const families: Family[] = [];
  for (const [base, set] of groups) {
    const members = [...set].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b));
    if (members.length < 2) continue;
    let id = slugify(base);
    while (used.has(id)) id += '-';
    used.add(id);
    const accord = accords.get((FAMILY_ACCORDS[base] ?? base).toLowerCase()) ?? null;
    families.push({ id, label: base, members, accord });
  }
  return families.sort((a, b) => a.id.localeCompare(b.id));
}

// ---------------------------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------------------------

/** "Agarwood (Oud)" -> "agarwood-oud"; ASCII only, "note" when nothing is left. */
export function slugify(s: string): string {
  const out = s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  return out || 'note';
}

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
