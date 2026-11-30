import type { ShouldRevalidateFunctionArgs } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { shouldRevalidateEntityScreen } from '../should-revalidate-entity-screen.js';

const ORIGIN = 'https://accounter.test';

const revalidate = (
  currentPath: string,
  nextPath: string,
  defaultShouldRevalidate: boolean,
): boolean =>
  shouldRevalidateEntityScreen({
    currentUrl: new URL(currentPath, ORIGIN),
    nextUrl: new URL(nextPath, ORIGIN),
    defaultShouldRevalidate,
  } as ShouldRevalidateFunctionArgs) as boolean;

describe('shouldRevalidateEntityScreen', () => {
  it.each([true, false])(
    'skips a search-only change on the same path (default %s)',
    defaultShouldRevalidate => {
      expect(
        revalidate(
          '/businesses/b1?tab=contact',
          '/businesses/b1?tab=charges',
          defaultShouldRevalidate,
        ),
      ).toBe(false);
    },
  );

  it('skips adding or removing the search string', () => {
    expect(revalidate('/businesses/b1', '/businesses/b1?tab=ledger', true)).toBe(false);
    expect(revalidate('/businesses/b1?tab=ledger', '/businesses/b1', true)).toBe(false);
  });

  it.each([true, false])(
    'defers to the default when the path changes (default %s)',
    defaultShouldRevalidate => {
      expect(
        revalidate(
          '/businesses/b1?tab=contact',
          '/businesses/b2?tab=contact',
          defaultShouldRevalidate,
        ),
      ).toBe(defaultShouldRevalidate);
    },
  );

  it.each([true, false])(
    'defers to the default for identical URLs, as a revalidator call has (default %s)',
    defaultShouldRevalidate => {
      expect(
        revalidate(
          '/businesses/b1?tab=contact',
          '/businesses/b1?tab=contact',
          defaultShouldRevalidate,
        ),
      ).toBe(defaultShouldRevalidate);
    },
  );
});
