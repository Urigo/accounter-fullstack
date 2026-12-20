import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REST_MS } from '../../../helpers/pointer-aim.js';
import { prefetchAll, TAB_ATTRIBUTE, usePrefetchTabs } from '../use-prefetch-tabs.js';

const TABS = ['contact', 'charges', 'ledger', 'balance'] as const;

/** Each tab's prefetches, and a way to let one finish. */
let started: string[];
let finish: Map<string, () => void>;
const prefetchOf = (tab: string) => () => {
  started.push(tab);
  return new Promise<void>(resolve => finish.set(tab, resolve));
};

function Bar({ active }: { active: string }): ReactElement {
  const handlers = usePrefetchTabs(prefetchOf, active);
  return (
    <div {...handlers} data-testid="bar">
      {TABS.map(tab => (
        <button key={tab} type="button" {...{ [TAB_ATTRIBUTE]: tab }}>
          {tab}
        </button>
      ))}
    </div>
  );
}

let container: HTMLDivElement;
let root: Root;
const trigger = (tab: string) =>
  container.querySelector(`[${TAB_ATTRIBUTE}="${tab}"]`) as HTMLButtonElement;

/**
 * The bar spans x 0–400 at y 0–40, a trigger per 100 px. happy-dom lays nothing out, so the test
 * says where things are.
 */
function layOut(): void {
  const bar = container.querySelector('[data-testid="bar"]') as HTMLElement;
  bar.getBoundingClientRect = () => ({ left: 0, right: 400, top: 0, bottom: 40 }) as DOMRect;
  document.elementFromPoint = (x: number, y: number) =>
    y >= 0 && y <= 40 && x >= 0 && x < 400 ? trigger(TABS[Math.floor(x / 100)]) : document.body;
}

function move(x: number, y: number, time: number, pointerType = 'mouse'): void {
  const event = new PointerEvent('pointermove', { clientX: x, clientY: y, pointerType });
  Object.defineProperty(event, 'timeStamp', { value: time });
  act(() => {
    document.dispatchEvent(event);
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  started = [];
  finish = new Map();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<Bar active="contact" />));
  layOut();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('usePrefetchTabs', () => {
  it('prefetches the tab the pointer heads for, from below the bar', () => {
    // Up and to the right, (0.2, -0.4) px/ms. Far below, 150 ms ahead is still under the bar.
    move(100, 200, 1000);
    move(104, 192, 1020);
    expect(started).toEqual([]);
    // Closer, 150 ms ahead is (134, 2): the charges trigger.
    move(100, 70, 1100);
    move(104, 62, 1120);
    expect(started).toEqual(['charges']);
  });

  it('fetches nothing for the tabs a fast sweep passes over, then the one it stops on', () => {
    move(0, 20, 1000);
    move(60, 20, 1010);
    move(120, 20, 1020);
    move(180, 20, 1030);
    move(240, 20, 1040);
    expect(started).toEqual([]);

    act(() => vi.advanceTimersByTime(REST_MS));
    expect(started).toEqual(['ledger']);
  });

  it('never prefetches the active tab, or one already on its way', () => {
    move(50, 20, 1000);
    act(() => vi.advanceTimersByTime(REST_MS));
    move(150, 20, 2000);
    act(() => vi.advanceTimersByTime(REST_MS));
    move(152, 20, 3000);
    act(() => vi.advanceTimersByTime(REST_MS));

    expect(started).toEqual(['charges']);
  });

  it('keeps at most two prefetches waiting', async () => {
    act(() => trigger('charges').focus());
    act(() => trigger('ledger').focus());
    act(() => trigger('balance').focus());
    expect(started).toEqual(['charges', 'ledger']);

    await act(async () => finish.get('charges')?.());
    act(() => trigger('ledger').focus());
    act(() => trigger('balance').focus());
    expect(started).toEqual(['charges', 'ledger', 'balance']);
  });

  it('prefetches a tab a touch presses, but not on the move of a touch', () => {
    move(150, 20, 1000, 'touch');
    act(() => vi.advanceTimersByTime(REST_MS));
    expect(started).toEqual([]);

    act(() => {
      trigger('ledger').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    });
    expect(started).toEqual(['ledger']);
  });
});

describe('prefetchAll', () => {
  it('waits for the requests that were sent, and is null when none was', async () => {
    expect(prefetchAll(null, null)).toBeNull();
    await expect(prefetchAll(Promise.resolve(1), null)).resolves.toEqual([1]);
  });
});
