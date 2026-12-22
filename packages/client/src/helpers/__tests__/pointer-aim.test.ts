import { describe, expect, it } from 'vitest';
import { aimOf, LOOK_AHEAD_MS } from '../pointer-aim.js';

const at = (x: number, y: number, time: number) => ({ x, y, time });

describe('aimOf', () => {
  it('looks ahead on the vertical only, for stacked rows', () => {
    // 0.2 px/ms right and down
    expect(aimOf(at(100, 100, 1000), at(104, 104, 1020))).toEqual({
      x: 104,
      y: 104 + 0.2 * LOOK_AHEAD_MS,
    });
  });

  it('looks ahead on both axes when asked to', () => {
    expect(aimOf(at(100, 100, 1000), at(104, 98, 1020), 'xy')).toEqual({
      x: 104 + 0.2 * LOOK_AHEAD_MS,
      y: 98 - 0.1 * LOOK_AHEAD_MS,
    });
  });

  it('aims nowhere for a sweep, a first sample or a move after a pause', () => {
    expect(aimOf(at(0, 0, 1000), at(100, 0, 1020), 'xy')).toBeNull();
    expect(aimOf(null, at(0, 0, 1000), 'xy')).toBeNull();
    expect(aimOf(at(0, 0, 1000), at(4, 0, 1500), 'xy')).toBeNull();
  });
});
