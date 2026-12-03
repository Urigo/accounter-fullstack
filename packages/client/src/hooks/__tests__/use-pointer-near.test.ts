import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isWithin, usePointerNear } from '../use-pointer-near.js';

/** Where the watched element sits on the page: 20 px high, 200 px down. */
const RECT = { top: 200, bottom: 220 };

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

type Options = Parameters<typeof usePointerNear>[1];

/** Mounts a block with the watched element in it, and returns the two. */
function mount(
  onNear: () => void,
  options?: Options,
): { block: HTMLElement; target: HTMLElement; rerender: (options?: Options) => void } {
  function Harness({ options: current }: { options?: Options }): React.ReactElement {
    const ref = usePointerNear<HTMLDivElement>(onNear, current);
    return React.createElement(
      'section',
      null,
      React.createElement('div', { ref, 'data-testid': 'target' }),
    );
  }
  const render = (current?: Options): void =>
    act(() => root.render(React.createElement(Harness, { options: current })));
  render(options);
  const target = container.querySelector<HTMLElement>('[data-testid="target"]')!;
  target.getBoundingClientRect = () => ({ ...RECT }) as DOMRect;
  return { block: target.parentElement!, target, rerender: render };
}

/** The pointer moves to height `y`, over `over`. */
function move(over: HTMLElement, y: number, pointerType = 'mouse'): void {
  over.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: y, pointerType }));
}

function leave(block: HTMLElement): void {
  block.dispatchEvent(new PointerEvent('pointerleave'));
}

describe('isWithin', () => {
  it('counts the element itself and the margin on either side of it', () => {
    expect(isWithin(RECT, 210, 0)).toBe(true);
    expect(isWithin(RECT, 136, 64)).toBe(true);
    expect(isWithin(RECT, 284, 64)).toBe(true);
    expect(isWithin(RECT, 135, 64)).toBe(false);
    expect(isWithin(RECT, 285, 64)).toBe(false);
  });
});

describe('usePointerNear', () => {
  it('calls back once the pointer has stayed near the element', () => {
    const onNear = vi.fn<() => void>();
    const { block } = mount(onNear);

    move(block, 160);
    vi.advanceTimersByTime(99);
    expect(onNear).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onNear).toHaveBeenCalledTimes(1);
  });

  it('counts the time from the first move near it, however many follow', () => {
    const onNear = vi.fn<() => void>();
    const { block, target } = mount(onNear);

    move(block, 160);
    vi.advanceTimersByTime(60);
    move(target, 205);
    vi.advanceTimersByTime(40);

    expect(onNear).toHaveBeenCalledTimes(1);
  });

  it('does not call back for a pointer elsewhere in the block', () => {
    const onNear = vi.fn<() => void>();
    const { block } = mount(onNear);

    move(block, 100);
    vi.advanceTimersByTime(1000);

    expect(onNear).not.toHaveBeenCalled();
  });

  it('does not call back for a pointer that only passes by', () => {
    const onNear = vi.fn<() => void>();
    const { block } = mount(onNear);

    move(block, 160);
    vi.advanceTimersByTime(50);
    move(block, 100);
    vi.advanceTimersByTime(1000);

    expect(onNear).not.toHaveBeenCalled();
  });

  it('does not call back for a pointer that left the block', () => {
    const onNear = vi.fn<() => void>();
    const { block } = mount(onNear);

    move(block, 160);
    vi.advanceTimersByTime(50);
    leave(block);
    vi.advanceTimersByTime(1000);

    expect(onNear).not.toHaveBeenCalled();
  });

  it('starts counting again when the pointer comes back', () => {
    const onNear = vi.fn<() => void>();
    const { block } = mount(onNear);

    move(block, 160);
    vi.advanceTimersByTime(50);
    move(block, 100);
    move(block, 160);
    vi.advanceTimersByTime(99);
    expect(onNear).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onNear).toHaveBeenCalledTimes(1);
  });

  it('ignores a finger, which scrolls rather than approaches', () => {
    const onNear = vi.fn<() => void>();
    const { block } = mount(onNear);

    move(block, 210, 'touch');
    vi.advanceTimersByTime(1000);

    expect(onNear).not.toHaveBeenCalled();
  });

  it('takes its margin and its wait from the options', () => {
    const onNear = vi.fn<() => void>();
    const { block } = mount(onNear, { margin: 10, dwellMs: 300 });

    move(block, 160);
    vi.advanceTimersByTime(1000);
    expect(onNear).not.toHaveBeenCalled();

    move(block, 195);
    vi.advanceTimersByTime(299);
    expect(onNear).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onNear).toHaveBeenCalledTimes(1);
  });

  it('stops watching once it is turned off, a wait under way included', () => {
    const onNear = vi.fn<() => void>();
    const { block, rerender } = mount(onNear);

    move(block, 160);
    vi.advanceTimersByTime(50);
    rerender({ enabled: false });
    vi.advanceTimersByTime(1000);
    move(block, 160);
    vi.advanceTimersByTime(1000);

    expect(onNear).not.toHaveBeenCalled();
  });

  it('stops a wait under way when the element goes away', () => {
    const onNear = vi.fn<() => void>();
    const { block } = mount(onNear);

    move(block, 160);
    act(() => root.render(null));
    vi.advanceTimersByTime(1000);

    expect(onNear).not.toHaveBeenCalled();
  });
});
