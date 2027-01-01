import { act, type ReactElement } from 'react';
import { expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../test-utils/render-with-router.js';
import { createChangeSignal } from '../change-signal.js';

const signal = createChangeSignal();

function Listener({ onChange }: { onChange: () => void }): ReactElement {
  signal.useOnChange(onChange);
  return <span />;
}

it('tells whoever is mounted, through the function of its last render, until it is gone', () => {
  const first = vi.fn();
  const second = vi.fn();
  const { rerender, unmount } = renderWithRouter(<Listener onChange={first} />);
  act(() => signal.notify());
  expect(first).toHaveBeenCalledTimes(1);

  rerender(<Listener onChange={second} />);
  act(() => signal.notify());
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledTimes(1);

  unmount();
  act(() => signal.notify());
  expect(second).toHaveBeenCalledTimes(1);
});

it('tells every subscriber of its own signal, and no one of another', () => {
  const [one, two, other] = [vi.fn(), vi.fn(), vi.fn()];
  const stop = signal.subscribe(one);
  signal.subscribe(two);
  createChangeSignal().subscribe(other);
  signal.notify();
  stop();
  signal.notify();
  expect([one, two, other].map(({ mock }) => mock.calls.length)).toEqual([1, 2, 0]);
});
