import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextDeadline } from '../next-deadline.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { usePaysThroughDeel } = vi.hoisted(() => ({
  usePaysThroughDeel: vi.fn((enabled: boolean) => enabled),
}));
vi.mock('../../../hooks/use-pays-through-deel.js', () => ({ usePaysThroughDeel }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <MemoryRouter>
        <NextDeadline />
      </MemoryRouter>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const button = () => container.querySelector('button')!;

it('does not ask about Deel when the page loads', () => {
  expect(usePaysThroughDeel).toHaveBeenLastCalledWith(false);
});

it('asks once the button is pointed at', () => {
  act(() => {
    button().dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
  });
  expect(usePaysThroughDeel).toHaveBeenLastCalledWith(true);
});

it('lists Deel salaries when opened from the keyboard', () => {
  act(() => button().focus());
  act(() => {
    button().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  expect(document.body.textContent).toContain('Deel salaries for');
});
