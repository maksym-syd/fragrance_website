// "Smells like X": perfumes the Fragrantica community says remind them of X, then perfumes whose
// notes and accords are closest to X's. Pure apart from a per-table cache of vector norms.
import { familiesForTable } from './families';
import type { ProfileTable } from './fragrantica-format';

export interface SimilarHit {
  row: number;
  /** "community": a "reminds me of" link (either direction); "notes": by note/accord similarity only. */
  source: 'community' | 'notes';
  /** Community up / down votes (both directions added up); 0 for "notes". */
  up: number;
  down: number;
  /** Note/accord cosine similarity, 0–1. */
  score: number;
}

/**
 * Feature weights. Families make "Cambodian Oud" and "Agarwood (Oud)" count as alike; exact notes
 * add a little on top; accords describe the overall smell and weigh as much as families.
 */
export const WEIGHTS = { note: 0.5, family: 1, accord: 1 };
/**
 * "similar notes" hits need at least this score… On the real table the 300th-best match of a
 * popular perfume scores about 0.6–0.67, so a lower floor never bound; this one drops the
 * weakest when filters thin the list out.
 */
export const MIN_SCORE = 0.6;
/**
 * Among "similar notes" hits, a perfume with 10× the votes ranks as if it scored this much
 * higher, so a known 0.80 match edges out an obscure 0.84 one. The shown % stays the raw score.
 */
export const KNOWN_BONUS = 0.02;
/** …and at most this many are kept (community links come on top). */
export const MAX_NOTES_HITS = 300;

interface Vectors {
  famIndex: Map<string, number>;
  /** Offsets of the feature blocks: notes, then families, then accords. */
  famBase: number;
  accBase: number;
  dims: number;
  norm: Float32Array;
}

const cache = new WeakMap<ProfileTable, Vectors>();

/** Calls `emit(feature, value)` for every feature of a row. Families take their strongest member. */
function features(t: ProfileTable, v: Pick<Vectors, 'famIndex' | 'famBase' | 'accBase'>, row: number, emit: (f: number, x: number) => void, scratch: Map<number, number>) {
  const fams = familiesForTable(t);
  scratch.clear();
  for (let i = t.noteStart[row]; i < t.noteStart[row + 1]; i++) {
    const w = t.noteW[i] / 100;
    if (!w) continue;
    emit(t.noteId[i], w * WEIGHTS.note);
    for (const fid of fams.ofNote[t.noteId[i]]) {
      const f = v.famBase + v.famIndex.get(fid)!;
      if (w > (scratch.get(f) ?? 0)) scratch.set(f, w);
    }
  }
  for (const [f, w] of scratch) emit(f, w * WEIGHTS.family);
  for (let i = t.accStart[row]; i < t.accStart[row + 1]; i++) emit(v.accBase + t.accId[i], (t.accS[i] / 100) * WEIGHTS.accord);
}

function vectors(t: ProfileTable): Vectors {
  const hit = cache.get(t);
  if (hit) return hit;
  const fams = familiesForTable(t);
  const famIndex = new Map(fams.families.map((f, i) => [f.id, i]));
  const famBase = t.notes.length;
  const accBase = famBase + fams.families.length;
  const v = { famIndex, famBase, accBase, dims: accBase + t.accords.length, norm: new Float32Array(t.size) };
  const scratch = new Map<number, number>();
  for (let r = 0; r < t.size; r++) {
    let sq = 0;
    features(t, v, r, (_, x) => (sq += x * x), scratch);
    v.norm[r] = Math.sqrt(sq);
  }
  cache.set(t, v);
  return v;
}

/** Cosine similarity of two rows' note/family/accord vectors, 0–1. */
export function noteSimilarity(t: ProfileTable, a: number, b: number): number {
  return scoreAll(t, a, [b])[0];
}

function scoreAll(t: ProfileTable, target: number, rows: Iterable<number> | null): Float32Array {
  const v = vectors(t);
  const dense = new Float32Array(v.dims);
  const scratch = new Map<number, number>();
  features(t, v, target, (f, x) => (dense[f] += x), scratch);
  const tn = v.norm[target];
  const list = rows ? [...rows] : null;
  const n = list ? list.length : t.size;
  const out = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const r = list ? list[k] : k;
    if (!tn || !v.norm[r]) continue;
    let dot = 0;
    features(t, v, r, (f, x) => (dot += dense[f] * x), scratch);
    out[k] = Math.min(1, dot / (tn * v.norm[r]));
  }
  return out;
}

/** Community links of a row in both directions ("X reminds of Y" and "Y reminds of X"), votes added up. */
export function communityLinks(t: ProfileTable, row: number): Map<number, { up: number; down: number }> {
  const out = new Map<number, { up: number; down: number }>();
  const add = (r: number, up: number, down: number) => {
    if (r === row) return;
    const cur = out.get(r) ?? { up: 0, down: 0 };
    out.set(r, { up: cur.up + up, down: cur.down + down });
  };
  for (let i = t.simStart[row]; i < t.simStart[row + 1]; i++) add(t.simRow[i], t.simUp[i], t.simDown[i]);
  // Reverse links: scan the whole stream (small: a few links per row).
  for (let r = 0; r < t.size; r++) {
    for (let i = t.simStart[r]; i < t.simStart[r + 1]; i++) if (t.simRow[i] === row) add(r, t.simUp[i], t.simDown[i]);
  }
  return out;
}

/**
 * Perfumes that smell like `row`: community links first (most up votes, then score), then the
 * closest by notes and accords (score >= MIN_SCORE, at most MAX_NOTES_HITS, ranked by score with
 * a small KNOWN_BONUS for well-voted perfumes). Never the row itself.
 */
export function similarTo(t: ProfileTable, row: number, opts: { minScore?: number; max?: number } = {}): SimilarHit[] {
  const minScore = opts.minScore ?? MIN_SCORE;
  const max = opts.max ?? MAX_NOTES_HITS;
  const scores = scoreAll(t, row, null);
  const links = communityLinks(t, row);
  const community: SimilarHit[] = [...links].map(([r, l]) => ({ row: r, source: 'community', up: l.up, down: l.down, score: scores[r] }));
  community.sort((a, b) => b.up - a.up || b.score - a.score || t.id[a.row] - t.id[b.row]);
  const notes: SimilarHit[] = [];
  for (let r = 0; r < t.size; r++) {
    if (r === row || links.has(r) || scores[r] < minScore) continue;
    notes.push({ row: r, source: 'notes', up: 0, down: 0, score: scores[r] });
  }
  const rankOf = (h: SimilarHit) => h.score + KNOWN_BONUS * Math.log10(Math.max(1, t.votes[h.row]));
  notes.sort((a, b) => rankOf(b) - rankOf(a) || t.votes[b.row] - t.votes[a.row] || t.id[a.row] - t.id[b.row]);
  return [...community, ...notes.slice(0, max)];
}
