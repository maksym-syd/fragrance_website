// Recommendations and blind spots from the Fragrantica table's weights. Pure: data in, numbers out.
// A candidate's score is how much the group (or one person) likes the notes and accords it is
// made of, weighted by how strong each one is in it, minus a penalty for anything someone in the
// group strongly dislikes, plus a small nudge for well-rated, well-voted perfumes.
import type { RankIndex } from './overlap';
import { splitConcentration, tableByKey } from './profiles';
import { looseKey } from './reference';
import { PULL } from './taste';
import { MIN_PERSON, personTaste, PRESENT, rankedRows, type PersonTaste, type TagKind, type TagVectors } from './taste-weighted';

/** Accords echo the notes (an oud note comes with an oud accord), so they count half. */
export const ACCORD_FACTOR = 0.5;
/** Mass added to a candidate's weights, so a perfume with one known note can't top the list. */
export const SCORE_DAMP = 0.75;
/** A lift at or below this, with evidence, is a strong dislike that costs candidates. */
export const DISLIKE = -0.7;
/** Weight of the dislike penalty against the liking score. */
export const PENALTY = 1.5;
/** Candidates need at least this many rating votes… */
export const MIN_VOTES = 100;
/** …and this Fragrantica rating (0–5). */
export const MIN_RATING = 3.5;
/** Bayesian rating prior: mean and weight in votes. */
const PRIOR_RATING = 3.9;
const PRIOR_VOTES = 300;
/** How much rating moves the score, per star above the prior. */
export const QUALITY = 0.35;
/**
 * Ratings count up to this many stars (after shrinking); above it, taste decides. Real-data check
 * (2026-12-08): with clashing tastes the group list was ordered by rating alone, topped by a
 * joke page (4.90 from 4,503 votes, the only one >= 4.8 with 1,000+ votes).
 */
export const QUALITY_CAP = 4.5;

export type Audience = { kind: 'group' } | { kind: 'member'; memberId: string };

export interface Preferences {
  /** Per tag: what to add for a candidate that has it at full strength. */
  like: Float32Array;
  /** Per tag: penalty at full strength (0 when nobody strongly dislikes it). */
  dislike: Float32Array;
  /** Who dislikes each penalised tag (member ids), for the explanation. */
  dislikedBy: Map<number, string[]>;
  /** Who likes each tag with lift >= PULL, for "which you all rank high". */
  likedBy: Map<number, string[]>;
  /** Members whose taste counts here. */
  members: string[];
}

/**
 * The group's (or one person's) preference per tag. The group's like is the mean of members'
 * lifts, so one person's love is diluted by friends who haven't met the note. Dislikes are not
 * averaged away: anyone's strong dislike costs a candidate.
 */
export function preferences(tastes: PersonTaste[], audience: Audience, nTags: number): Preferences {
  const pool = audience.kind === 'member' ? tastes.filter((t) => t.memberId === audience.memberId) : tastes;
  const members = pool.filter((t) => t.bottles >= MIN_PERSON);
  const like = new Float32Array(nTags);
  const dislike = new Float32Array(nTags);
  const dislikedBy = new Map<number, string[]>();
  const likedBy = new Map<number, string[]>();
  for (const m of members) {
    for (let t = 0; t < nTags; t++) {
      const l = m.lift[t];
      if (l === 0) continue;
      like[t] += l / members.length;
      if (l >= PULL && m.count[t] >= 2) (likedBy.get(t) ?? likedBy.set(t, []).get(t)!).push(m.memberId);
      if (l <= DISLIKE && m.count[t] >= 2) {
        dislike[t] = Math.max(dislike[t], -l - PULL);
        (dislikedBy.get(t) ?? dislikedBy.set(t, []).get(t)!).push(m.memberId);
      }
    }
  }
  return { like, dislike, dislikedBy, likedBy, members: members.map((m) => m.memberId) };
}

export interface Reason {
  tag: number;
  label: string;
  kind: TagKind;
  /** The tag's weight in the candidate, 0–100. */
  weight: number;
}

export interface Recommendation {
  row: number;
  score: number;
  /** Strongest liked notes/accords, by contribution. */
  why: Reason[];
  /** Who likes the reasons: 'all' when every counted member does, else their ids. */
  likedBy: 'all' | string[];
  /** Disliked notes it still has (weakly), if any. */
  caution: Reason[];
}

/** Bayesian-shrunk rating, so 4.6 from 40 votes doesn't beat 4.3 from 20,000. */
export function shrunkRating(rating100: number, votes: number): number {
  return (rating100 / 100 * votes + PRIOR_RATING * PRIOR_VOTES) / (votes + PRIOR_VOTES);
}

/** Same key as profiles.tableByKey: one perfume's rows share it across concentrations. */
const baseKey = (v: TagVectors, r: number) => looseKey(splitConcentration(v.table.name[r]).name, v.table.brands[v.table.brand[r]]);

/** Rows of the table the room already has, plus every row with the same name and house (other concentrations). */
export function excludedRows(v: TagVectors, roomRows: Iterable<number>): Set<number> {
  const byKey = tableByKey(v.table);
  const out = new Set<number>();
  for (const r of roomRows) {
    out.add(r);
    for (const x of byKey.get(baseKey(v, r)) ?? []) out.add(x);
  }
  return out;
}

/** Scores every row: Float32Array by row, -Infinity for rows that aren't candidates. */
export function scoreAll(v: TagVectors, prefs: Preferences, exclude: Set<number>): Float32Array {
  const t = v.table;
  const out = new Float32Array(t.size).fill(-Infinity);
  const factor = new Float32Array(v.label.length);
  for (let i = 0; i < factor.length; i++) factor[i] = v.kind[i] === 'accord' ? ACCORD_FACTOR : 1;
  for (let r = 0; r < t.size; r++) {
    if (t.votes[r] < MIN_VOTES || t.rating[r] < MIN_RATING * 100 || exclude.has(r)) continue;
    let like = 0;
    let bad = 0;
    let mass = 0;
    for (let i = v.rowStart[r]; i < v.rowStart[r + 1]; i++) {
      const tag = v.rowTag[i];
      const w = v.rowW[i] * factor[tag];
      like += w * prefs.like[tag];
      bad += w * prefs.dislike[tag];
      mass += w;
    }
    out[r] = (like - PENALTY * bad) / (mass + SCORE_DAMP) + QUALITY * (Math.min(QUALITY_CAP, shrunkRating(t.rating[r], t.votes[r])) - PRIOR_RATING);
  }
  return out;
}

/**
 * The best candidates nobody in the room has, with reasons. `tastes` are every member's
 * personTaste; `roomRows` the rows the room's bottles resolved to.
 */
export function recommend(v: TagVectors, tastes: PersonTaste[], audience: Audience, roomRows: Iterable<number>, limit = 8): Recommendation[] {
  const prefs = preferences(tastes, audience, v.label.length);
  if (prefs.members.length === 0) return [];
  const scores = scoreAll(v, prefs, excludedRows(v, roomRows));
  // Partial selection: keep the best `limit * 3` (dupes by name get skipped below).
  const keep = Math.min(v.table.size, limit * 3);
  const best: number[] = [];
  for (let r = 0; r < scores.length; r++) {
    const s = scores[r];
    if (s === -Infinity) continue;
    if (best.length < keep) {
      best.push(r);
      if (best.length === keep) best.sort((a, b) => scores[b] - scores[a]);
    } else if (s > scores[best[keep - 1]]) {
      let i = keep - 1;
      while (i > 0 && scores[best[i - 1]] < s) i--;
      best.splice(i, 0, r);
      best.pop();
    }
  }
  best.sort((a, b) => scores[b] - scores[a] || a - b);
  const out: Recommendation[] = [];
  const seen = new Set<string>();
  for (const r of best) {
    if (out.length >= limit) break;
    const k = baseKey(v, r);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(explain(v, prefs, r, scores[r]));
  }
  return out;
}

function explain(v: TagVectors, prefs: Preferences, r: number, score: number): Recommendation {
  const why: Array<Reason & { c: number }> = [];
  const caution: Reason[] = [];
  for (let i = v.rowStart[r]; i < v.rowStart[r + 1]; i++) {
    const tag = v.rowTag[i];
    const w = v.rowW[i];
    const reason = { tag, label: v.label[tag], kind: v.kind[tag], weight: Math.round(w * 100) };
    const c = w * prefs.like[tag] * (v.kind[tag] === 'accord' ? ACCORD_FACTOR : 1);
    if (prefs.like[tag] >= PULL / 2 && c > 0.1) why.push({ ...reason, c });
    if (prefs.dislike[tag] > 0) caution.push(reason);
  }
  why.sort((a, b) => b.c - a.c);
  // An accord that repeats a listed family ("oud" after Oud) adds nothing to the sentence.
  const tags = new Set<number>();
  const reasons: Reason[] = [];
  for (const x of why) {
    if (tags.has(v.twin[x.tag])) continue;
    tags.add(x.tag);
    reasons.push({ tag: x.tag, label: x.label, kind: x.kind, weight: x.weight });
    if (reasons.length === 2) break;
  }
  const likers = new Set<string>();
  for (const x of reasons) for (const m of prefs.likedBy.get(x.tag) ?? []) likers.add(m);
  const likedBy = prefs.members.length > 1 && prefs.members.every((m) => likers.has(m)) ? 'all' : [...likers];
  return { row: r, score, why: reasons, likedBy, caution };
}

const strength = (w: number) => (w >= 70 ? 'strong ' : w >= 40 ? '' : 'a touch of ');

/** "Strong oud and saffron, which you all rank high". `nameOf` names members; `meId` reads as "you". */
export function whyText(rec: Recommendation, audience: Audience, nameOf: (id: string) => string, meId: string): string {
  if (rec.why.length === 0) {
    // No liked note carries it: it's here for its rating and for avoiding everyone's dislikes.
    if (audience.kind === 'member') return 'A well-rated pick close to what you rank high';
    return rec.caution.length ? 'Well rated; no shared favourite in it' : 'Well rated, with nothing anyone here strongly dislikes';
  }
  const [a, b] = rec.why;
  const term = (x: Reason) => (x.kind === 'accord' ? `${x.label} accord` : x.label.toLowerCase());
  let what = `${strength(a.weight)}${term(a)}`;
  if (b) what += ` and ${b.weight >= 70 && a.weight < 70 ? 'strong ' : ''}${term(b)}`;
  what = what[0].toUpperCase() + what.slice(1);
  let who: string;
  if (audience.kind === 'member') who = audience.memberId === meId ? 'which you rank high' : `which ${nameOf(audience.memberId)} ranks high`;
  else if (rec.likedBy === 'all') who = 'which you all rank high';
  else if (rec.likedBy.length === 0) who = 'close to what the group ranks high';
  else {
    const names = rec.likedBy.map((id) => (id === meId ? 'you' : nameOf(id)));
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    who = `which ${list} ${names.length === 1 && names[0] !== 'you' ? 'ranks' : 'rank'} high`;
  }
  return `${what}, ${who}`;
}

// ---------------------------------------------------------------------------
// Shared blind spots
// ---------------------------------------------------------------------------

export interface BlindSpot {
  tag: number;
  label: string;
  kind: TagKind;
  /** Share of the whole table where it is clearly present, 0–1. */
  prevalence: number;
  /** Room bottles (ranked by anyone, resolved) where it is clearly present. */
  tried: number;
  /** How many you'd expect from the table's share. */
  expected: number;
  /** A well-rated perfume where it is front and centre, or null. */
  pick: number | null;
}

/** Expected count before a tag can be a blind spot (needs a room of some size). */
export const BLIND_MIN_EXPECTED = 1.5;
/** Tried at most this share of the expected count. */
export const BLIND_RATIO = 0.25;

/**
 * Notes and accords common across Fragrantica that the room has hardly ranked anything with.
 * `roomRows` are the rows behind every resolved bottle anyone ranked.
 */
export function blindSpots(v: TagVectors, roomRows: number[], limit = 4): BlindSpot[] {
  const n = roomRows.length;
  if (n === 0) return [];
  const tried = new Uint32Array(v.label.length);
  for (const r of roomRows) for (let i = v.rowStart[r]; i < v.rowStart[r + 1]; i++) if (v.rowW[i] >= PRESENT) tried[v.rowTag[i]]++;
  const spots: BlindSpot[] = [];
  for (let tag = 0; tag < v.label.length; tag++) {
    const expected = v.prevalence[tag] * n;
    if (expected < BLIND_MIN_EXPECTED || tried[tag] > expected * BLIND_RATIO) continue;
    // A family's twin accord (or vice versa) says the same thing: keep the first seen.
    if (v.twin[tag] >= 0 && spots.some((s) => s.tag === v.twin[tag])) continue;
    spots.push({ tag, label: v.label[tag], kind: v.kind[tag], prevalence: v.prevalence[tag], tried: tried[tag], expected, pick: null });
  }
  spots.sort((a, b) => b.expected - b.tried - (a.expected - a.tried) || a.label.localeCompare(b.label));
  const chosen = spots.slice(0, limit);
  const exclude = excludedRows(v, roomRows);
  for (const s of chosen) s.pick = bestWith(v, s.tag, exclude);
  return chosen;
}

/** The best-rated well-voted row where the tag is at least 0.6, else null. */
export function bestWith(v: TagVectors, tag: number, exclude: Set<number>): number | null {
  const t = v.table;
  let best = -1;
  let bestScore = -Infinity;
  for (let r = 0; r < t.size; r++) {
    if (exclude.has(r) || t.votes[r] < MIN_VOTES) continue;
    for (let i = v.rowStart[r]; i < v.rowStart[r + 1]; i++) {
      if (v.rowTag[i] !== tag) continue;
      if (v.rowW[i] >= 0.6) {
        const s = shrunkRating(t.rating[r], t.votes[r]) + 0.3 * v.rowW[i];
        if (s > bestScore) {
          bestScore = s;
          best = r;
        }
      }
      break;
    }
  }
  return best < 0 ? null : best;
}

/** Every member's weighted taste, for recommend(). */
export function allTastes(memberIds: string[], idx: RankIndex, rows: Map<string, number>, v: TagVectors): PersonTaste[] {
  return memberIds.map((id) => personTaste(id, idx, rows, v));
}

/** Rows behind every resolved bottle anyone in the room ranked. */
export function rankedRoomRows(idx: RankIndex, rows: Map<string, number>): number[] {
  const out = new Set<number>();
  for (const id of idx.keys()) for (const [r] of rankedRows(id, idx, rows)) out.add(r);
  return [...out];
}
