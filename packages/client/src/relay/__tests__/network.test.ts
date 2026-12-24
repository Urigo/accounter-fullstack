import type { GraphQLResponse, RequestParameters, UploadableMap } from 'relay-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import filteredChargesQuery from '../__generated__/FilteredChargesQuery.graphql.js';
import taxCategoryQuery from '../__generated__/TaxCategoryQuery.graphql.js';
import { noteMutationAnswered } from '../../helpers/mutation-generation.js';
import { INCREMENTAL_ACCEPT, type ResponsePart } from '../incremental-delivery.js';
import {
  FAILURE_REPORTED_BY_CALLER,
  fetchGraphQL,
  forgetSent,
  noteFetched,
  wasSentRecently,
} from '../network.js';

const { getAuthHeaders, refreshAuth, toastError } = vi.hoisted(() => ({
  getAuthHeaders:
    vi.fn<(options?: { unscoped?: boolean; businessId?: string }) => Promise<Record<string, string>>>(),
  refreshAuth: vi.fn<() => Promise<void>>(),
  toastError: vi.fn<(title: string, options?: unknown) => void>(),
}));

vi.mock('../../providers/urql.js', () => ({
  getAuthHeaders,
  refreshAuth,
  resolveGraphQLUrl: () => 'http://api.test/graphql',
  hasUnauthenticatedError: (errors?: { extensions?: { code?: string } }[] | null) =>
    errors?.some(error => error.extensions?.code === 'UNAUTHENTICATED') ?? false,
}));

vi.mock('sonner', () => ({ toast: { error: toastError } }));

const QUERY = {
  name: 'ListQuery',
  operationKind: 'query',
  text: 'query ListQuery { charges { totalCount } }',
} as RequestParameters;
const MUTATION = { ...QUERY, name: 'SaveMutation', operationKind: 'mutation' } as RequestParameters;

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

function json(body: ResponsePart): Response {
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
}

/** A `multipart/mixed` response, as the server sends a deferred one. */
function multipart(parts: ResponsePart[]): Response {
  const body =
    parts
      .map(part => `\r\n---\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(part)}`)
      .join('') + '\r\n-----\r\n';
  return new Response(body, { headers: { 'content-type': 'multipart/mixed; boundary="-"' } });
}

type Outcome = { responses: GraphQLResponse[]; error?: Error; completed: boolean };

/** Runs an operation to its end and collects what Relay would receive. */
function run(
  request: RequestParameters = QUERY,
  cacheConfig: object = {},
  uploadables?: UploadableMap,
): Promise<Outcome> {
  return new Promise(resolve => {
    const outcome: Outcome = { responses: [], completed: false };
    const observable = fetchGraphQL(request, { first: 30 }, cacheConfig, uploadables) as unknown as {
      subscribe(observer: {
        next: (response: GraphQLResponse) => void;
        error: (error: Error) => void;
        complete: () => void;
      }): unknown;
    };
    observable.subscribe({
      next: response => outcome.responses.push(response),
      error: error => resolve({ ...outcome, error }),
      complete: () => resolve({ ...outcome, completed: true }),
    });
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  getAuthHeaders.mockReset().mockResolvedValue({ Authorization: 'Bearer token-1' });
  refreshAuth.mockReset().mockResolvedValue(undefined);
  toastError.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('fetchGraphQL', () => {
  it('posts the operation with the session headers', async () => {
    fetchMock.mockResolvedValue(json({ data: { charges: { totalCount: 3 } } }));

    const outcome = await run();

    expect(outcome.completed).toBe(true);
    expect(outcome.responses).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('http://api.test/graphql');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer token-1',
      'content-type': 'application/json',
      accept: INCREMENTAL_ACCEPT,
    });
    expect(JSON.parse(init.body as string)).toEqual({
      operationName: 'ListQuery',
      query: QUERY.text,
      variables: { first: 30 },
    });
  });

  it('leaves the business scope out of a request marked unscoped, and of no other', async () => {
    fetchMock.mockImplementation(async () => json({ data: { charges: { totalCount: 3 } } }));

    await run();
    await run(QUERY, { metadata: { unscoped: true } });

    expect(getAuthHeaders.mock.calls).toEqual([[{ unscoped: false }], [{ unscoped: true }]]);
  });

  it('sends a request marked for one business to that business', async () => {
    fetchMock.mockImplementation(async () => json({ data: { save: true } }));

    await run(MUTATION, { metadata: { businessId: 'business-9' } });

    expect(getAuthHeaders).toHaveBeenLastCalledWith({ unscoped: false, businessId: 'business-9' });
  });

  it('sends files beside the operation, with a map to the variables they fill', async () => {
    fetchMock.mockResolvedValue(json({ data: { save: true } }));
    const file = new File(['%PDF'], 'invoice.pdf', { type: 'application/pdf' });

    await run(MUTATION, {}, { 'variables.documents.0': file });

    const [, init] = fetchMock.mock.calls[0]!;
    // The browser adds the form's own type, with its boundary.
    expect(init.headers).not.toHaveProperty('content-type');
    const form = init.body as FormData;
    expect(JSON.parse(form.get('operations') as string)).toMatchObject({
      operationName: 'SaveMutation',
      query: MUTATION.text,
    });
    expect(JSON.parse(form.get('map') as string)).toEqual({ 0: ['variables.documents.0'] });
    expect((form.get('0') as File).name).toBe('invoice.pdf');
  });

  it('tells the caller of the errors that came beside data', async () => {
    const error = { message: 'Onboarding required', path: ['userContext'] };
    fetchMock.mockResolvedValue(json({ data: { charges: null }, errors: [error] }));
    const onErrors = vi.fn();

    const outcome = await run(QUERY, { metadata: { quiet: true, onErrors } });

    expect(outcome.responses).toHaveLength(1);
    expect(onErrors).toHaveBeenCalledTimes(1);
    expect(onErrors.mock.calls[0]![0]).toMatchObject([error]);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('hands a deferred response over part by part, in order', async () => {
    fetchMock.mockResolvedValue(
      multipart([
        { data: { charges: { totalCount: 3 } }, hasNext: true },
        { incremental: [{ data: { a: 1 }, path: ['charges'], label: 'L' }], hasNext: false },
      ]),
    );

    const outcome = await run();

    expect(outcome.completed).toBe(true);
    expect(outcome.responses).toEqual([
      { data: { charges: { totalCount: 3 } }, errors: undefined, extensions: undefined },
      {
        data: { a: 1 },
        path: ['charges'],
        label: 'L',
        errors: undefined,
        extensions: { is_final: true },
      },
    ]);
  });

  it('hands over a fragment of a response in the newer format once it is complete', async () => {
    fetchMock.mockResolvedValue(
      multipart([
        {
          data: { charge: { id: '1', metadata: { a: 1 } } },
          hasNext: true,
          pending: [
            { id: '0', path: ['charge'], label: 'L' },
            { id: '1', path: ['charge', 'metadata'], label: 'L' },
          ],
        },
        { hasNext: true, incremental: [{ id: '1', data: { b: 2 } }], completed: [{ id: '1' }] },
        { hasNext: false, incremental: [{ id: '0', data: { c: 3 } }], completed: [{ id: '0' }] },
      ]),
    );

    const outcome = await run();

    expect(outcome.completed).toBe(true);
    expect(outcome.responses).toEqual([
      {
        data: { charge: { id: '1', metadata: { a: 1 } } },
        errors: undefined,
        extensions: undefined,
      },
      {
        data: { id: '1', metadata: { a: 1, b: 2 }, c: 3 },
        path: ['charge'],
        label: 'L',
        extensions: { is_final: true },
      },
    ]);
  });

  it('raises the error toast for a deferred fragment that failed', async () => {
    fetchMock.mockResolvedValue(
      multipart([
        { data: { charge: { id: '1' } }, hasNext: true, pending: [{ id: '0', path: ['charge'] }] },
        { hasNext: false, completed: [{ id: '0', errors: [{ message: 'slow field failed' }] }] },
      ]),
    );

    const outcome = await run();

    expect(outcome.completed).toBe(true);
    expect(outcome.responses).toHaveLength(1);
    expect(toastError).toHaveBeenCalledWith(
      'Operation Error',
      expect.objectContaining({ description: 'slow field failed' }),
    );
  });

  it('refreshes the session and sends the operation again when the token was refused', async () => {
    fetchMock
      .mockResolvedValueOnce(
        json({ errors: [{ message: 'expired', extensions: { code: 'UNAUTHENTICATED' } }] }),
      )
      .mockResolvedValueOnce(json({ data: { charges: { totalCount: 3 } } }));
    getAuthHeaders
      .mockResolvedValueOnce({ Authorization: 'Bearer token-1' })
      .mockResolvedValueOnce({ Authorization: 'Bearer token-2' });

    const outcome = await run();

    expect(refreshAuth).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]![1].headers).toMatchObject({ Authorization: 'Bearer token-2' });
    expect(outcome.responses).toHaveLength(1);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('gives up after one refresh when the token is refused again', async () => {
    fetchMock.mockImplementation(async () =>
      json({ errors: [{ message: 'expired', extensions: { code: 'UNAUTHENTICATED' } }] }),
    );

    const outcome = await run();

    expect(refreshAuth).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(outcome.completed).toBe(true);
  });

  it('raises the error toast for a query the server answered with an error', async () => {
    fetchMock.mockResolvedValue(json({ data: null, errors: [{ message: 'No such filter' }] }));

    await run();

    expect(toastError).toHaveBeenCalledWith(
      'Operation Error',
      expect.objectContaining({ description: 'No such filter' }),
    );
  });

  it('leaves a mutation’s errors to the mutation, and an onboarding refusal to the welcome screen', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: null, errors: [{ message: 'Rejected' }] }));
    await run(MUTATION);
    fetchMock.mockResolvedValueOnce(
      json({ errors: [{ message: 'Set up', extensions: { code: 'ONBOARDING_REQUIRED' } }] }),
    );
    await run();

    expect(toastError).not.toHaveBeenCalled();
  });

  // A route loader's failure is its error page or 404; an error beside data still needs the toast.
  it('leaves a failure without data to a caller that reports it, but reports errors beside data', async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(json({ data: null, errors: [{ message: 'Not found' }] }));
    await run(QUERY, FAILURE_REPORTED_BY_CALLER);
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const failing = run(QUERY, FAILURE_REPORTED_BY_CALLER);
    await vi.runAllTimersAsync();
    await failing;
    expect(toastError).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(
      json({ data: { charges: null }, errors: [{ message: 'Tag not found' }] }),
    );
    await run(QUERY, FAILURE_REPORTED_BY_CALLER);
    expect(toastError).toHaveBeenCalledExactlyOnceWith(
      'Operation Error',
      expect.objectContaining({ description: 'Tag not found' }),
    );
  });

  it('sends a query again when the connection failed, and reports it when it keeps failing', async () => {
    vi.useFakeTimers();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const pending = run();
    await vi.runAllTimersAsync();
    const outcome = await pending;

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(outcome.error?.message).toBe('Failed to fetch');
    expect(toastError).toHaveBeenCalledWith('Network Error', expect.anything());
  });

  it('recovers when a retry gets through', async () => {
    vi.useFakeTimers();
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(json({ data: { charges: { totalCount: 3 } } }));

    const pending = run();
    await vi.runAllTimersAsync();
    const outcome = await pending;

    expect(outcome.completed).toBe(true);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('never sends a mutation twice', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const outcome = await run(MUTATION);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(outcome.error).toBeInstanceOf(TypeError);
  });

  it('aborts a request nobody is waiting for any more, but not one that has completed', async () => {
    let signal: AbortSignal | undefined;
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise<Response>(() => {
          signal = init.signal ?? undefined;
        }),
    );
    const observable = fetchGraphQL(QUERY, {}, {}) as unknown as {
      subscribe(observer: object): { unsubscribe(): void };
    };
    const subscription = observable.subscribe({});
    await vi.waitFor(() => expect(signal).toBeDefined());
    subscription.unsubscribe();
    expect(signal?.aborted).toBe(true);

    let completedSignal: AbortSignal | undefined;
    fetchMock.mockImplementation(async (_url, init) => {
      completedSignal = init.signal ?? undefined;
      return json({ data: {} });
    });
    await run();
    expect(completedSignal?.aborted).toBe(false);
  });
});

describe('wasSentRecently', () => {
  const listParams = filteredChargesQuery.params as RequestParameters;

  function send(params: RequestParameters, variables: Record<string, unknown>): Promise<void> {
    fetchMock.mockResolvedValue(json({ data: {} }));
    return new Promise<void>(resolve => {
      const observable = fetchGraphQL(params, variables, {}) as unknown as {
        subscribe(observer: { complete: () => void }): unknown;
      };
      observable.subscribe({ complete: resolve });
    });
  }

  it('remembers when a query was sent, whatever the order of its variables', async () => {
    const variables = { filters: { fromDate: '2025-01-01', toDate: '2025-12-31' }, first: 30 };
    expect(wasSentRecently(filteredChargesQuery, variables)).toBe(false);

    await send(listParams, {
      filters: { toDate: '2025-12-31', fromDate: '2025-01-01' },
      first: 30,
    });

    expect(wasSentRecently(filteredChargesQuery, variables)).toBe(true);
    expect(
      wasSentRecently(filteredChargesQuery, { filters: { fromDate: '2025-01-01' }, first: 30 }),
    ).toBe(false);
  });

  // Relay sends a variable left out, or undefined, as null. A caller holding the variables it built
  // itself must find that send: two keys for one request made a tab ask again for what its
  // prefetch had just fetched.
  it('finds a send whose variable was null under that variable left out or undefined', async () => {
    await send(listParams, { filters: null, first: 20 });

    expect(wasSentRecently(filteredChargesQuery, { first: 20 })).toBe(true);
    expect(wasSentRecently(filteredChargesQuery, { filters: undefined, first: 20 })).toBe(true);
    expect(wasSentRecently(filteredChargesQuery, { filters: null, first: 20 })).toBe(true);
    expect(wasSentRecently(filteredChargesQuery, { filters: {}, first: 20 })).toBe(false);
  });

  it('takes a note that the data was fetched another way', () => {
    noteFetched(taxCategoryQuery, { taxCategoryId: 'noted' });
    expect(wasSentRecently(taxCategoryQuery, { taxCategoryId: 'noted' })).toBe(true);
  });

  it('does not count a send as recent once something was saved after it', () => {
    noteFetched(taxCategoryQuery, { taxCategoryId: 'saved' });
    noteMutationAnswered();
    expect(wasSentRecently(taxCategoryQuery, { taxCategoryId: 'saved' })).toBe(false);
    noteFetched(taxCategoryQuery, { taxCategoryId: 'saved' });
    expect(wasSentRecently(taxCategoryQuery, { taxCategoryId: 'saved' })).toBe(true);
  });

  it('forgets a send, so the data no longer counts as recent', () => {
    noteFetched(taxCategoryQuery, { taxCategoryId: 'edited-1' });
    noteFetched(taxCategoryQuery, { taxCategoryId: 'edited-2' });
    forgetSent(taxCategoryQuery, { taxCategoryId: 'edited-1' });
    expect(wasSentRecently(taxCategoryQuery, { taxCategoryId: 'edited-1' })).toBe(false);
    expect(wasSentRecently(taxCategoryQuery, { taxCategoryId: 'edited-2' })).toBe(true);
  });
});
