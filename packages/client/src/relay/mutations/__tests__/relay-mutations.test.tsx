import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { RelayEnvironmentProvider } from 'react-relay';
import {
  Environment,
  Network,
  Observable,
  RecordSource,
  Store,
  type GraphQLResponse,
  type RequestParameters,
} from 'relay-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUpdateChargeAccountantApprovalRelay } from '../update-charge-accountant-approval.js';

const { toastMock } = vi.hoisted(() => ({
  toastMock: Object.assign(vi.fn(), {
    loading: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock('sonner', () => ({ toast: toastMock }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let answer: GraphQLResponse;
const sent: { name: string; variables: Record<string, unknown> }[] = [];

function createEnvironment(): Environment {
  return new Environment({
    network: Network.create((request: RequestParameters, variables) => {
      sent.push({ name: request.name, variables });
      return Observable.from(answer);
    }),
    store: new Store(new RecordSource(), { gcScheduler: () => undefined }),
  });
}

type Update = ReturnType<
  typeof useUpdateChargeAccountantApprovalRelay
>['updateChargeAccountantApproval'];

let container: HTMLDivElement;
let root: Root;
let environment: Environment;
let update: Update;

function Probe(): ReactElement | null {
  update = useUpdateChargeAccountantApprovalRelay().updateChargeAccountantApproval;
  return null;
}

beforeEach(() => {
  sent.length = 0;
  vi.clearAllMocks();
  environment = createEnvironment();
  // A charge some list already read.
  environment.commitUpdate(store => {
    store.create('charge-1', 'Charge').setValue('UNAPPROVED', 'accountantApproval');
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root.render(
      <RelayEnvironmentProvider environment={environment}>
        <Probe />
      </RelayEnvironmentProvider>,
    );
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const storedStatus = () =>
  environment.getStore().getSource().get('charge-1')?.accountantApproval as string | undefined;

describe('Relay charge mutations', () => {
  it('sends the Relay mutation and writes the new status into the store, with no refetch', async () => {
    answer = { data: { updateChargeAccountantApproval: 'APPROVED' } };

    let result: unknown;
    await act(async () => {
      result = await update({ chargeId: 'charge-1', status: 'APPROVED' as never });
    });

    expect(result).toBe('APPROVED');
    expect(sent).toEqual([
      {
        name: 'UpdateChargeAccountantApprovalMutation',
        variables: { chargeId: 'charge-1', status: 'APPROVED' },
      },
    ]);
    expect(storedStatus()).toBe('APPROVED');
    expect(toastMock.success).toHaveBeenCalledTimes(1);
  });

  it('reports a failure with an error toast and leaves the store as it was', async () => {
    answer = { data: null, errors: [{ message: 'Not allowed' }] } as unknown as GraphQLResponse;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    let result: unknown;
    await act(async () => {
      result = await update({ chargeId: 'charge-1', status: 'APPROVED' as never });
    });

    expect(result).toBeUndefined();
    expect(storedStatus()).toBe('UNAPPROVED');
    expect(toastMock.error).toHaveBeenCalledTimes(1);
  });
});
