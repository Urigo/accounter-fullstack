import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ManualAutomationStep, ManualAutomationStepState } from '../../../gql/graphql.js';
import { UserContext, type UserInfo } from '../../../providers/index.js';
import { ROUTES } from '../../../router/routes.js';
import type { ManualAutomationsRunEvent } from '../manual-automations-events.js';
import { ManualAutomations } from '../index.js';

const { useRunManualAutomationsMock, updateBusinessMock, ignoreSuggestionMock } = vi.hoisted(
  () => ({
    useRunManualAutomationsMock: vi.fn(),
    updateBusinessMock: vi.fn(),
    ignoreSuggestionMock: vi.fn(),
  }),
);

vi.mock('../../../hooks/use-run-manual-automations.js', () => ({
  useRunManualAutomations: useRunManualAutomationsMock,
}));
vi.mock('../../../hooks/use-update-business.js', () => ({
  useUpdateBusiness: () => ({ fetching: false, updateBusiness: updateBusinessMock }),
}));
vi.mock('../../../hooks/use-ignore-business-address-suggestion.js', () => ({
  useIgnoreBusinessAddressSuggestion: () => ({
    fetching: false,
    ignoreBusinessAddressSuggestion: ignoreSuggestionMock,
  }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function renderManualAutomations(
  state: { running: boolean; events: ManualAutomationsRunEvent[] },
  {
    adminBusinessId = 'business-admin',
    role = 'business_owner',
  }: { adminBusinessId?: string; role?: string } = {},
) {
  useRunManualAutomationsMock.mockReturnValue({ ...state, error: undefined, runJobs: vi.fn() });
  container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container!);
    const userContext = {
      context: {
        adminBusinessId,
        activeReadScope: [adminBusinessId],
        memberships: [{ businessId: adminBusinessId, role }],
      },
    } as unknown as UserInfo;
    root.render(
      <UserContext.Provider value={{ userContext, setUserContext: () => void 0 }}>
        <MemoryRouter>{React.createElement(ManualAutomations)}</MemoryRouter>
      </UserContext.Provider>,
    );
  });
  return container;
}

afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

const events: ManualAutomationsRunEvent[] = [
  {
    __typename: 'ManualAutomationStepStatus',
    step: ManualAutomationStep.FlagForeignFees,
    state: ManualAutomationStepState.Succeeded,
    affectedCount: 0,
    errors: null,
    notes: null,
  },
  {
    __typename: 'ManualAutomationStepStatus',
    step: ManualAutomationStep.MergeChargesByReference,
    state: ManualAutomationStepState.Running,
    affectedCount: null,
    errors: null,
    notes: null,
  },
  {
    __typename: 'ChargesMergedByReference',
    reference: 'REF-123',
    baseCharge: {
      id: 'charge-a',
      userDescription: 'Supplier payment',
      minEventDate: '2026-01-10',
      totalAmount: { formatted: '₪ -100.00' },
      counterparty: { id: 'business-1', name: 'Acme Ltd' },
    },
    mergedCharges: [
      {
        id: 'charge-b',
        description: 'Transfer fee',
        date: '2026-01-10',
        amount: { formatted: '₪ -5.00' },
      },
    ],
  },
];

describe('ManualAutomations screen', () => {
  it('shows an empty state before the first run', async () => {
    const page = await renderManualAutomations({ running: false, events: [] });

    expect(page.textContent).toContain('No run yet');
    expect(page.querySelectorAll('table')).toHaveLength(0);
  });

  it('shows the merged own transfers, the counterparties set, and what is left to a person', async () => {
    const leftToMerge = 'Left the withdrawal "900000002" for you to merge';
    const page = await renderManualAutomations({
      running: false,
      events: [
        {
          __typename: 'ManualAutomationStepStatus',
          step: ManualAutomationStep.MergeOwnAccountTransfers,
          state: ManualAutomationStepState.Running,
          affectedCount: null,
          errors: null,
          notes: null,
        },
        {
          __typename: 'OwnTransferCounterpartySet',
          counterparty: { id: 'business-wallet', name: 'Example Wallet' },
          transaction: {
            id: 'deposit-1',
            chargeId: 'charge-deposit',
            eventDate: '2026-01-12',
            sourceDescription: 'Transfer EXAMPLE SOF',
            amount: { formatted: '$ 972.50' },
            account: { id: 'account-1', name: 'Bank USD' },
          },
        },
        { ...events[2], reference: '900000001' } as ManualAutomationsRunEvent,
        {
          __typename: 'ManualAutomationStepStatus',
          step: ManualAutomationStep.MergeOwnAccountTransfers,
          state: ManualAutomationStepState.CompletedWithErrors,
          affectedCount: 2,
          errors: [leftToMerge],
          notes: null,
        },
      ],
    });

    expect(page.querySelectorAll('table')).toHaveLength(2);
    expect(page.textContent).toContain('900000001');
    expect(page.textContent).toContain('Example Wallet');
    expect(page.textContent).toContain(leftToMerge);
    expect(page.querySelector(`a[href="${ROUTES.CHARGES.DETAIL('charge-deposit')}"]`)).not.toBeNull();
  });

  it('renders each step as its events stream in', async () => {
    const page = await renderManualAutomations({ running: true, events });

    // done, with nothing to do
    expect(page.textContent).toContain('Nothing to update');
    // the merge that already arrived, linked to the charge that was kept
    const chargeLink = page.querySelector(`a[href="${ROUTES.CHARGES.DETAIL('charge-a')}"]`);
    expect(chargeLink?.textContent).toContain('Acme Ltd');
    expect(page.textContent).toContain('REF-123');
    expect(page.textContent).toContain('+1');
    // not started yet
    expect(page.textContent).toContain('Waiting for previous steps');
    // no summary while running
    expect(page.textContent).not.toContain('fees flagged');
  });

  it('shows step errors and the run summary once done', async () => {
    const page = await renderManualAutomations({
      running: false,
      events: [
        ...events,
        {
          __typename: 'ManualAutomationStepStatus',
          step: ManualAutomationStep.MergeChargesByReference,
          state: ManualAutomationStepState.CompletedWithErrors,
          affectedCount: 1,
          errors: ['Failed to merge reference "REF-9"'],
          notes: null,
        },
        {
          __typename: 'ManualAutomationStepStatus',
          step: ManualAutomationStep.FillCreditcardDebitDates,
          state: ManualAutomationStepState.Failed,
          affectedCount: null,
          errors: ['DB is down'],
          notes: null,
        },
      ],
    });

    expect(page.textContent).toContain('Some items failed');
    expect(page.textContent).toContain('Failed to merge reference "REF-9"');
    expect(page.textContent).toContain('Step failed');
    expect(page.textContent).toContain('DB is down');
    expect(page.textContent).toContain(
      '1 charge merged · 0 fees flagged · 0 debit dates filled · 0 Deel charges pulled',
    );
  });

  it("shows a step's notes apart from its errors, without marking it failed", async () => {
    const note = 'INV-0002: a fee invoice of 0 that Deel has not issued a receipt for yet';
    const page = await renderManualAutomations({
      running: false,
      events: [
        {
          __typename: 'ManualAutomationStepStatus',
          step: ManualAutomationStep.FetchDeelDocuments,
          state: ManualAutomationStepState.Succeeded,
          affectedCount: 1,
          errors: null,
          notes: [note],
        },
      ],
    });

    expect(page.textContent).toContain('Notes');
    expect(page.textContent).toContain(note);
    expect(page.textContent).not.toContain('Some items failed');
  });

  it('lists the charges the Deel step pulled', async () => {
    const page = await renderManualAutomations({
      running: false,
      events: [
        {
          __typename: 'DeelChargeSynced',
          isNew: true,
          invoiceCount: 2,
          charge: {
            id: 'charge-deel',
            userDescription: 'Deel payment for Dana',
            minDocumentsDate: '2026-02-01',
            totalAmount: { formatted: '$ -4,920.00' },
            counterparty: { id: 'business-deel', name: 'Deel' },
          },
        },
        {
          __typename: 'ManualAutomationStepStatus',
          step: ManualAutomationStep.FetchDeelDocuments,
          state: ManualAutomationStepState.Succeeded,
          affectedCount: 1,
          errors: null,
          notes: null,
        },
      ],
    });

    const chargeLink = page.querySelector(`a[href="${ROUTES.CHARGES.DETAIL('charge-deel')}"]`);
    expect(chargeLink?.textContent).toContain('Deel');
    expect(page.textContent).toContain('Deel payment for Dana');
    expect(page.textContent).toContain('$ -4,920.00');
    expect(page.textContent).toContain('New');
  });

  it('points to the Admin Config tab when Deel is not connected', async () => {
    const page = await renderManualAutomations(
      {
        running: false,
        events: [
          {
            __typename: 'ManualAutomationStepStatus',
            step: ManualAutomationStep.FetchDeelDocuments,
            state: ManualAutomationStepState.NotConfigured,
            affectedCount: 0,
            errors: null,
            notes: null,
          },
        ],
      },
      { adminBusinessId: 'business-admin' },
    );

    expect(page.textContent).toContain("Deel isn't connected for this business.");
    const setupLink = page.querySelector(
      `a[href="${ROUTES.BUSINESSES.DETAIL('business-admin')}?tab=admin-config"]`,
    );
    expect(setupLink?.textContent).toBe('Connect it in Admin Config');
    expect(page.querySelector('[aria-label="Not configured"]')).not.toBeNull();
  });

  it('explains instead of offering a run to a non-owner', async () => {
    const page = await renderManualAutomations(
      { running: false, events: [] },
      { role: 'accountant' },
    );

    expect(page.textContent).toContain('Only business owners can run automations');
    expect(page.textContent).not.toContain('Run automations');
    expect(page.textContent).not.toContain('No run yet');
  });

  it('offers the run to a business owner', async () => {
    const page = await renderManualAutomations({ running: false, events: [] });

    expect(page.textContent).toContain('Run automations');
    expect(page.textContent).not.toContain('Only business owners');
  });

  it('shows a business address that differs from the bank, and replaces it on request', async () => {
    updateBusinessMock.mockReset().mockResolvedValue({ id: 'business-1', name: 'Example Ltd' });
    const page = await renderManualAutomations({
      running: false,
      events: [
        {
          __typename: 'ManualAutomationStepStatus',
          step: ManualAutomationStep.FillBusinessDetailsFromTransferOrders,
          state: ManualAutomationStepState.Running,
          affectedCount: null,
          errors: null,
          notes: null,
        },
        {
          __typename: 'BusinessDetailsOverrideProposed',
          ownerId: 'business-admin',
          business: { id: 'business-1', name: 'Example Ltd' },
          current: { address: '7 Other St', city: 'Shelbyville', zipCode: null, country: 'ISR' },
          proposed: {
            address: 'EXAMPLE AVE 42',
            city: 'SPRINGFIELD',
            zipCode: '12345',
            country: 'USA',
          },
        },
        {
          __typename: 'ManualAutomationStepStatus',
          step: ManualAutomationStep.FillBusinessDetailsFromTransferOrders,
          state: ManualAutomationStepState.Succeeded,
          affectedCount: 0,
          errors: null,
          notes: null,
        },
      ],
    });

    expect(page.textContent).toContain('7 Other St, Shelbyville · ISR');
    expect(page.textContent).toContain('EXAMPLE AVE 42, 12345 SPRINGFIELD · USA');
    expect(page.textContent).toContain('1 business address to review');
    expect(updateBusinessMock).not.toHaveBeenCalled();

    const replace = [...page.querySelectorAll('button')].find(
      button => button.textContent === 'Replace',
    );
    await act(async () => replace!.click());

    expect(updateBusinessMock).toHaveBeenCalledWith({
      businessId: 'business-1',
      ownerId: 'business-admin',
      fields: { address: 'EXAMPLE AVE 42', city: 'SPRINGFIELD', zipCode: '12345', country: 'USA' },
    });
    expect(page.textContent).toContain('Replaced');
  });

  it('ignores a bank address on request, without changing the business', async () => {
    updateBusinessMock.mockReset();
    ignoreSuggestionMock.mockReset().mockResolvedValue(true);
    const page = await renderManualAutomations({
      running: false,
      events: [
        {
          __typename: 'ManualAutomationStepStatus',
          step: ManualAutomationStep.FillBusinessDetailsFromTransferOrders,
          state: ManualAutomationStepState.Running,
          affectedCount: null,
          errors: null,
          notes: null,
        },
        {
          __typename: 'BusinessDetailsOverrideProposed',
          ownerId: 'business-admin',
          business: { id: 'business-2', name: 'Other Ltd' },
          current: { address: '7 Other St', city: 'Shelbyville', zipCode: null, country: 'USA' },
          proposed: { address: 'WRONG RD 1', city: 'NOWHERE', zipCode: '00000', country: 'USA' },
        },
        {
          __typename: 'ManualAutomationStepStatus',
          step: ManualAutomationStep.FillBusinessDetailsFromTransferOrders,
          state: ManualAutomationStepState.Succeeded,
          affectedCount: 0,
          errors: null,
          notes: null,
        },
      ],
    });

    const ignore = [...page.querySelectorAll('button')].find(
      button => button.textContent === 'Ignore',
    );
    await act(async () => ignore!.click());

    expect(ignoreSuggestionMock).toHaveBeenCalledWith({
      businessId: 'business-2',
      address: { address: 'WRONG RD 1', city: 'NOWHERE', zipCode: '00000', country: 'USA' },
    });
    expect(updateBusinessMock).not.toHaveBeenCalled();
    expect(page.textContent).toContain('Ignored');
  });
});
