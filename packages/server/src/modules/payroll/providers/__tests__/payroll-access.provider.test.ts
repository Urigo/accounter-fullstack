import { describe, expect, it, vi } from 'vitest';
import { PayrollAccessProvider } from '../payroll-access.provider.js';

const BUSINESS = '00000000-0000-4000-8000-0000000000aa';
const USER = '00000000-0000-4000-8000-000000000101';
const WORKER = { business_id: 'worker-1' };

/** A caller who accepted the invitation of a worker that is not linked to them yet. */
function setup(roleId: string, { readOnly }: { readOnly?: boolean } = {}) {
  let linked: typeof WORKER | null = null;
  const workers = {
    getWorkerByUserId: vi.fn(async () => linked),
    getWorkerByAcceptedInvitation: vi.fn(async () => WORKER),
    linkWorkerToUser: vi.fn(async () => {
      linked = WORKER;
    }),
  };
  const auth = {
    getAuthContext: async () => ({
      user: { userId: USER, roleId },
      tenant: { businessId: BUSINESS },
      readOnly,
    }),
  };
  const provider = new PayrollAccessProvider(auth as never, workers as never);
  return { provider, workers };
}

describe('PayrollAccessProvider.getCallerWorker', () => {
  it('links the worker an employee was invited as, on first read', async () => {
    const { provider, workers } = setup('employee');

    expect(await provider.getCallerWorker()).toEqual(WORKER);
    expect(workers.linkWorkerToUser).toHaveBeenCalledWith(BUSINESS, 'worker-1', USER);
  });

  it.each([
    ['credentials that only read', 'employee', { readOnly: true }],
    ['a read-only member', 'demo_viewer', {}],
  ])('links nothing for %s: the link is a write', async (_, roleId, credentials) => {
    const { provider, workers } = setup(roleId, credentials);

    expect(await provider.getCallerWorker()).toEqual(WORKER);
    expect(workers.linkWorkerToUser).not.toHaveBeenCalled();
  });
});

describe('PayrollAccessProvider.getCaller', () => {
  it.each([
    ['an accountant', 'accountant', {}, false],
    ['credentials that only read', 'accountant', { readOnly: true }, true],
    ['a read-only member', 'demo_viewer', {}, true],
  ])('says whether %s may only read', async (_, roleId, credentials, readOnly) => {
    expect(await setup(roleId, credentials).provider.getCaller()).toMatchObject({ readOnly });
  });
});
