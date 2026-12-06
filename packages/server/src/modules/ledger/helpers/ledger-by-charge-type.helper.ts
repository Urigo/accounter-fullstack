import { GraphQLError, GraphQLResolveInfo } from 'graphql';
import { Injector } from 'graphql-modules';
import type {
  CommonError,
  Maybe,
  ResolverFn,
  ResolversParentTypes,
  ResolversTypes,
  ResolverTypeWrapper,
} from '../../../__generated__/types.js';
import { ChargeTypeEnum } from '../../../shared/enums.js';
import { LedgerRecordsProto } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { BusinessTripAttendeesProvider } from '../../business-trips/providers/business-trips-attendees.provider.js';
import { getChargeType } from '../../charges/helpers/charge-type.js';
import { getChargeBusinesses } from '../../charges/helpers/common.helper.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import { LedgerProvider } from '../providers/ledger.provider.js';
import { UnbalancedBusinessesProvider } from '../providers/unbalanced-businesses.provider.js';
import { generateLedgerRecordsForBankDeposit } from '../resolvers/ledger-generation/bank-deposit-ledger-generation.resolver.js';
import { generateLedgerRecordsForBusinessTrip } from '../resolvers/ledger-generation/business-trip-ledger-generation.resolver.js';
import { generateLedgerRecordsForCommonCharge } from '../resolvers/ledger-generation/common-ledger-generation.resolver.js';
import { generateLedgerRecordsForConversion } from '../resolvers/ledger-generation/conversion-ledger-generation.resolver.js';
import { generateLedgerRecordsForDividend } from '../resolvers/ledger-generation/dividend-ledger-generation.resolver.js';
import { generateLedgerRecordsForFinancialCharge } from '../resolvers/ledger-generation/financial-ledger-generation.resolver.js';
import { generateLedgerRecordsForForeignSecurities } from '../resolvers/ledger-generation/foreign-securities-ledger-generation.resolver.js';
import { generateLedgerRecordsForInternalTransfer } from '../resolvers/ledger-generation/internal-transfer-ledger-generation.resolver.js';
import { generateLedgerRecordsForMonthlyVat } from '../resolvers/ledger-generation/monthly-vat-ledger-generation.resolver.js';
import { generateLedgerRecordsForSalary } from '../resolvers/ledger-generation/salary-ledger-generation.resolver.js';
import { splitBankDepositTransactions } from './bank-deposit-ledger-generation.helper.js';
import { splitFeeTransactions } from './fee-transactions.js';
import { isChargeLocked } from './ledger-lock.js';

const resolveLockedCharge: ResolverFn<
  Maybe<ResolversTypes['GeneratedLedgerRecords']>,
  ResolversParentTypes['Charge'],
  GraphQLModules.Context,
  object
> = async (charge, _, context, __) => {
  try {
    const records = await context.injector
      .get(LedgerProvider)
      .getLedgerRecordsByChargesIdLoader.load(charge.id);

    return {
      records,
      charge,
      balance: {
        isBalanced: true,
        unbalancedEntities: [],
        balanceSum: 0,
        financialEntities: [],
      },
      errors: [],
    };
  } catch (e) {
    console.error(e);
    throw new GraphQLError(`Error loading ledger records for charge ID="${charge.id}"`);
  }
};

export async function ledgerGenerationByCharge(
  charge: IGetChargesByIdsResult,
  params: {
    insertLedgerRecordsIfNotExists: boolean;
  },
  context: GraphQLModules.ModuleContext,
  info: GraphQLResolveInfo,
): Promise<Maybe<ResolverTypeWrapper<CommonError | LedgerRecordsProto>>> {
  const { injector } = context;
  const { ledgerLock } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  if (await isChargeLocked(charge, injector, ledgerLock)) {
    return resolveLockedCharge(charge, params, context, info);
  }
  const chargeType = await getChargeType(charge, injector);
  type LedgerGenFunction = ResolverFn<
    Maybe<ResolverTypeWrapper<CommonError | LedgerRecordsProto>>,
    IGetChargesByIdsResult,
    GraphQLModules.ModuleContext,
    {
      insertLedgerRecordsIfNotExists: boolean;
    }
  >;

  const ledgerGenerationMap: Record<ChargeTypeEnum, LedgerGenFunction> = {
    [ChargeTypeEnum.Common]: generateLedgerRecordsForCommonCharge,
    [ChargeTypeEnum.Conversion]: generateLedgerRecordsForConversion,
    [ChargeTypeEnum.Salary]: generateLedgerRecordsForSalary,
    [ChargeTypeEnum.InternalTransfer]: generateLedgerRecordsForInternalTransfer,
    [ChargeTypeEnum.Dividend]: generateLedgerRecordsForDividend,
    [ChargeTypeEnum.BusinessTrip]: generateLedgerRecordsForBusinessTrip,
    [ChargeTypeEnum.MonthlyVat]: generateLedgerRecordsForMonthlyVat,
    [ChargeTypeEnum.BankDeposit]: generateLedgerRecordsForBankDeposit,
    [ChargeTypeEnum.ForeignSecurities]: generateLedgerRecordsForForeignSecurities,
    [ChargeTypeEnum.CreditcardBankCharge]: generateLedgerRecordsForCommonCharge,
    [ChargeTypeEnum.Financial]: generateLedgerRecordsForFinancialCharge,
  };

  const generationFunction = ledgerGenerationMap[chargeType];

  if (generationFunction) {
    return generationFunction(charge, params, context, info);
  }

  throw new Error(`Unknown charge type: ${chargeType}`);
}

/**
 * The businesses a charge's ledger may leave unbalanced, as its ledger generator allows them, for
 * checking the balance of ledger records that were stored rather than just generated.
 * `ledgerBalance` is the per-entity balance of those records (debits negative), keyed by entity
 * id. Returns undefined where the charge type allows no unbalanced business.
 */
export async function ledgerUnbalancedBusinessesByCharge(
  charge: IGetChargesByIdsResult,
  injector: Injector,
  ledgerBalance: ReadonlyMap<string, { amount: number; entityId: string }>,
): Promise<Set<string> | undefined> {
  const chargeType = await getChargeType(charge, injector);
  switch (chargeType) {
    // a credit-card bank charge is generated by the common charge generator, which allows the
    // same businesses
    case ChargeTypeEnum.Common:
    case ChargeTypeEnum.Salary:
    case ChargeTypeEnum.CreditcardBankCharge: {
      const unbalancedBusinesses = await injector
        .get(UnbalancedBusinessesProvider)
        .getChargeUnbalancedBusinessesByChargeIds.load(charge.id);

      const allowedUnbalancedBusinesses = new Set(
        unbalancedBusinesses.map(({ business_id }) => business_id),
      );
      return allowedUnbalancedBusinesses;
    }
    case ChargeTypeEnum.Conversion:
      return undefined;
    case ChargeTypeEnum.InternalTransfer:
      return undefined;
    case ChargeTypeEnum.Dividend:
      ///////////
      // TODO //
      //////////
      return undefined;
    case ChargeTypeEnum.BusinessTrip: {
      const businessTripAttendees = await injector
        .get(BusinessTripAttendeesProvider)
        .getBusinessTripsAttendeesByChargeIdLoader.load(charge.id);

      const allowedUnbalancedBusinesses = new Set(
        businessTripAttendees.map(attendee => attendee.id),
      );
      return allowedUnbalancedBusinesses;
    }
    case ChargeTypeEnum.MonthlyVat:
      return undefined;
    case ChargeTypeEnum.BankDeposit: {
      // the deposit business is a carried balance-sheet account: it balances across the deposit's
      // charges, not within one
      const [
        transactions,
        { mainBusinessId },
        {
          bankDeposits: { bankDepositBusinessId },
        },
      ] = await Promise.all([
        injector.get(TransactionsProvider).transactionsByChargeIDLoader.load(charge.id),
        getChargeBusinesses(charge.id, injector),
        injector.get(AdminContextProvider).getVerifiedAdminContext(),
      ]);
      const mainTransaction = splitBankDepositTransactions(transactions)?.mainTransaction;
      const depositAccountId =
        mainTransaction?.business_id ?? bankDepositBusinessId ?? mainBusinessId;
      return depositAccountId ? new Set([depositAccountId]) : undefined;
    }
    case ChargeTypeEnum.ForeignSecurities: {
      // A bought security keeps its balance as a holding: allow the account each purchase (a main,
      // non-fee transaction paying out) was booked to, while its balance across the charge is
      // still a debit.
      const transactions = await injector
        .get(TransactionsProvider)
        .transactionsByChargeIDLoader.load(charge.id);
      const { mainTransactions } = splitFeeTransactions(transactions);
      return new Set(
        mainTransactions
          .filter(transaction => Number(transaction.amount) <= 0)
          .map(transaction => transaction.business_id)
          .filter(
            (accountId): accountId is string =>
              !!accountId && (ledgerBalance.get(accountId)?.amount ?? 0) < 0,
          ),
      );
    }
    case ChargeTypeEnum.Financial:
      // Financial charges (revaluations, reserves, depreciation, tax expenses, opening balances)
      // book one side of carried balance-sheet accounts, and their generators report them as
      // balanced. Allow every entity they touch; the records must still sum to zero.
      return new Set(Array.from(ledgerBalance.values(), ({ entityId }) => entityId));
    default:
      throw new Error(`Unknown charge type: ${chargeType}`);
  }
}
