import { describe, expect, it } from 'vitest';
import { ManualAutomationStep, ManualAutomationStepState } from '../../../gql/graphql.js';
import {
  AUTOMATION_STEPS,
  groupAutomationEvents,
  summarizeAutomationEvents,
  type ManualAutomationsRunEvent,
} from '../manual-automations-events.js';

function status(
  step: ManualAutomationStep,
  state: ManualAutomationStepState,
  extra: { affectedCount?: number; errors?: string[]; notes?: string[] } = {},
): ManualAutomationsRunEvent {
  return {
    __typename: 'ManualAutomationStepStatus',
    step,
    state,
    affectedCount: extra.affectedCount ?? null,
    errors: extra.errors ?? null,
    notes: extra.notes ?? null,
  };
}

function transaction(id: string) {
  return {
    id,
    chargeId: `charge-of-${id}`,
    eventDate: '2026-01-10',
    sourceDescription: 'description',
    amount: { formatted: '₪ 10.00' },
    account: { id: 'account-1', name: 'Account' },
  } as const;
}

const merge: ManualAutomationsRunEvent = {
  __typename: 'ChargesMergedByReference',
  reference: 'REF-1',
  baseCharge: {
    id: 'charge-a',
    userDescription: null,
    minEventDate: '2026-01-10',
    totalAmount: { formatted: '₪ 10.00' },
    counterparty: null,
  },
  mergedCharges: [
    { id: 'charge-b', description: null, date: null, amount: null },
    { id: 'charge-c', description: null, date: null, amount: null },
  ],
};

const deelCharge: ManualAutomationsRunEvent = {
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
};

describe('groupAutomationEvents', () => {
  it('reports steps without a status as pending', () => {
    const { steps } = groupAutomationEvents([]);

    expect(Object.values(steps).map(step => step.state)).toEqual(AUTOMATION_STEPS.map(() => 'PENDING'));
    expect(Object.keys(steps)).toEqual([...AUTOMATION_STEPS]);
  });

  it('keeps the latest status of each step and collects the changes', () => {
    const events: ManualAutomationsRunEvent[] = [
      status(ManualAutomationStep.FlagForeignFees, ManualAutomationStepState.Running),
      { __typename: 'ForeignFeeTransactionFlagged', transaction: transaction('fee-1') },
      status(ManualAutomationStep.FlagForeignFees, ManualAutomationStepState.Succeeded, { affectedCount: 1 }),
      status(ManualAutomationStep.MergeChargesByReference, ManualAutomationStepState.Running),
      merge,
    ];

    const view = groupAutomationEvents(events);

    expect(view.steps[ManualAutomationStep.FlagForeignFees]).toEqual({
      state: ManualAutomationStepState.Succeeded,
      affectedCount: 1,
      errors: [],
      notes: [],
    });
    expect(view.steps[ManualAutomationStep.MergeChargesByReference].state).toBe(ManualAutomationStepState.Running);
    expect(view.steps[ManualAutomationStep.FillCreditcardDebitDates].state).toBe('PENDING');
    expect(view.flaggedFees.map(fee => fee.transaction.id)).toEqual(['fee-1']);
    expect(view.mergedCharges).toEqual([merge]);
    expect(view.filledDebitDates).toEqual([]);
    expect(view.deelCharges).toEqual([]);
  });

  it('keeps the SWIFT merges apart from the merges by reference', () => {
    const swiftMerge: ManualAutomationsRunEvent = { ...merge, reference: 'SWIFT-REF' };
    const view = groupAutomationEvents([
      status(ManualAutomationStep.MergeChargesByReference, ManualAutomationStepState.Running),
      merge,
      status(ManualAutomationStep.MergeChargesByReference, ManualAutomationStepState.Succeeded, { affectedCount: 1 }),
      status(ManualAutomationStep.MergeSwiftCharges, ManualAutomationStepState.Running),
      swiftMerge,
      status(ManualAutomationStep.MergeSwiftCharges, ManualAutomationStepState.Succeeded, { affectedCount: 1 }),
    ]);

    expect(view.mergedCharges).toEqual([merge]);
    expect(view.swiftMerges).toEqual([swiftMerge]);
    expect(summarizeAutomationEvents([
      status(ManualAutomationStep.MergeSwiftCharges, ManualAutomationStepState.Running),
      swiftMerge,
    ]).description).toMatch(/^2 charges merged/);
  });

  it('keeps the bank transfer fee merges apart from the other merges', () => {
    const feeMerge: ManualAutomationsRunEvent = { ...merge, reference: '34901667' };
    const view = groupAutomationEvents([
      status(ManualAutomationStep.MergeTransferFeeCharges, ManualAutomationStepState.Running),
      feeMerge,
      status(ManualAutomationStep.MergeTransferFeeCharges, ManualAutomationStepState.Succeeded, { affectedCount: 1 }),
    ]);

    expect(view.transferFeeMerges).toEqual([feeMerge]);
    expect(view.mergedCharges).toEqual([]);
    expect(view.swiftMerges).toEqual([]);
    expect(summarizeAutomationEvents([
      status(ManualAutomationStep.MergeTransferFeeCharges, ManualAutomationStepState.Running),
      feeMerge,
    ]).description).toMatch(/^2 charges merged/);
  });

  it('keeps the own-transfer and invoice-payment merges apart, and counts what they changed', () => {
    const transferMerge: ManualAutomationsRunEvent = { ...merge, reference: 'withdrawal-1' };
    const paymentMerge: ManualAutomationsRunEvent = { ...merge, reference: '10234' };
    const counterpartySet: ManualAutomationsRunEvent = {
      __typename: 'OwnTransferCounterpartySet',
      transaction: transaction('deposit-1'),
      counterparty: { id: 'business-wallet', name: 'Wallet' },
    };
    const events = [
      status(ManualAutomationStep.MergeOwnAccountTransfers, ManualAutomationStepState.Running),
      counterpartySet,
      transferMerge,
      status(ManualAutomationStep.MergeOwnAccountTransfers, ManualAutomationStepState.Succeeded, { affectedCount: 2 }),
      status(ManualAutomationStep.MergeInvoicePayments, ManualAutomationStepState.Running),
      paymentMerge,
    ];
    const view = groupAutomationEvents(events);

    expect(view.ownTransferMerges).toEqual([transferMerge]);
    expect(view.ownTransferCounterparties).toEqual([counterpartySet]);
    expect(view.invoicePaymentMerges).toEqual([paymentMerge]);
    expect(view.mergedCharges).toEqual([]);
    expect(summarizeAutomationEvents(events).description).toMatch(
      /^4 charges merged .* 1 counterparty set on transfers between your accounts/,
    );
  });

  it('keeps the securities withholding corrections apart from the other merges, and counts them', () => {
    const correctionMerge: ManualAutomationsRunEvent = { ...merge, reference: '7654321 2025-03-19' };
    const events = [
      status(ManualAutomationStep.MergeDividendCorrectionCharges, ManualAutomationStepState.Running),
      correctionMerge,
      status(ManualAutomationStep.MergeDividendCorrectionCharges, ManualAutomationStepState.Succeeded, { affectedCount: 1 }),
    ];
    const view = groupAutomationEvents(events);

    expect(view.dividendCorrectionMerges).toEqual([correctionMerge]);
    expect(view.mergedCharges).toEqual([]);
    expect(summarizeAutomationEvents(events).description).toMatch(
      new RegExp(`^${correctionMerge.mergedCharges.length} charges? merged`),
    );
  });

  it('collects the charges the Deel step pulled', () => {
    const view = groupAutomationEvents([
      status(ManualAutomationStep.FetchDeelDocuments, ManualAutomationStepState.Running),
      deelCharge,
      status(ManualAutomationStep.FetchDeelDocuments, ManualAutomationStepState.Succeeded, { affectedCount: 1 }),
    ]);

    expect(view.deelCharges).toEqual([deelCharge]);
    expect(view.steps[ManualAutomationStep.FetchDeelDocuments].state).toBe(ManualAutomationStepState.Succeeded);
  });

  it('keeps the Deel payment merges apart from the other merges, and counts them', () => {
    const deelPaymentMerge: ManualAutomationsRunEvent = {
      ...merge,
      reference: 'payment-1',
      mergedCharges: [{ id: 'charge-transfer', description: null, date: null, amount: null }],
    };
    const events = [
      status(ManualAutomationStep.MergeChargesByReference, ManualAutomationStepState.Running),
      merge,
      status(ManualAutomationStep.MergeChargesByReference, ManualAutomationStepState.Succeeded, { affectedCount: 1 }),
      status(ManualAutomationStep.MergeDeelPaymentCharges, ManualAutomationStepState.Running),
      deelPaymentMerge,
      status(ManualAutomationStep.MergeDeelPaymentCharges, ManualAutomationStepState.Succeeded, { affectedCount: 1 }),
    ];

    const view = groupAutomationEvents(events);

    expect(view.mergedCharges).toEqual([merge]);
    expect(view.deelPaymentMerges).toEqual([deelPaymentMerge]);
    expect(view.swiftMerges).toEqual([]);
    expect(summarizeAutomationEvents(events).description).toMatch(/^3 charges merged/);
  });
});

describe('summarizeAutomationEvents', () => {
  it('counts merged-away charges, flagged fees and filled debit dates', () => {
    const summary = summarizeAutomationEvents([
      merge,
      { __typename: 'ForeignFeeTransactionFlagged', transaction: transaction('fee-1') },
      {
        __typename: 'CreditcardDebitDateFilled',
        debitDate: '2026-02-02',
        transaction: transaction('cc-1'),
      },
      {
        __typename: 'CreditcardDebitDateFilled',
        debitDate: '2026-02-02',
        transaction: transaction('cc-2'),
      },
      deelCharge,
    ]);

    expect(summary).toEqual({
      failed: false,
      withErrors: false,
      description:
        '2 charges merged · 1 fee flagged · 2 debit dates filled · 1 Deel charge pulled',
    });
  });

  it('leaves Deel out when it is not connected', () => {
    expect(
      summarizeAutomationEvents([
        status(ManualAutomationStep.FetchDeelDocuments, ManualAutomationStepState.NotConfigured, {
          affectedCount: 0,
        }),
      ]).description,
    ).toBe('0 charges merged · 0 fees flagged · 0 debit dates filled');
  });

  it('flags failed and partially failed runs', () => {
    expect(
      summarizeAutomationEvents([
        status(ManualAutomationStep.FlagForeignFees, ManualAutomationStepState.Failed, { errors: ['boom'] }),
      ]),
    ).toMatchObject({ failed: true, withErrors: false });
    expect(
      summarizeAutomationEvents([
        status(ManualAutomationStep.MergeChargesByReference, ManualAutomationStepState.CompletedWithErrors, {
          errors: ['one merge failed'],
        }),
      ]),
    ).toMatchObject({ failed: false, withErrors: true });
  });
});
