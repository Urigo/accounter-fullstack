import { useMemo, type ReactElement } from 'react';
import { Client, Provider, type Exchange, type OperationResult } from 'urql';
import { filter, make, mergeMap, pipe } from 'wonka';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ManualAutomationStep, ManualAutomationStepState } from '../../gql/graphql.js';
import type { TimelessDateString } from '../../helpers/index.js';
import { Toaster } from '../ui/sonner.js';
import { ManualAutomations, ManualAutomationsView } from './index.js';
import type { ManualAutomationsRunEvent } from './manual-automations-events.js';

// --- fixtures -------------------------------------------------------------------------------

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

function transaction(
  id: string,
  {
    eventDate,
    amount,
    description,
    account,
  }: { eventDate: TimelessDateString; amount: string; description: string; account: string },
) {
  return {
    id,
    chargeId: `charge-of-${id}`,
    eventDate,
    sourceDescription: description,
    amount: { formatted: amount },
    account: { id: `account-${account}`, name: account },
  };
}

const flaggedFees: ManualAutomationsRunEvent[] = [
  {
    __typename: 'ForeignFeeTransactionFlagged',
    transaction: transaction('fee-1', {
      eventDate: '2026-09-02',
      amount: '$ -12.00',
      description: 'העברת מט"ח - עמלה',
      account: 'Poalim USD ••1234',
    }),
  },
  {
    __typename: 'ForeignFeeTransactionFlagged',
    transaction: transaction('fee-2', {
      eventDate: '2026-09-15',
      amount: '€ -8.50',
      description: 'העברת מט"ח - עמלת תיווך',
      account: 'Poalim EUR ••5678',
    }),
  },
];

const mergedCharges: ManualAutomationsRunEvent[] = [
  {
    __typename: 'ChargesMergedByReference',
    reference: '4471902',
    baseCharge: {
      id: 'charge-acme',
      userDescription: 'Monthly hosting',
      minEventDate: '2026-09-03',
      totalAmount: { formatted: '$ -1,212.00' },
      counterparty: { id: 'business-acme', name: 'Acme Cloud Ltd' },
    },
    mergedCharges: [
      {
        id: 'charge-acme-fee',
        description: 'העברת מט"ח - עמלה',
        date: '2026-09-03',
        amount: { formatted: '$ -12.00' },
      },
    ],
  },
  {
    __typename: 'ChargesMergedByReference',
    reference: '00918273',
    baseCharge: {
      id: 'charge-securities',
      userDescription: null,
      minEventDate: '2026-09-10',
      totalAmount: { formatted: '$ 25,000.00' },
      counterparty: { id: 'business-broker', name: 'Interactive Brokers' },
    },
    mergedCharges: [
      {
        id: 'charge-securities-1',
        description: 'FSEC 00918273',
        date: '2026-09-10',
        amount: { formatted: '$ 12,500.00' },
      },
      {
        id: 'charge-securities-2',
        description: 'ניע"ז 00918273',
        date: '2026-09-10',
        amount: null,
      },
    ],
  },
];

const filledDebitDates: ManualAutomationsRunEvent[] = [
  {
    __typename: 'CreditcardDebitDateFilled',
    debitDate: '2026-10-02',
    transaction: transaction('cc-1', {
      eventDate: '2026-09-05',
      amount: '₪ -349.90',
      description: 'SUPER-PHARM TEL AVIV',
      account: 'Isracard ••4821',
    }),
  },
  {
    __typename: 'CreditcardDebitDateFilled',
    debitDate: '2026-10-02',
    transaction: transaction('cc-2', {
      eventDate: '2026-09-11',
      amount: '₪ -1,120.00',
      description: 'EL AL ISRAEL AIRLINES',
      account: 'Isracard ••4821',
    }),
  },
  {
    __typename: 'CreditcardDebitDateFilled',
    debitDate: '2026-10-10',
    transaction: transaction('cc-3', {
      eventDate: '2026-09-18',
      amount: '₪ -86.00',
      description: 'WOLT',
      account: 'Amex ••0917',
    }),
  },
];

const deelCharges: ManualAutomationsRunEvent[] = [
  {
    __typename: 'DeelChargeSynced',
    isNew: true,
    invoiceCount: 2,
    charge: {
      id: 'charge-deel-october',
      userDescription: 'Deel payment for Dana, Omer',
      minDocumentsDate: '2026-10-01',
      totalAmount: { formatted: '$ -9,840.00' },
      counterparty: { id: 'business-deel', name: 'Deel' },
    },
  },
  {
    __typename: 'DeelChargeSynced',
    isNew: false,
    invoiceCount: 1,
    charge: {
      id: 'charge-deel-september',
      userDescription: 'Deel payment for Dana',
      minDocumentsDate: '2026-09-01',
      totalAmount: { formatted: '$ -4,920.00' },
      counterparty: { id: 'business-deel', name: 'Deel' },
    },
  },
];

const swiftMerges: ManualAutomationsRunEvent[] = [
  {
    __typename: 'ChargesMergedByReference',
    reference: '0012345678AB',
    baseCharge: {
      id: 'charge-swift-transfer',
      userDescription: 'Consulting, October',
      minEventDate: '2026-11-16',
      totalAmount: { formatted: '$ 5,885.00' },
      counterparty: { id: 'business-acme', name: 'Acme Inc' },
    },
    mergedCharges: [
      {
        id: 'charge-swift-fee',
        description: 'Swift Fee: ACME INC 0012345678AB',
        date: '2026-11-16',
        amount: { formatted: '$ -7.50' },
      },
    ],
  },
];

const ownTransfers: ManualAutomationsRunEvent[] = [
  {
    __typename: 'OwnTransferCounterpartySet',
    counterparty: { id: 'business-payoneer', name: 'Payoneer' },
    transaction: transaction('deposit-1', {
      eventDate: '2026-11-20',
      amount: '$ 972.50',
      description: 'Transfer EXAMPLE SOF',
      account: 'Poalim USD ••1234',
    }),
  },
  {
    __typename: 'ChargesMergedByReference',
    reference: '900000001',
    baseCharge: {
      id: 'charge-withdrawal',
      userDescription: 'Payoneer to Poalim transfer',
      minEventDate: '2026-11-18',
      totalAmount: { formatted: '$ -7.50' },
      counterparty: null,
    },
    mergedCharges: [
      {
        id: 'charge-deposit',
        description: 'Transfer EXAMPLE SOF',
        date: '2026-11-18',
        amount: { formatted: '$ 1,992.50' },
      },
    ],
  },
];

const invoicePaymentMerges: ManualAutomationsRunEvent[] = [
  {
    __typename: 'ChargesMergedByReference',
    reference: '10234',
    baseCharge: {
      id: 'charge-invoice',
      userDescription: 'Consulting, November',
      minEventDate: '2026-11-25',
      totalAmount: { formatted: '$ 1,500.00' },
      counterparty: { id: 'business-acme', name: 'Acme Inc' },
    },
    mergedCharges: [
      {
        id: 'charge-payment',
        description: 'Payment from ACME INC | 10234',
        date: '2026-11-25',
        amount: { formatted: '$ 1,500.00' },
      },
    ],
  },
];

const deelPaymentMerges: ManualAutomationsRunEvent[] = [
  {
    __typename: 'ChargesMergedByReference',
    reference: 'pay_7Fq2kZ9wLm3xR8vB1n',
    baseCharge: {
      id: 'charge-deel-september',
      userDescription: 'Deel payment for Dana',
      minEventDate: '2026-10-02',
      totalAmount: { formatted: '$ -4,920.00' },
      counterparty: { id: 'business-deel', name: 'Deel' },
    },
    mergedCharges: [
      {
        id: 'charge-deel-transfer',
        description: 'העברה לחו"ל DEEL INC',
        date: '2026-10-02',
        amount: { formatted: '$ -4,920.00' },
      },
    ],
  },
];

/** A full successful run, in the order the server streams it. */
const completedRun: ManualAutomationsRunEvent[] = [
  status(ManualAutomationStep.FlagForeignFees, ManualAutomationStepState.Running),
  ...flaggedFees,
  status(ManualAutomationStep.FlagForeignFees, ManualAutomationStepState.Succeeded, {
    affectedCount: 2,
  }),
  status(ManualAutomationStep.MergeChargesByReference, ManualAutomationStepState.Running),
  ...mergedCharges,
  status(ManualAutomationStep.MergeChargesByReference, ManualAutomationStepState.Succeeded, {
    affectedCount: 2,
  }),
  status(ManualAutomationStep.MergeSwiftCharges, ManualAutomationStepState.Running),
  ...swiftMerges,
  status(ManualAutomationStep.MergeSwiftCharges, ManualAutomationStepState.Succeeded, {
    affectedCount: 1,
  }),
  status(ManualAutomationStep.MergeOwnAccountTransfers, ManualAutomationStepState.Running),
  ...ownTransfers,
  status(
    ManualAutomationStep.MergeOwnAccountTransfers,
    ManualAutomationStepState.CompletedWithErrors,
    {
      affectedCount: 2,
      errors: [
        'Left the withdrawal "900000002" of 2026-11-20 (-980.00 USD) for you to merge: more than one transfer of this amount fits',
      ],
    },
  ),
  status(ManualAutomationStep.MergeInvoicePayments, ManualAutomationStepState.Running),
  ...invoicePaymentMerges,
  status(ManualAutomationStep.MergeInvoicePayments, ManualAutomationStepState.Succeeded, {
    affectedCount: 1,
  }),
  status(ManualAutomationStep.FillCreditcardDebitDates, ManualAutomationStepState.Running),
  ...filledDebitDates,
  status(ManualAutomationStep.FillCreditcardDebitDates, ManualAutomationStepState.Succeeded, {
    affectedCount: 3,
  }),
  status(ManualAutomationStep.FetchDeelDocuments, ManualAutomationStepState.Running),
  ...deelCharges,
  status(ManualAutomationStep.FetchDeelDocuments, ManualAutomationStepState.Succeeded, {
    affectedCount: 2,
  }),
  status(ManualAutomationStep.MergeDeelPaymentCharges, ManualAutomationStepState.Running),
  ...deelPaymentMerges,
  status(ManualAutomationStep.MergeDeelPaymentCharges, ManualAutomationStepState.Succeeded, {
    affectedCount: 1,
  }),
];

// --- live stream harness --------------------------------------------------------------------

/**
 * Answers the `RunManualAutomations` mutation the way the server does with `@stream`: one result per
 * event, each carrying everything received so far, with `hasNext` set until the last one.
 */
function streamingExchange(
  events: readonly ManualAutomationsRunEvent[],
  delayMs: number,
): Exchange {
  return () => operations$ =>
    pipe(
      operations$,
      filter(operation => operation.kind === 'mutation'),
      mergeMap(operation =>
        make<OperationResult>(({ next, complete }) => {
          let received = 0;
          const timer = setInterval(() => {
            received++;
            next({
              operation,
              data: {
                runManualAutomations: {
                  __typename: 'ManualAutomationsRun',
                  events: events.slice(0, received),
                },
              },
              error: undefined,
              extensions: undefined,
              hasNext: received < events.length,
              stale: false,
            });
            if (received >= events.length) {
              clearInterval(timer);
              complete();
            }
          }, delayMs);
          return () => clearInterval(timer);
        }),
      ),
    );
}

function LiveStreamHarness({
  events,
  delayMs,
}: {
  events: readonly ManualAutomationsRunEvent[];
  delayMs: number;
}): ReactElement {
  const client = useMemo(
    () => new Client({ url: '/graphql', exchanges: [streamingExchange(events, delayMs)] }),
    [events, delayMs],
  );
  return (
    <Provider value={client}>
      <ManualAutomations />
      <Toaster />
    </Provider>
  );
}

// --- stories --------------------------------------------------------------------------------

const meta = {
  title: 'Screens/ManualAutomations',
  component: ManualAutomationsView,
  parameters: { layout: 'padded' },
  args: { running: false, events: [], onRun: () => void 0 },
} satisfies Meta<typeof ManualAutomationsView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Before the first run of the session. */
export const NotRunYet: Story = {};

/** A user without the business owner role, whom the server would refuse. */
export const NotAllowed: Story = {
  args: { canRun: false },
};

/** Mid-run: fees are done, merges are streaming in, debit dates have not started. */
export const Running: Story = {
  args: {
    running: true,
    events: completedRun.slice(0, completedRun.indexOf(mergedCharges[0]) + 1),
  },
};

export const Completed: Story = {
  args: { events: completedRun },
};

export const NothingToUpdate: Story = {
  args: {
    events: [
      status(ManualAutomationStep.FlagForeignFees, ManualAutomationStepState.Succeeded, {
        affectedCount: 0,
      }),
      status(ManualAutomationStep.MergeChargesByReference, ManualAutomationStepState.Succeeded, {
        affectedCount: 0,
      }),
      status(ManualAutomationStep.FillCreditcardDebitDates, ManualAutomationStepState.Succeeded, {
        affectedCount: 0,
      }),
      status(ManualAutomationStep.FetchDeelDocuments, ManualAutomationStepState.Succeeded, {
        affectedCount: 0,
      }),
    ],
  },
};

/** One merge failed; the run carried on with the next step. */
export const CompletedWithErrors: Story = {
  args: {
    events: [
      status(ManualAutomationStep.FlagForeignFees, ManualAutomationStepState.Succeeded, {
        affectedCount: 2,
      }),
      ...flaggedFees,
      mergedCharges[0],
      status(
        ManualAutomationStep.MergeChargesByReference,
        ManualAutomationStepState.CompletedWithErrors,
        {
          affectedCount: 1,
          errors: [
            'Failed to merge reference "00918273" into charge ID=charge-securities: Charge is locked by ledger lock',
          ],
        },
      ),
      ...filledDebitDates,
      status(ManualAutomationStep.FillCreditcardDebitDates, ManualAutomationStepState.Succeeded, {
        affectedCount: 3,
      }),
      ...deelCharges,
      status(ManualAutomationStep.FetchDeelDocuments, ManualAutomationStepState.Succeeded, {
        affectedCount: 2,
        notes: [
          'INV-e9z5g4n-2026-0000001: a fee invoice of 0 that Deel has not issued a receipt for yet. If Deel paid it from prepaid credits, a later sync books those credits once the receipt is issued. Do not book them by hand',
        ],
      }),
    ],
  },
};

/** The first step failed, so the others were skipped. */
export const StepFailed: Story = {
  args: {
    events: [
      status(ManualAutomationStep.FlagForeignFees, ManualAutomationStepState.Failed, {
        errors: ['Connection terminated unexpectedly'],
      }),
      status(ManualAutomationStep.MergeChargesByReference, ManualAutomationStepState.Skipped),
      status(ManualAutomationStep.FillCreditcardDebitDates, ManualAutomationStepState.Skipped),
      status(ManualAutomationStep.FetchDeelDocuments, ManualAutomationStepState.Skipped),
      status(ManualAutomationStep.MergeDeelPaymentCharges, ManualAutomationStepState.Skipped),
    ],
  },
};

/** The fix-ups ran, but the business has no Deel credentials, so the Deel pull did not. */
export const DeelNotConfigured: Story = {
  args: {
    adminBusinessId: 'business-admin',
    events: [
      ...completedRun.slice(0, completedRun.indexOf(filledDebitDates.at(-1)!) + 2),
      status(ManualAutomationStep.FetchDeelDocuments, ManualAutomationStepState.NotConfigured, {
        affectedCount: 0,
      }),
      status(
        ManualAutomationStep.MergeDeelPaymentCharges,
        ManualAutomationStepState.NotConfigured,
        {
          affectedCount: 0,
        },
      ),
    ],
  },
};

/** Deel answered with an invoice for a contract that is not linked to a business yet. */
export const DeelFailed: Story = {
  args: {
    events: [
      ...completedRun.slice(0, completedRun.indexOf(filledDebitDates.at(-1)!) + 2),
      status(ManualAutomationStep.FetchDeelDocuments, ManualAutomationStepState.Failed, {
        errors: [
          'Error fetching Deel invoices: Deel contract ID [3xkq7m2] not found in DB. Match business to the following contract details: …',
        ],
      }),
      status(ManualAutomationStep.MergeDeelPaymentCharges, ManualAutomationStepState.Skipped),
    ],
  },
};

/**
 * The real screen against a mocked client that streams a full run: click "Run automations",
 * confirm, and watch each step fill in as its events arrive.
 */
export const LiveStream: Story = {
  render: () => <LiveStreamHarness events={completedRun} delayMs={400} />,
};
