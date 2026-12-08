// Note families: groups of original Fragrantica note names ("Oud" = Oud, Agarwood (Oud),
// Cambodian Oud…). Original names always stay distinct and searchable; a family is a layer on
// top. Pure, no Node or DOM APIs: used by the build (scripts/lib/fragrantica.ts) and by Search,
// which derives the families from the perfume table at runtime (familiesForTable).
import type { ProfileTable } from './fragrantica-format';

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

export interface TableFamilies {
  families: Family[];
  byId: Map<string, Family>;
  /** Family id -> member note ids in the table's `notes` dictionary. */
  memberIds: Map<string, number[]>;
  /** Note id -> ids of the families it belongs to. */
  ofNote: string[][];
  /** Note id -> perfumes in the table that carry it. */
  noteCounts: Uint32Array;
}

const tableFamilies = new WeakMap<ProfileTable, TableFamilies>();

/** Families over the table's note dictionary, by the same rules as the build. Cached per table. */
export function familiesForTable(t: ProfileTable): TableFamilies {
  const hit = tableFamilies.get(t);
  if (hit) return hit;
  const noteCounts = new Uint32Array(t.notes.length);
  for (let i = 0; i < t.noteId.length; i++) if (t.noteW[i] > 0) noteCounts[t.noteId[i]]++;
  const counts = new Map<string, number>();
  t.notes.forEach((n, i) => noteCounts[i] > 0 && counts.set(n, noteCounts[i]));
  const families = buildFamilies(counts, t.accords);
  const idOf = new Map(t.notes.map((n, i) => [n, i]));
  const memberIds = new Map<string, number[]>();
  const ofNote: string[][] = t.notes.map(() => []);
  for (const f of families) {
    const ids = f.members.map((m) => idOf.get(m)!);
    memberIds.set(f.id, ids);
    for (const id of ids) ofNote[id].push(f.id);
  }
  const out = { families, byId: new Map(families.map((f) => [f.id, f])), memberIds, ofNote, noteCounts };
  tableFamilies.set(t, out);
  return out;
}
