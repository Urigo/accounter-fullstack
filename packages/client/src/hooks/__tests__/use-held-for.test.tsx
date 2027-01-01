import { act, type ReactElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../test-utils/render-with-router.js';
import { useHeldFor } from '../use-held-for.js';

beforeEach(() => {
  vi.useFakeTimers();
  return () => vi.useRealTimers();
});

function Held({ condition }: { condition: boolean }): ReactElement {
  return <>{String(useHeldFor(condition, 1000))}</>;
}
const pass = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

it('is true once the condition has been true for that long without a break', async () => {
  const { container, rerender } = renderWithRouter(<Held condition={false} />);
  await pass(5000);
  expect(container.textContent).toBe('false');

  rerender(<Held condition />);
  await pass(900);
  expect(container.textContent).toBe('false');
  // A break, and the time starts over
  rerender(<Held condition={false} />);
  rerender(<Held condition />);
  await pass(900);
  expect(container.textContent).toBe('false');
  await pass(100);
  expect(container.textContent).toBe('true');

  rerender(<Held condition={false} />);
  expect(container.textContent).toBe('false');
  rerender(<Held condition />);
  expect(container.textContent).toBe('false');
});
