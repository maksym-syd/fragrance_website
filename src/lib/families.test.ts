import { describe, expect, it } from 'vitest';
import { buildFamilies, headBase, slugify } from './families';

describe('families', () => {
  const bases = new Map([['rose', 'Rose'], ['oud', 'Oud'], ['vanilla', 'Vanilla'], ['orange', 'Orange']]);

  it('uses the head noun, parentheses and skips form words', () => {
    expect(headBase('Bulgarian Rose', bases)).toBe('Rose');
    expect(headBase('Agarwood (Oud)', bases)).toBe('Oud');
    expect(headBase('Vanilla Absolute', bases)).toBe('Vanilla');
    expect(headBase('Orange Blossom', bases)).toBeNull();
    expect(headBase('Rosewood', bases)).toBeNull();
    expect(headBase('Cloudberry', bases)).toBeNull();
  });

  it('applies aliases and exclusions and drops one-member families', () => {
    const counts = new Map([
      ['Rose', 900], ['Turkish Rose', 50], ['Rock rose', 30], ['Rose Petals', 10], ['Baie Rose', 5],
      ['Agarwood (Oud)', 500], ['Agarwood', 100], ['Indian Oud', 20], ['Cloudberry', 9],
      ['Orange', 300], ['Mock Orange', 4], ['Lily-of-the-Valley', 400], ['Lily', 300],
    ]);
    const fams = buildFamilies(counts, ['oud', 'rose']);
    const by = Object.fromEntries(fams.map((f) => [f.id, f]));
    expect(by.oud).toEqual({ id: 'oud', label: 'Oud', members: ['Agarwood (Oud)', 'Agarwood', 'Indian Oud'], accord: 'oud' });
    expect(by.rose.members).toEqual(['Rose', 'Turkish Rose', 'Rose Petals']);
    expect(by.orange).toBeUndefined(); // Mock Orange excluded, so Orange alone
    expect(by.lily).toBeUndefined(); // Lily-of-the-Valley is its own word
  });
});

describe('slugify', () => {
  it('makes ASCII file names', () => {
    expect(slugify('Agarwood (Oud)')).toBe('agarwood-oud');
    expect(slugify('Fleur d’Oranger Crème')).toBe('fleur-d-oranger-creme');
    expect(slugify('沉香')).toBe('note');
  });
});
