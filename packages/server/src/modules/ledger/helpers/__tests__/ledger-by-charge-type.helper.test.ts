import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { BusinessTripAttendeesProvider } from '../../../business-trips/providers/business-trips-attendees.provider.js';
import { getChargeBusinesses } from '../../../charges/helpers/common.helper.js';
import type { charge_type, IGetChargesByIdsResult } from '../../../charges/types.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import type { IGetTransactionsByChargeIdsResult } from '../../../transactions/types.js';
import { buildTransaction } from '../../resolvers/ledger-generation/__tests__/helpers/ledger-generation-mocks.js';
import { UnbalancedBusinessesProvider } from '../../providers/unbalanced-businesses.provider.js';
import { ledgerUnbalancedBusinessesByCharge } from '../ledger-by-charge-type.helper.js';

vi.mock('../../../charges/helpers/common.helper.js', () => ({
  getChargeBusinesses: vi.fn(),
}));

/*
 * `Ledger.balance` checks stored ledger records with the businesses this helper allows to stay
 * unbalanced. It used to throw for four charge types, which failed every query selecting the
 * balance of such a charge.
 */

const OWNER = '00000000-0000-4000-8000-0000000000aa';
const CHARGE = '00000000-0000-4000-8000-0000000000c1';
const ACCOUNT = '00000000-0000-4000-8000-0000000000ac';
const MAIN_BUSINESS = '00000000-0000-4000-8000-0000000000b1';
const DEPOSIT_BUSINESS = '00000000-0000-4000-8000-0000000000d1';
const DEFAULT_DEPOSIT_BUSINESS = '00000000-0000-4000-8000-0000000000d2';
const INTEREST_BUSINESS = '00000000-0000-4000-8000-0000000000e1';
const SECURITY_A = '00000000-0000-4000-8000-0000000000f1';
const SECURITY_B = '00000000-0000-4000-8000-0000000000f2';
const BROKER = '00000000-0000-4000-8000-0000000000f3';
const FEES_BUSINESS = '00000000-0000-4000-8000-0000000000f4';
const UNBALANCED_BUSINESS = '00000000-0000-4000-8000-0000000000a1';
const TAX_CATEGORY = '00000000-0000-4000-8000-0000000000a2';

function charge(type: charge_type): IGetChargesByIdsResult {
  return { id: CHARGE, owner_id: OWNER, type } as IGetChargesByIdsResult;
}

function transaction(
  id: string,
  businessId: string,
  amount: string,
  isFee = false,
): IGetTransactionsByChargeIdsResult {
  return buildTransaction({
    id: `00000000-0000-4000-8000-00000000${id}`,
    chargeId: CHARGE,
    ownerId: OWNER,
    accountId: ACCOUNT,
    businessId,
    amount,
    currency: Currency.Ils,
    debitDate: '2025-03-14',
    isFee,
  });
}

/** A per-entity ledger balance as `Ledger.balance` builds it: debits negative. */
function balance(entries: Array<[string, number]>) {
  return new Map(entries.map(([entityId, amount]) => [entityId, { amount, entityId }]));
}

function makeInjector(
  options: {
    transactions?: IGetTransactionsByChargeIdsResult[];
    bankDepositBusinessId?: string | null;
  } = {},
): Injector {
  const providers = new Map<unknown, unknown>([
    [
      TransactionsProvider,
      { transactionsByChargeIDLoader: { load: async () => options.transactions ?? [] } },
    ],
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          bankDeposits: { bankDepositBusinessId: options.bankDepositBusinessId ?? null },
        }),
      },
    ],
    [
      UnbalancedBusinessesProvider,
      {
        getChargeUnbalancedBusinessesByChargeIds: {
          load: async () => [{ business_id: UNBALANCED_BUSINESS }],
        },
      },
    ],
    [
      BusinessTripAttendeesProvider,
      { getBusinessTripsAttendeesByChargeIdLoader: { load: async () => [{ id: 'attendee' }] } },
    ],
  ]);
  return {
    get: (token: unknown) => {
      const provider = providers.get(token);
      if (!provider) throw new Error('Unexpected provider requested');
      return provider;
    },
  } as unknown as Injector;
}

describe('ledgerUnbalancedBusinessesByCharge', () => {
  beforeEach(() => {
    vi.mocked(getChargeBusinesses).mockResolvedValue({
      mainBusinessId: MAIN_BUSINESS,
    } as Awaited<ReturnType<typeof getChargeBusinesses>>);
  });

  it.each<charge_type>([
    'COMMON',
    'BANK_DEPOSIT',
    'CREDITCARD_BANK',
    'DIVIDEND',
    'FOREIGN_SECURITIES',
    'INTERNAL',
    'VAT',
    'PAYROLL',
    'BUSINESS_TRIP',
    'CONVERSION',
    'FINANCIAL',
  ])('answers for a %s charge without throwing', async type => {
    // rejects, failing the test, for a type it does not handle
    await ledgerUnbalancedBusinessesByCharge(charge(type), makeInjector(), balance([]));
  });

  describe('bank deposit', () => {
    it('allows the business of the principal movement, the largest transaction', async () => {
      const injector = makeInjector({
        transactions: [
          transaction('0001', INTEREST_BUSINESS, '120'),
          transaction('0002', DEPOSIT_BUSINESS, '-50000'),
        ],
        bankDepositBusinessId: DEFAULT_DEPOSIT_BUSINESS,
      });
      const allowed = await ledgerUnbalancedBusinessesByCharge(
        charge('BANK_DEPOSIT'),
        injector,
        balance([]),
      );
      expect(allowed).toEqual(new Set([DEPOSIT_BUSINESS]));
    });

    it('falls back to the bank-deposit business of the admin context', async () => {
      const injector = makeInjector({ bankDepositBusinessId: DEFAULT_DEPOSIT_BUSINESS });
      const allowed = await ledgerUnbalancedBusinessesByCharge(
        charge('BANK_DEPOSIT'),
        injector,
        balance([]),
      );
      expect(allowed).toEqual(new Set([DEFAULT_DEPOSIT_BUSINESS]));
    });

    it('falls back to the main business of the charge', async () => {
      const allowed = await ledgerUnbalancedBusinessesByCharge(
        charge('BANK_DEPOSIT'),
        makeInjector(),
        balance([]),
      );
      expect(allowed).toEqual(new Set([MAIN_BUSINESS]));
    });

    it('allows none when no deposit business is known', async () => {
      vi.mocked(getChargeBusinesses).mockResolvedValue({
        mainBusinessId: null,
      } as Awaited<ReturnType<typeof getChargeBusinesses>>);
      const allowed = await ledgerUnbalancedBusinessesByCharge(
        charge('BANK_DEPOSIT'),
        makeInjector(),
        balance([]),
      );
      expect(allowed).toBeUndefined();
    });
  });

  describe('foreign securities', () => {
    it('allows each security bought while its balance across the charge is still a debit', async () => {
      const injector = makeInjector({
        transactions: [
          // two purchases: money paid out
          transaction('0011', SECURITY_A, '-1000'),
          transaction('0012', SECURITY_B, '-500'),
          // a sale: money in
          transaction('0013', BROKER, '300'),
          // a fee paid out, which is not a holding
          transaction('0014', FEES_BUSINESS, '-10', true),
        ],
      });
      const allowed = await ledgerUnbalancedBusinessesByCharge(
        charge('FOREIGN_SECURITIES'),
        injector,
        balance([
          [SECURITY_A, -1000],
          // bought, then sold beyond what was bought: a credit, so it is reported
          [SECURITY_B, 200],
          [BROKER, 300],
          [FEES_BUSINESS, -10],
        ]),
      );
      expect(allowed).toEqual(new Set([SECURITY_A]));
    });

    it('allows none for a charge of fees only', async () => {
      const injector = makeInjector({
        transactions: [transaction('0021', FEES_BUSINESS, '-10', true)],
      });
      const allowed = await ledgerUnbalancedBusinessesByCharge(
        charge('FOREIGN_SECURITIES'),
        injector,
        balance([[FEES_BUSINESS, -10]]),
      );
      expect(allowed).toEqual(new Set());
    });
  });

  it('allows the businesses the common generator allows for a credit-card bank charge', async () => {
    const allowed = await ledgerUnbalancedBusinessesByCharge(
      charge('CREDITCARD_BANK'),
      makeInjector(),
      balance([]),
    );
    expect(allowed).toEqual(new Set([UNBALANCED_BUSINESS]));
  });

  it('allows every entity a financial charge books', async () => {
    const allowed = await ledgerUnbalancedBusinessesByCharge(
      charge('FINANCIAL'),
      makeInjector(),
      balance([
        [DEPOSIT_BUSINESS, -75],
        [TAX_CATEGORY, 75],
      ]),
    );
    expect(allowed).toEqual(new Set([DEPOSIT_BUSINESS, TAX_CATEGORY]));
  });
});
