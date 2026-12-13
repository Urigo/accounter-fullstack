import { describe, expect, it } from 'vitest';
import { aimOf } from '../prefetch-on-approach.js';

const at = (x: number, y: number, time: number) => ({ x, y, time });

describe('aimOf', () => {
  it('aims nowhere while there is nothing to tell the pointer\'s motion from', () => {
    // It has just entered the list. If it stays, it counts as resting, which is handled apart.
    expect(aimOf(null, at(300, 200, 1000))).toBeNull();
  });

  it('aims ahead of a pointer moving down, by where it will be shortly', () => {
    // 20 px in 50 ms: 0.4 px/ms, so 60 px further in the 150 ms it looks ahead.
    expect(aimOf(at(300, 200, 1000), at(300, 220, 1050))).toEqual({ x: 300, y: 280 });
  });

  it('aims behind the pointer when it moves up', () => {
    expect(aimOf(at(300, 220, 1000), at(300, 200, 1050))).toEqual({ x: 300, y: 140 });
  });

  it('aims at the row the pointer is in when it moves along it', () => {
    // Towards the expand button at the end of the row: the row ahead is the row it is in.
    expect(aimOf(at(300, 200, 1000), at(340, 200, 1050))).toEqual({ x: 340, y: 200 });
  });

  it('aims nowhere when the pointer is crossing the list', () => {
    // 200 px in 50 ms.
    expect(aimOf(at(300, 100, 1000), at(300, 300, 1050))).toBeNull();
    // Fast sideways counts too: it is on its way somewhere else.
    expect(aimOf(at(100, 200, 1000), at(400, 200, 1050))).toBeNull();
  });

  it('takes a move after a pause as a fresh start', () => {
    // A long gap would read as a very slow move; the pointer simply rested in between.
    expect(aimOf(at(300, 200, 1000), at(300, 260, 1500))).toBeNull();
  });

  it('does not divide by a gap of no time', () => {
    expect(aimOf(at(300, 200, 1000), at(300, 260, 1000))).toBeNull();
  });
});
