import { describe, expect, it } from 'vitest';
import { NOTE_MAP, NOTE_MAP_ENTRIES, toParfumoNote, toParfumoNotes } from './note-map';
import { normalizeNote } from './overlap';

describe('note-map', () => {
  it('stores Parfumo spellings for clear equivalents', () => {
    expect(toParfumoNote('Agarwood (Oud)')).toBe('oud');
    expect(toParfumoNote('Lily-of-the-Valley')).toBe('lily of the valley');
    expect(toParfumoNote('Black Currant')).toBe('blackcurrant');
    expect(toParfumoNote('  Olibanum ')).toBe('frankincense');
    expect(toParfumoNote('Mandarin')).toBe('mandarin orange');
  });

  it('keeps narrower or unknown notes as Fragrantica names them, lowercased', () => {
    for (const n of ['Rose Petals', 'Vanilla Bean', 'Madagascar Vanilla', 'Priprioca', 'Whipped Cream', 'Constructor']) {
      expect(toParfumoNote(n)).toBe(normalizeNote(n));
    }
    expect(toParfumoNote('constructor')).toBe('constructor'); // no prototype lookups
  });

  it('merges duplicates a mapping creates, keeping order', () => {
    expect(toParfumoNotes(['Agarwood', 'Rose', 'Agarwood (Oud)', 'oud'])).toEqual(['oud', 'rose']);
  });

  it('is a clean table: lowercased, not chained, no key listed twice', () => {
    const keys = NOTE_MAP_ENTRIES.map(([f]) => f);
    expect(new Set(keys).size).toBe(keys.length);
    for (const [f, t] of NOTE_MAP_ENTRIES) {
      expect(f).toBe(normalizeNote(f));
      expect(t).toBe(normalizeNote(t));
      expect(NOTE_MAP[t]).toBeUndefined();
    }
  });
});
