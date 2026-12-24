import type { LoaderFunctionArgs } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { allChargesLoader } from '../all-charges-loader.js';

/**
 * The All Charges route loader: it starts the screen's query as soon as the route matches, through
 * the screen's own chunk, and never for a URL the screen would fetch nothing for.
 */

const { preloadAllCharges, canSendAuthenticatedRequests } = vi.hoisted(() => ({
  preloadAllCharges: vi.fn<(filter: Record<string, unknown>) => void>(),
  canSendAuthenticatedRequests: vi.fn<() => Promise<boolean>>(),
}));

vi.mock('../../../relay/all-charges/all-charges-screen.js', () => ({ preloadAllCharges }));
vi.mock('../../../providers/urql.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../providers/urql.js')>()),
  canSendAuthenticatedRequests,
}));

const FILTER = { freeText: 'acme', sortBy: { asc: true, field: 'DATE' } };

function load(search: string): null {
  const request = new Request(`http://localhost/charges${search}`);
  return allChargesLoader({ request, params: {} } as unknown as LoaderFunctionArgs);
}

function withFilter(filter: Record<string, unknown>): string {
  const params = new URLSearchParams();
  params.set('chargesFilters', encodeURIComponent(JSON.stringify(filter)));
  return `?${params}`;
}

/** Lets the loader's chunk import and session check resolve. */
const flush = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

// The loader imports the filter schema when it runs. Loaded once up front, that import resolves
// within `flush` instead of racing it.
beforeAll(async () => {
  await import('../../../components/charges/charges-filters/schema.js');
});

beforeEach(() => {
  preloadAllCharges.mockReset();
  canSendAuthenticatedRequests.mockReset().mockResolvedValue(true);
});

describe('allChargesLoader', () => {
  it('starts the query for the filter in the URL, without waiting for it', async () => {
    expect(load(withFilter(FILTER))).toBeNull();
    expect(preloadAllCharges).not.toHaveBeenCalled();

    await flush();
    expect(preloadAllCharges).toHaveBeenCalledTimes(1);
    expect(preloadAllCharges).toHaveBeenCalledWith(FILTER);
  });

  it('starts nothing when no filter is applied', async () => {
    load('');
    await flush();

    expect(preloadAllCharges).not.toHaveBeenCalled();
  });

  it('starts nothing without a session', async () => {
    canSendAuthenticatedRequests.mockResolvedValue(false);

    load(withFilter(FILTER));
    await flush();

    expect(preloadAllCharges).not.toHaveBeenCalled();
  });

  it('ignores a page number left in an old link', async () => {
    load(`${withFilter(FILTER)}&page=4`);
    await flush();

    expect(preloadAllCharges).toHaveBeenCalledWith(FILTER);
  });
});
