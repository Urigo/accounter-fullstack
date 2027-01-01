import { act, type ReactElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../test-utils/render-with-router.js';
import { useCreateContract } from '../use-create-contract.js';
import { useOnContractsChanged } from '../use-on-contracts-changed.js';
import { useUpdateClient } from '../use-update-client.js';
import { useUpdateContract } from '../use-update-contract.js';

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), loading: vi.fn() }),
}));
vi.mock('../../relay/use-mutation.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useMutation: () => [{ fetching: false }, mutate],
}));

const changed = vi.fn();
type Saves = Record<'create' | 'update' | 'saveClient', () => Promise<unknown>>;
let saves: Saves;

function Screen(): ReactElement {
  useOnContractsChanged(changed);
  const { createContract } = useCreateContract();
  const { updateContract } = useUpdateContract();
  const { updateClient } = useUpdateClient();
  saves = {
    create: () => createContract({ input: { clientId: 'client' } as never }),
    update: () => updateContract({ contractId: 'contract', input: { isActive: false } }),
    saveClient: () => updateClient({ businessId: 'client', fields: {} }),
  };
  return <span />;
}

const answers: Record<keyof Saves, object> = {
  create: {
    createContract: { id: 'contract', client: { originalBusiness: { id: 'client', name: 'Acme' } } },
  },
  update: { updateContract: { id: 'contract', isActive: false } },
  saveClient: { updateClient: { __typename: 'Client', id: 'client' } },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  renderWithRouter(<Screen />);
});
afterEach(() => {
  vi.restoreAllMocks();
});

it.each(['create', 'update', 'saveClient'] as const)(
  'has the header read the contracts again after %s, when it was saved',
  async save => {
    mutate.mockResolvedValueOnce({ error: { message: 'refused', graphQLErrors: [] } });
    await act(() => saves[save]());
    expect(changed).not.toHaveBeenCalled();

    // A failed create may still have gone through, so the same one is held back for a while
    if (save === 'create') {
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_000 });
    }
    mutate.mockResolvedValueOnce({ data: answers[save] });
    await act(() => saves[save]());
    vi.useRealTimers();
    expect(changed).toHaveBeenCalledTimes(1);
  },
);
