import { describe, expect, it } from 'vitest';
import { mergeNotes, parseWeighted } from '../../scripts/lib/fragrantica';

describe('parseWeighted', () => {
  it('splits on the last colon, so names may contain colons', () => {
    expect(parseWeighted('Rose: Damask:10|Oud:100')).toEqual([{ name: 'Rose: Damask', weight: 10 }, { name: 'Oud', weight: 100 }]);
    expect(parseWeighted('')).toEqual([]);
  });

  it('rejects entries without a weight', () => {
    expect(() => parseWeighted('Rose:abc')).toThrow();
    expect(() => parseWeighted('Rose')).toThrow();
    expect(() => parseWeighted('Rose:101')).toThrow();
  });
});

describe('mergeNotes', () => {
  it('keeps the highest weight and its position when a note repeats', () => {
    const m = mergeNotes([['t', [{ name: 'Oud', weight: 70 }]], ['b', [{ name: 'Oud', weight: 80 }]], ['m', [{ name: 'Rose', weight: 5 }]]]);
    expect(m.get('Oud')).toEqual({ weight: 80, position: 'b' });
    expect(m.get('Rose')).toEqual({ weight: 5, position: 'm' });
  });
});
