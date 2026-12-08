import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Owned, Wear } from '../lib/profile';
import type { ShelfState } from '../lib/shelf';
import { ShelfControl, shelfSummary, type ShelfActions } from './Shelf';

const ok = async () => ({ ok: true });
const actions: ShelfActions = { addWant: ok, removeWant: ok, addOwned: ok, removeOwned: ok, addWear: ok, removeWear: ok };
const target = { kind: 'fid' as const, fid: 42, name: 'Lira', house: 'Xerjoff' };
const owned = { id: 'o1', kind: 'decant' } as Owned;
const worn = { id: 'x1', note: 'rainy day' } as Wear;
const state = (p: Partial<ShelfState> = {}): ShelfState => ({ tier: null, showWant: true, ...p });
const render = (s: ShelfState, inline = false) => renderToStaticMarkup(<ShelfControl target={target} state={s} actions={actions} inline={inline} />);
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('shelfSummary', () => {
  it('says what I have and whether I wore it today', () => {
    expect(shelfSummary({})).toBe('Have / wear');
    expect(shelfSummary({ owned })).toBe('Decant');
    expect(shelfSummary({ worn })).toBe('Worn today');
    expect(shelfSummary({ owned, worn })).toBe('Decant · worn today');
  });
});

describe('ShelfControl', () => {
  it('closed: the Want toggle and a collapsed menu button, both naming the perfume', () => {
    const html = render(state());
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-expanded="false"');
    expect(text(html)).toContain('Want to smell Lira');
    expect(text(html)).toContain('Have / wear : Lira');
    expect(html).not.toContain('shelf-panel');
  });

  it('hides Want to smell once I own it, and shows the kind on the button', () => {
    const html = render(state({ owned, showWant: false }));
    expect(text(html)).not.toContain('Want to smell');
    expect(html).toContain('shelf-trigger is-on');
    expect(text(html)).toContain('Decant : Lira');
  });

  it('inline (tier sheet): kinds as pressed buttons, remove, and the wear form with a 140-character note', () => {
    const html = render(state({ owned, showWant: false }), true);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Decant</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Full bottle</);
    expect(text(html)).toContain('Remove Lira from my collection');
    expect(html).toContain('maxLength="140"');
    expect(text(html)).toContain('Note about wearing Lira today (optional)');
    expect(text(html)).toContain('Wearing it today : Lira');
  });

  it('worn today: says so with the note and a quick undo', () => {
    const t = text(render(state({ worn }), true));
    expect(t).toContain('Worn today : Lira');
    expect(t).toContain('“rainy day”');
    expect(t).toContain('Undo wearing Lira today');
    expect(t).not.toContain('Wearing it today');
  });
});
