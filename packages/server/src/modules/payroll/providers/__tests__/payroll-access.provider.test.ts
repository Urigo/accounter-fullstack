import { describe, expect, it, vi } from 'vitest';
import { PayrollAccessProvider } from '../payroll-access.provider.js';

const BUSINESS = '00000000-0000-4000-8000-0000000000aa';
const USER = '00000000-0000-4000-8000-000000000101';

function setup(roleId: string, linked: unknown = null) {
  const workers = {
    getWorkerByUserId: vi.fn(async () => linked),
    linkWorkerFromAcceptedInvitation: vi.fn(async () => ({ business_id: 'worker-1' })),
  };
  const auth = {
    getAuthContext: async () => ({ user: { userId: USER, roleId }, tenant: { businessId: BUSINESS } }),
  };
  const provider = new PayrollAccessProvider(auth as never, workers as never);
  return { provider, workers };
}

describe('PayrollAccessProvider.getCallerWorker', () => {
  it('links the worker an employee was invited as, on first read', async () => {
    const { provider, workers } = setup('employee');

    expect(await provider.getCallerWorker()).toEqual({ business_id: 'worker-1' });
    expect(workers.linkWorkerFromAcceptedInvitation).toHaveBeenCalledWith(BUSINESS, USER);
  });

  it('links nothing for a read-only member: the link is a write', async () => {
    const { provider, workers } = setup('demo_viewer');

    expect(await provider.getCallerWorker()).toBeNull();
    expect(workers.getWorkerByUserId).toHaveBeenCalledWith(BUSINESS, USER);
    expect(workers.linkWorkerFromAcceptedInvitation).not.toHaveBeenCalled();
  });
});
