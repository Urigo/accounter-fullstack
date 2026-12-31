import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDebouncedValue } from '../use-debounced-value.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function Probe({ value }: { value: string }) {
  return <span>{useDebouncedValue(value, 300)}</span>;
}

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('useDebouncedValue', () => {
  it('follows the value only once it has stopped changing for the delay', () => {
    act(() => root.render(<Probe value="a" />));
    expect(container.textContent).toBe('a');

    act(() => root.render(<Probe value="ab" />));
    act(() => vi.advanceTimersByTime(299));
    expect(container.textContent).toBe('a');

    // Another change restarts the wait.
    act(() => root.render(<Probe value="abc" />));
    act(() => vi.advanceTimersByTime(299));
    expect(container.textContent).toBe('a');

    act(() => vi.advanceTimersByTime(1));
    expect(container.textContent).toBe('abc');
  });
});
