import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ownerMocks = vi.hoisted(() => ({
  resolveReportOwner: vi.fn(),
  isActiveReportOwner: vi.fn(),
}));

vi.mock('../../../auth/helpers/report-owner.helper.js', () => ownerMocks);

const { resolveTaxPayableOwner } = await import('../tax-payable-roll-forward.resolver.js');

const injector = {} as Injector;

describe('resolveTaxPayableOwner', () => {
  beforeEach(() => {
    ownerMocks.resolveReportOwner.mockReset().mockResolvedValue('owner-a');
    ownerMocks.isActiveReportOwner.mockReset();
  });

  it('checks the owner with the annual audit roles and the given access', async () => {
    ownerMocks.isActiveReportOwner.mockResolvedValue(true);
    await expect(resolveTaxPayableOwner(injector, 'OWNER-A', 'write')).resolves.toBe('owner-a');
    expect(ownerMocks.resolveReportOwner).toHaveBeenCalledWith(injector, 'OWNER-A', 'write', {
      allowedRoles: ['business_owner', 'accountant'],
      subject: 'annual audit',
    });
  });

  it('refuses a business that is not the active one', async () => {
    ownerMocks.isActiveReportOwner.mockResolvedValue(false);
    await expect(resolveTaxPayableOwner(injector, 'owner-a', 'read')).rejects.toThrow(
      'Switch the active business to owner-a',
    );
  });

  it('passes on a refusal of the owner check', async () => {
    ownerMocks.resolveReportOwner.mockRejectedValue(new Error('FORBIDDEN'));
    await expect(resolveTaxPayableOwner(injector, 'owner-b', 'read')).rejects.toThrow('FORBIDDEN');
  });
});
