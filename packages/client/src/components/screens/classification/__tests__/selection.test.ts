import { describe, expect, it } from 'vitest';
import { nextSelection } from '../utils/selection.js';

const ids = ['a', 'b', 'c', 'd', 'e'];

describe('nextSelection', () => {
  it('toggles a row on a plain click', () => {
    expect([...nextSelection(new Set(), ids, null, 'b', false)]).toEqual(['b']);
    expect([...nextSelection(new Set(['b']), ids, 'b', 'b', false)]).toEqual([]);
  });

  it('adds the range from the anchor on shift-click, in either direction', () => {
    expect([...nextSelection(new Set(['b']), ids, 'b', 'd', true)].sort()).toEqual(['b', 'c', 'd']);
    expect([...nextSelection(new Set(['d']), ids, 'd', 'b', true)].sort()).toEqual(['b', 'c', 'd']);
  });

  it('keeps what was already selected outside the range', () => {
    expect([...nextSelection(new Set(['a', 'c']), ids, 'c', 'e', true)].sort()).toEqual([
      'a',
      'c',
      'd',
      'e',
    ]);
  });

  it('is a plain click without a usable anchor', () => {
    expect([...nextSelection(new Set(), ids, null, 'c', true)]).toEqual(['c']);
    expect([...nextSelection(new Set(), ids, 'gone', 'c', true)]).toEqual(['c']);
  });

  it('never adds rows that cannot be selected to a range', () => {
    const canSelect = (id: string): boolean => id !== 'c';
    expect([...nextSelection(new Set(['a']), ids, 'a', 'e', true, canSelect)].sort()).toEqual([
      'a',
      'b',
      'd',
      'e',
    ]);
  });

  it('does not change the set it was given', () => {
    const before = new Set(['a']);
    nextSelection(before, ids, 'a', 'c', true);
    expect([...before]).toEqual(['a']);
  });
});
