import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminBusinessSection_business$key } from '../../../../relay/__generated__/AdminBusinessSection_business.graphql.js';
import { fragmentKey } from '../../../../relay/testing.js';
import { AdminBusinessSection } from '../admin-business-section.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { updateAdminBusinessMock } = vi.hoisted(() => ({
  updateAdminBusinessMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
}));

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

vi.mock('@/hooks/use-update-admin-business.js', () => ({
  useUpdateAdminBusiness: () => ({
    fetching: false,
    updateAdminBusiness: updateAdminBusinessMock,
  }),
}));

// The fragment data, handed back as it is by the mocked `useFragment`
const business = {
  __typename: 'LtdFinancialEntity',
  id: 'business-1',
  adminInfo: {
    id: 'admin-1',
    registrationDate: '2020-01-01',
    withholdingTaxAnnualIds: [],
    withholdingTaxCompanyId: 'wt-1',
    socialSecurityEmployerIds: [],
    socialSecurityDeductionsId: 'ss-1',
    taxAdvancesAnnualIds: [],
    taxAdvancesRates: [],
    taxAssessingOffice: '',
    taxRepresentativeName: '',
    taxRepresentativeLicense: '',
  },
};

describe('AdminBusinessSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    updateAdminBusinessMock.mockReset().mockResolvedValue({ id: 'admin-1' });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('refetches the business after a save', async () => {
    const refetchBusiness = vi.fn().mockResolvedValue(undefined);
    await act(async () =>
      root.render(
        <AdminBusinessSection
          business={fragmentKey<AdminBusinessSection_business$key>(business)}
          refetchBusiness={refetchBusiness}
        />,
      ),
    );

    const office = container.querySelector<HTMLInputElement>('input[name="taxAssessingOffice"]')!;
    await act(async () => {
      // React tracks the input's value itself, so set it through the native setter
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        office,
        'Tel Aviv 3',
      );
      office.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // Let the form's async validation settle, then submit the form directly: the Save button's
    // enabled state follows that validation, and is not what is under test
    await act(async () => new Promise(resolve => setTimeout(resolve, 50)));
    await act(async () => container.querySelector('form')!.requestSubmit());

    expect(updateAdminBusinessMock).toHaveBeenCalledWith(
      expect.objectContaining({ adminBusinessId: 'business-1' }),
    );
    expect(refetchBusiness).toHaveBeenCalledTimes(1);
  });

  it('asks before an edit is lost, and not once the reloaded business holds it', async () => {
    /** Whether leaving the page would ask: the browser's prompt is the guard's observable side */
    const leavingAsks = (): boolean => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const render = (data: typeof business) =>
      act(async () =>
        root.render(
          <AdminBusinessSection business={fragmentKey<AdminBusinessSection_business$key>(data)} />,
        ),
      );
    await render(business);
    expect(leavingAsks()).toBe(false);

    const office = container.querySelector<HTMLInputElement>('input[name="taxAssessingOffice"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        office,
        'Tel Aviv 3',
      );
      office.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(leavingAsks()).toBe(true);

    // What the page does after a save: it reads the business again, with the value stored
    await render({
      ...business,
      adminInfo: { ...business.adminInfo, taxAssessingOffice: 'Tel Aviv 3' },
    });
    expect(leavingAsks()).toBe(false);
  });

  it('submits the registration date without shifting it in a negative-offset timezone', async () => {
    const previousTz = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      await act(async () =>
        root.render(
          <AdminBusinessSection business={fragmentKey<AdminBusinessSection_business$key>(business)} />,
        ),
      );
      const dateInput = container.querySelector<HTMLInputElement>(
        'input[name="registrationDate"]',
      )!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          dateInput,
          '2024-01-01',
        );
        dateInput.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => new Promise(resolve => setTimeout(resolve, 50)));
      await act(async () => container.querySelector('form')!.requestSubmit());

      expect(updateAdminBusinessMock).toHaveBeenCalledWith(
        expect.objectContaining({
          adminBusinessId: 'business-1',
          fields: expect.objectContaining({ registrationDate: '2024-01-01' }),
        }),
      );
    } finally {
      if (previousTz === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = previousTz;
      }
    }
  });
});
