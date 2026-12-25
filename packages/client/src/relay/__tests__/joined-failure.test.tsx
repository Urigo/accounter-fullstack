import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Environment, Network, RecordSource, Store } from 'relay-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { taxCategoryQuery } from '../../components/screens/tax-categories/tax-category.js';
import type { TaxCategoryQuery } from '../__generated__/TaxCategoryQuery.graphql.js';
import { fetchGraphQL } from '../network.js';
import { prefetchSectionQuery, useSectionQuery } from '../section-query.js';

/* A section that joins a prefetch on its way, over the app's own network layer. The prefetch is
   sent to fail in silence, but the section waits for its answer. */

const { current, toastError } = vi.hoisted(() => ({
  current: { environment: null as unknown },
  toastError: vi.fn<(title: string, options?: unknown) => void>(),
}));
vi.mock('../environment.js', () => ({
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));
vi.mock('sonner', () => ({ toast: { error: toastError } }));
vi.mock('../../providers/urql.js', () => ({
  getAuthHeaders: async () => ({}),
  refreshAuth: async () => undefined,
  resolveGraphQLUrl: () => 'http://api.test/graphql',
  hasUnauthenticatedError: () => false,
}));

let answer: (response: Response) => void;
const fetchMock = vi.fn(
  () =>
    new Promise<Response>(resolve => {
      answer = resolve;
    }),
);
const refuse = () =>
  act(async () => {
    answer(
      new Response(JSON.stringify({ data: null, errors: [{ message: 'Closed to you' }] }), {
        headers: { 'content-type': 'application/json' },
      }),
    );
    await new Promise(resolve => setTimeout(resolve, 20));
  });

const VARIABLES = { taxCategoryId: 'tc-1' };

function Reader({ quiet }: { quiet: boolean }): ReactElement {
  const [{ error, fetching }] = useSectionQuery<TaxCategoryQuery>(taxCategoryQuery, VARIABLES, {
    quiet,
  });
  return <span>{fetching ? 'loading' : (error?.message ?? 'no error')}</span>;
}

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  current.environment = new Environment({
    network: Network.create(fetchGraphQL),
    store: new Store(new RecordSource()),
  });
  fetchMock.mockClear();
  toastError.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a failed prefetch', () => {
  it('raises the toast of a section that joined it', async () => {
    void prefetchSectionQuery(taxCategoryQuery, VARIABLES);
    await act(async () => root.render(<Reader quiet={false} />));
    await refuse();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toBe('loading');
    expect(toastError).toHaveBeenCalledExactlyOnceWith(
      'Operation Error',
      expect.objectContaining({ description: 'Closed to you' }),
    );
  });

  it('is left to a section that shows it itself', async () => {
    void prefetchSectionQuery(taxCategoryQuery, VARIABLES);
    await act(async () => root.render(<Reader quiet />));
    await refuse();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toBe('no error');
    expect(toastError).not.toHaveBeenCalled();
  });

  it('stays silent when nobody waits for it', async () => {
    void prefetchSectionQuery(taxCategoryQuery, VARIABLES);
    await act(async () => undefined);
    await refuse();

    expect(toastError).not.toHaveBeenCalled();
  });
});
