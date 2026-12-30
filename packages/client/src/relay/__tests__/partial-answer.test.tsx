import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  createOperationDescriptor,
  Environment,
  getRequest,
  Network,
  RecordSource,
  Store,
} from 'relay-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { describePayrollError } from '../../helpers/payroll.js';
import employerSettingsQuery from '../__generated__/EmployerSettingsQuery.graphql.js';
import type { EmployerSettingsQuery } from '../__generated__/EmployerSettingsQuery.graphql.js';
import providersQuery from '../__generated__/UsePaysThroughDeelQuery.graphql.js';
import type { UsePaysThroughDeelQuery } from '../__generated__/UsePaysThroughDeelQuery.graphql.js';
import { fetchOfBusiness } from '../fetch-of-business.js';
import { useFormQuery } from '../form-query.js';
import { fetchGraphQL, forgetSent } from '../network.js';
import { prefetchSectionQuery, useSectionQuery } from '../section-query.js';

/*
 * What a reader is told of an answer whose errors came beside data: a nullable field that failed is
 * null, and Relay itself says nothing of why. These tests go through the app's own network layer.
 */

const { current, getAuthHeaders, toastError } = vi.hoisted(() => ({
  current: { environment: null as unknown },
  getAuthHeaders: vi.fn<(options?: { businessId?: string }) => Record<string, string>>(),
  toastError: vi.fn<(title: string, options?: unknown) => void>(),
}));

vi.mock('../environment.js', () => ({
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));
vi.mock('../../providers/urql.js', () => ({
  getAuthHeaders,
  refreshAuth: vi.fn(),
  resolveGraphQLUrl: () => 'http://api.test/graphql',
  hasUnauthenticatedError: () => false,
}));
vi.mock('sonner', () => ({ toast: { error: toastError } }));

const REFUSED = {
  data: { payrollEmployerSettings: null },
  errors: [
    {
      message: 'Payroll is closed to this user',
      path: ['payrollEmployerSettings'],
      extensions: { code: 'FORBIDDEN' },
    },
  ],
};
const NONE_YET = { data: { payrollEmployerSettings: null } };

let answers: object[];
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

function Section({ quiet }: { quiet?: boolean }): ReactElement {
  const [{ data, fetching, error }] = useSectionQuery<EmployerSettingsQuery>(
    employerSettingsQuery,
    {},
    { quiet },
  );
  return <Shown data={data} fetching={fetching} error={error} />;
}

function Form({ quiet }: { quiet?: boolean }): ReactElement {
  return <Shown {...useFormQuery<EmployerSettingsQuery>(employerSettingsQuery, {}, { quiet })} />;
}

function Shown({
  data,
  fetching,
  error,
}: {
  data: unknown;
  fetching: boolean;
  error: Error | undefined;
}): ReactElement {
  if (fetching) return <>loading</>;
  if (error) return <>{describePayrollError(error).code}</>;
  return <>{data ? 'no settings yet' : 'nothing'}</>;
}

let root: Root;
let container: HTMLDivElement;

async function show(element: ReactElement): Promise<string | null> {
  await act(async () => root.render(element));
  await act(async () => {
    await vi.waitFor(() => expect(container.textContent).not.toBe('loading'));
  });
  return container.textContent;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  current.environment = new Environment({
    network: Network.create(fetchGraphQL),
    store: new Store(new RecordSource()),
  });
  forgetSent(employerSettingsQuery, {});
  getAuthHeaders.mockReset().mockReturnValue({});
  toastError.mockReset();
  fetchMock.mockReset().mockImplementation(
    async () =>
      new Response(JSON.stringify(answers.shift()), {
        headers: { 'content-type': 'application/json' },
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe('an answer whose errors came beside data', () => {
  it('is a failure to a quiet section, with the code the server gave, and raises no toast', async () => {
    answers = [REFUSED];
    expect(await show(<Section quiet />)).toBe('FORBIDDEN');
    expect(toastError).not.toHaveBeenCalled();
  });

  it('is reported by a toast for a section that is not quiet, which shows what it has', async () => {
    answers = [REFUSED];
    expect(await show(<Section />)).toBe('no settings yet');
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  // The form would open empty, and saving it would replace the settings that could not be read.
  it('is a failure to a form', async () => {
    answers = [REFUSED];
    expect(await show(<Form />)).toBe('FORBIDDEN');
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it('is a failure to a quiet form too, and raises no toast', async () => {
    answers = [REFUSED];
    expect(await show(<Form quiet />)).toBe('FORBIDDEN');
    expect(toastError).not.toHaveBeenCalled();
  });

  it('is told apart from a field that is null because there is nothing', async () => {
    answers = [NONE_YET, NONE_YET];
    expect(await show(<Section quiet />)).toBe('no settings yet');
    expect(await show(<Form />)).toBe('no settings yet');
  });

  it('is asked for again by a section that opens after a loader got it', async () => {
    answers = [REFUSED, NONE_YET];
    await prefetchSectionQuery(employerSettingsQuery, {});

    expect(await show(<Section quiet />)).toBe('no settings yet');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reaches a section that joins the request of a loader', async () => {
    answers = [REFUSED];
    void prefetchSectionQuery(employerSettingsQuery, {});

    expect(await show(<Section quiet />)).toBe('FORBIDDEN');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('fetchOfBusiness', () => {
  const ask = (businessId: string) =>
    fetchOfBusiness<UsePaysThroughDeelQuery>(providersQuery, {}, businessId);

  it('asks the one business, and keeps its answer out of the store', async () => {
    answers = [{ data: { providerCredentials: [{ provider: 'DEEL' }] } }];

    await expect(ask('business-2')).resolves.toEqual({
      providerCredentials: [{ provider: 'DEEL' }],
    });
    expect(getAuthHeaders).toHaveBeenCalledWith(
      expect.objectContaining({ businessId: 'business-2' }),
    );
    const { fragment } = createOperationDescriptor(getRequest(providersQuery), {});
    const { data } = (current.environment as Environment).lookup(fragment);
    expect(data).toEqual({ providerCredentials: undefined });
  });

  it('rejects, with no toast, when the server refuses', async () => {
    answers = [{ data: null, errors: [{ message: 'Not your business' }] }];

    await expect(ask('business-2')).rejects.toThrow();
    expect(toastError).not.toHaveBeenCalled();
  });
});
