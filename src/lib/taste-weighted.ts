// Taste from the Fragrantica table's exact weights: how strongly each note family and accord drives
// a person's tiers, and what they lean towards (longevity, seasons…). Pure: data in, numbers out.
// These are additions: the Parfumo-vocabulary numbers in taste.ts / overlap.ts are unchanged.
//
// Every table row becomes a sparse vector over "tags": note families (Oud = Agarwood (Oud) +
// Cambodian Oud…, from the notes index), notes in no family (under their own Fragrantica name),
// and accords. A row's weight for a family is its strongest member note, the same rule the Notes
// tab uses. Weights are 0–1 (note weight or accord strength / 100).
import type { ProfileTable } from './fragrantica-format';
import type { Family } from './families';
import type { RankIndex } from './overlap';
import { PULL } from './taste';

export type TagKind = 'family' | 'note' | 'accord';

export interface TagVectors {
  table: ProfileTable;
  /** Display label: family label ("Oud"), note name as Fragrantica spells it, or accord name. */
  label: string[];
  kind: TagKind[];
  /** Family id for family tags, else null. */
  family: (string | null)[];
  /** For an accord: the family tag with the same meaning (oud ↔ Oud), else -1. And vice versa. */
  twin: Int32Array;
  /** Tag of each table note (table.notes index). */
  noteTag: Int32Array;
  /** Tag of each table accord (table.accords index). */
  accordTag: Int32Array;
  /** CSR: row r's tags are rowTag[rowStart[r] … rowStart[r+1]-1], weights 0–1 in rowW. */
  rowStart: Uint32Array;
  rowTag: Uint32Array;
  rowW: Float32Array;
  /** Share of all table rows where the tag is clearly present (weight >= PRESENT). */
  prevalence: Float32Array;
}

/** A note or accord at least this strong counts as "in" a perfume for coverage and blind spots. */
export const PRESENT = 0.3;

const cache = new WeakMap<ProfileTable, WeakMap<Family[], TagVectors>>();

/**
 * Builds the per-row tag vectors once per table (about 1M entries for 56k rows). `families` is
 * familiesForTable(table).families (same array each call, so the cache hits); pass [] and every
 * note stands alone.
 */
export function tagVectors(table: ProfileTable, families: Family[]): TagVectors {
  const hit = cache.get(table)?.get(families);
  if (hit) return hit;

  const label: string[] = [];
  const kind: TagKind[] = [];
  const family: (string | null)[] = [];
  const familyTag = new Map<string, number>();
  const famOfNote = new Map<string, string>();
  for (const f of families) {
    familyTag.set(f.id, label.length);
    label.push(f.label);
    kind.push('family');
    family.push(f.id);
    // A note in two families goes with the first; the index lists few such notes.
    for (const m of f.members) if (!famOfNote.has(m)) famOfNote.set(m, f.id);
  }
  const noteTag = new Int32Array(table.notes.length);
  const standalone = new Map<string, number>();
  table.notes.forEach((name, i) => {
    const fam = famOfNote.get(name);
    if (fam !== undefined) noteTag[i] = familyTag.get(fam)!;
    else {
      let t = standalone.get(name);
      if (t === undefined) {
        t = label.length;
        standalone.set(name, t);
        label.push(name);
        kind.push('note');
        family.push(null);
      }
      noteTag[i] = t;
    }
  });
  const accordTag = new Int32Array(table.accords.length);
  table.accords.forEach((name, i) => {
    accordTag[i] = label.length;
    label.push(name);
    kind.push('accord');
    family.push(null);
  });
  const twin = new Int32Array(label.length).fill(-1);
  const famByAccord = new Map(families.filter((f) => f.accord).map((f) => [f.accord!.toLowerCase(), f.id]));
  table.accords.forEach((name, i) => {
    const fam = famByAccord.get(name.toLowerCase()) ?? null;
    const ft = fam === null ? undefined : familyTag.get(fam);
    if (ft !== undefined) {
      twin[accordTag[i]] = ft;
      twin[ft] = accordTag[i];
    }
  });

  // Rows: notes folded into tags (max per tag), then accords.
  const n = table.size;
  const rowStart = new Uint32Array(n + 1);
  const scratch = new Float32Array(label.length);
  const touched: number[] = [];
  const tags: number[] = [];
  const ws: number[] = [];
  const present = new Uint32Array(label.length);
  for (let r = 0; r < n; r++) {
    for (let i = table.noteStart[r]; i < table.noteStart[r + 1]; i++) {
      const w = table.noteW[i] / 100;
      if (w <= 0) continue;
      const t = noteTag[table.noteId[i]];
      if (scratch[t] === 0) touched.push(t);
      if (w > scratch[t]) scratch[t] = w;
    }
    for (let i = table.accStart[r]; i < table.accStart[r + 1]; i++) {
      const w = table.accS[i] / 100;
      if (w <= 0) continue;
      const t = accordTag[table.accId[i]];
      if (scratch[t] === 0) touched.push(t);
      if (w > scratch[t]) scratch[t] = w;
    }
    for (const t of touched) {
      tags.push(t);
      ws.push(scratch[t]);
      if (scratch[t] >= PRESENT) present[t]++;
      scratch[t] = 0;
    }
    touched.length = 0;
    rowStart[r + 1] = tags.length;
  }
  const prevalence = new Float32Array(label.length);
  for (let t = 0; t < label.length; t++) prevalence[t] = n ? present[t] / n : 0;
  const v: TagVectors = {
    table, label, kind, family, twin, noteTag, accordTag, rowStart,
    rowTag: Uint32Array.from(tags), rowW: Float32Array.from(ws), prevalence,
  };
  if (!cache.has(table)) cache.set(table, new WeakMap());
  cache.get(table)!.set(families, v);
  return v;
}

/** Tag id by label and kind, for tests and drill-downs. -1 when unknown. */
export function findTag(v: TagVectors, label: string, kind?: TagKind): number {
  for (let t = 0; t < v.label.length; t++) if (v.label[t] === label && (!kind || v.kind[t] === kind)) return t;
  return -1;
}

// ---------------------------------------------------------------------------
// Coverage: which room bottles resolved to a table row.
// ---------------------------------------------------------------------------

export interface Coverage {
  /** Bottles anyone has ranked. */
  ranked: number;
  /** Of those, how many resolved to a table row. */
  resolved: number;
  /** Bottles in the room (ranked or not). */
  bottles: number;
  bottlesResolved: number;
}

/** Below this many resolved ranked bottles, weighted taste says nothing for the room. */
export const MIN_RESOLVED = 5;

export function coverage(bottleIds: string[], rows: Map<string, number>, idx: RankIndex): Coverage {
  const rankedIds = new Set<string>();
  for (const ranks of idx.values()) for (const id of ranks.keys()) rankedIds.add(id);
  let resolved = 0;
  for (const id of rankedIds) if (rows.has(id)) resolved++;
  let bottlesResolved = 0;
  for (const id of bottleIds) if (rows.has(id)) bottlesResolved++;
  return { ranked: rankedIds.size, resolved, bottles: bottleIds.length, bottlesResolved };
}

// ---------------------------------------------------------------------------
// One person's weighted taste.
// ---------------------------------------------------------------------------

/** Shrinkage, in full-strength bottles of "no opinion": one oud-100 bottle can't make oud a love. */
export const WEIGHTED_K = 1.5;
/** Ranked bottles containing a tag (any weight) before it can be a love or an avoid. */
export const MIN_EVIDENCE = 3;
/** Resolved ranked bottles before a person's weighted nose is shown at all. */
export const MIN_PERSON = 5;

export interface WeightedTag {
  tag: number;
  label: string;
  kind: TagKind;
  /** Weighted average tier on the ±2 scale: an oud-100 bottle counts 5× an oud-20 one. */
  avg: number;
  /** Shrunk, weighted distance from the person's own average: Σw(v−μ) / (Σw + K). */
  lift: number;
  /** Ranked bottles that contain the tag at all. */
  count: number;
  /** Σ weights: bottles' worth of evidence. */
  mass: number;
}

export interface PersonTaste {
  memberId: string;
  /** Resolved ranked bottles behind this. */
  bottles: number;
  /** Their mean tier over those bottles. */
  mean: number;
  /** Every tag with any evidence, by tag id. lift is 0 for tags they've never met. */
  lift: Float32Array;
  count: Uint16Array;
  /** Strongest pulls first; at least MIN_EVIDENCE bottles and lift >= PULL. */
  loves: WeightedTag[];
  /** Strongest dislikes first; at least MIN_EVIDENCE bottles and lift <= -PULL. */
  avoids: WeightedTag[];
}

/** A member's ranked, resolved bottles as [row, tier value]. */
export function rankedRows(memberId: string, idx: RankIndex, rows: Map<string, number>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [fid, v] of idx.get(memberId) ?? []) {
    const r = rows.get(fid);
    if (r !== undefined) out.push([r, v]);
  }
  return out;
}

/**
 * An accord that says the same as a listed family ("oud" next to Oud) adds nothing: keep the
 * family, which has the exact weights and drills down to note names.
 */
function dropTwins(list: WeightedTag[], v: TagVectors): WeightedTag[] {
  const kept = new Set(list.map((x) => x.tag));
  return list.filter((x) => x.kind !== 'accord' || v.twin[x.tag] < 0 || !kept.has(v.twin[x.tag]));
}

export function personTaste(memberId: string, idx: RankIndex, rows: Map<string, number>, v: TagVectors, limit = 5): PersonTaste {
  const bottles = rankedRows(memberId, idx, rows);
  const nTags = v.label.length;
  const lift = new Float32Array(nTags);
  const count = new Uint16Array(nTags);
  const mean = bottles.length ? bottles.reduce((s, [, x]) => s + x, 0) / bottles.length : 0;
  const mass = new Float32Array(nTags);
  const wv = new Float32Array(nTags); // Σ w·v
  const wd = new Float32Array(nTags); // Σ w·(v−μ)
  const seen: number[] = [];
  for (const [r, x] of bottles) {
    for (let i = v.rowStart[r]; i < v.rowStart[r + 1]; i++) {
      const t = v.rowTag[i];
      const w = v.rowW[i];
      if (count[t] === 0) seen.push(t);
      count[t]++;
      mass[t] += w;
      wv[t] += w * x;
      wd[t] += w * (x - mean);
    }
  }
  const all: WeightedTag[] = [];
  for (const t of seen) {
    lift[t] = wd[t] / (mass[t] + WEIGHTED_K);
    all.push({ tag: t, label: v.label[t], kind: v.kind[t], avg: wv[t] / mass[t], lift: lift[t], count: count[t], mass: mass[t] });
  }
  const strong = all.filter((x) => x.count >= MIN_EVIDENCE);
  // Lift (against their own average) decides what qualifies and what makes the cut; the list then
  // reads in the order of the score it shows, the weighted average tier.
  const pick = (list: WeightedTag[], dir: 1 | -1) =>
    dropTwins(list, v)
      .sort((x, y) => dir * (y.lift - x.lift) || y.mass - x.mass)
      .slice(0, limit)
      .sort((x, y) => dir * (y.avg - x.avg) || dir * (y.lift - x.lift));
  const loves = pick(strong.filter((x) => x.lift >= PULL), 1);
  const avoids = pick(strong.filter((x) => x.lift <= -PULL), -1);
  return { memberId, bottles: bottles.length, mean, lift, count, loves, avoids };
}

// ---------------------------------------------------------------------------
// "Your S tier averages oud 72, vanilla 40"
// ---------------------------------------------------------------------------

export interface TierSignature {
  /** Bottles in that tier that resolved. */
  bottles: number;
  /** Strongest tags on average, weight 0–100 (bottles without the tag count as 0). */
  tags: Array<{ tag: number; label: string; kind: TagKind; avg: number }>;
}

/** Average weight per tag over a person's bottles at one tier value (S = 2). Null under 2 bottles. */
export function tierSignature(memberId: string, value: number, idx: RankIndex, rows: Map<string, number>, v: TagVectors, limit = 3): TierSignature | null {
  const at = rankedRows(memberId, idx, rows).filter(([, x]) => x === value);
  if (at.length < 2) return null;
  const sum = new Map<number, number>();
  for (const [r] of at) for (let i = v.rowStart[r]; i < v.rowStart[r + 1]; i++) sum.set(v.rowTag[i], (sum.get(v.rowTag[i]) ?? 0) + v.rowW[i]);
  const list = [...sum].map(([tag, s]) => ({ tag, label: v.label[tag], kind: v.kind[tag], avg: Math.round((100 * s) / at.length) }));
  // Notes first: "averages oud 72" says more than "woody 80", which nearly everything has.
  const order = (k: TagKind) => (k === 'accord' ? 1 : 0);
  list.sort((a, b) => order(a.kind) - order(b.kind) || b.avg - a.avg || a.label.localeCompare(b.label));
  return { bottles: at.length, tags: list.filter((x) => x.avg >= 10).slice(0, limit) };
}

// ---------------------------------------------------------------------------
// Drill-down: which original note names a family's evidence came from.
// ---------------------------------------------------------------------------

export interface VariantEvidence {
  /** Note name exactly as Fragrantica spells it. */
  name: string;
  /** The person's bottles where this variant is the family's strongest member. */
  count: number;
  /** Their average tier over those bottles. */
  avg: number;
  /** Average weight of the variant in them, 0–100. */
  weight: number;
}

export function familyVariants(memberId: string, tag: number, idx: RankIndex, rows: Map<string, number>, v: TagVectors): VariantEvidence[] {
  const t = v.table;
  const acc = new Map<string, { count: number; sum: number; w: number }>();
  for (const [r, x] of rankedRows(memberId, idx, rows)) {
    let best = -1;
    let bestW = 0;
    for (let i = t.noteStart[r]; i < t.noteStart[r + 1]; i++) {
      if (v.noteTag[t.noteId[i]] === tag && t.noteW[i] > bestW) {
        bestW = t.noteW[i];
        best = t.noteId[i];
      }
    }
    if (best < 0) continue;
    const name = t.notes[best];
    const e = acc.get(name) ?? { count: 0, sum: 0, w: 0 };
    e.count++;
    e.sum += x;
    e.w += bestW;
    acc.set(name, e);
  }
  return [...acc]
    .map(([name, e]) => ({ name, count: e.count, avg: e.sum / e.count, weight: Math.round(e.w / e.count) }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Tendencies: longevity, sillage, seasons, day/night, crowd rating.
// ---------------------------------------------------------------------------

export type TendencyKey = 'longevity' | 'sillage' | 'cold' | 'day' | 'rating';

export interface Tendency {
  key: TendencyKey;
  /** +1: you rank perfumes with more of it higher; −1: lower. */
  direction: 1 | -1;
  /** Pearson correlation between tier and the attribute over the bottles that have it. */
  r: number;
  /** Bottles with the attribute. */
  count: number;
  /** Mean attribute over the bottles you rank above your own average, and below it. */
  high: number;
  low: number;
}

/** Bottles with the attribute before a tendency is reported. */
export const MIN_TENDENCY = 5;
/** |r| at which a tendency is worth a sentence. */
export const TENDENCY_R = 0.3;

/** The attribute for a row, or null when Fragrantica has no votes for it. */
export function attribute(t: ProfileTable, r: number, key: TendencyKey): number | null {
  switch (key) {
    case 'longevity':
      return t.longevity[r] ? t.longevity[r] / 100 : null;
    case 'sillage':
      return t.sillage[r] ? t.sillage[r] / 100 : null;
    case 'rating':
      return t.rating[r] ? t.rating[r] / 100 : null;
    case 'day':
      return t.day[r] >= 0 ? t.day[r] : null;
    case 'cold': {
      const s = t.seasons.subarray(r * 4, r * 4 + 4); // winter, spring, summer, autumn
      const total = s[0] + s[1] + s[2] + s[3];
      return total ? ((s[0] + s[3]) * 100) / total : null;
    }
  }
}

export const TENDENCY_KEYS: TendencyKey[] = ['longevity', 'sillage', 'cold', 'day', 'rating'];

export function tendencies(memberId: string, idx: RankIndex, rows: Map<string, number>, t: ProfileTable): Tendency[] {
  const bottles = rankedRows(memberId, idx, rows);
  const out: Tendency[] = [];
  for (const key of TENDENCY_KEYS) {
    const pts: Array<[number, number]> = [];
    for (const [r, v] of bottles) {
      const a = attribute(t, r, key);
      if (a !== null) pts.push([v, a]);
    }
    if (pts.length < MIN_TENDENCY) continue;
    const n = pts.length;
    const mv = pts.reduce((s, p) => s + p[0], 0) / n;
    const ma = pts.reduce((s, p) => s + p[1], 0) / n;
    let cov = 0;
    let vv = 0;
    let va = 0;
    for (const [v, a] of pts) {
      cov += (v - mv) * (a - ma);
      vv += (v - mv) ** 2;
      va += (a - ma) ** 2;
    }
    if (vv === 0 || va === 0) continue;
    const r = cov / Math.sqrt(vv * va);
    if (Math.abs(r) < TENDENCY_R) continue;
    const hi = pts.filter((p) => p[0] > mv);
    const lo = pts.filter((p) => p[0] < mv);
    const mean = (xs: Array<[number, number]>) => (xs.length ? xs.reduce((s, p) => s + p[1], 0) / xs.length : ma);
    out.push({ key, direction: r > 0 ? 1 : -1, r, count: n, high: mean(hi), low: mean(lo) });
  }
  return out.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
}

/** "You rank long-lasting perfumes higher (3.9 vs 3.1 out of 5)". */
export function tendencyText(x: Tendency, subject = 'You'): string {
  const up = x.direction > 0;
  const verb = subject === 'You' ? 'rank' : 'ranks';
  const f1 = (n: number) => n.toFixed(1);
  switch (x.key) {
    case 'longevity':
      return `${subject} ${verb} ${up ? 'long-lasting' : 'lighter, shorter-lived'} perfumes higher (longevity ${f1(x.high)} vs ${f1(x.low)} of 5)`;
    case 'sillage':
      return `${subject} ${verb} ${up ? 'louder, bigger-sillage' : 'quieter, closer-to-skin'} perfumes higher (sillage ${f1(x.high)} vs ${f1(x.low)} of 4)`;
    case 'cold':
      return `${subject} ${verb} ${up ? 'autumn and winter' : 'spring and summer'} perfumes higher (${Math.round(x.high)}% vs ${Math.round(x.low)}% cold-weather votes)`;
    case 'day':
      return `${subject} ${verb} ${up ? 'daytime' : 'evening'} perfumes higher (${Math.round(x.high)}% vs ${Math.round(x.low)}% daytime votes)`;
    case 'rating':
      return up
        ? `${subject} ${verb} crowd favourites higher (Fragrantica ${f1(x.high)} vs ${f1(x.low)})`
        : `${subject} ${verb} against the crowd: ${subject === 'You' ? 'your' : 'their'} favourites rate ${f1(x.high)} on Fragrantica vs ${f1(x.low)}`;
  }
}
