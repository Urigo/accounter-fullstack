import { Injector } from 'graphql-modules';
import { ChargeTypeEnum } from '../../../shared/enums.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import { getForeignSecuritiesBusinessIds } from '../../foreign-securities/helpers/foreign-securities-businesses.helper.js';
import { CreditCardStatementsProvider } from '../../transactions/providers/creditcard-statements.provider.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import type { charge_type, IGetChargesByIdsResult } from '../types.js';
import { getChargeBusinesses, isEnrichedFilteredCharge } from './common.helper.js';

export function normalizeDbType(chargeType: charge_type): ChargeTypeEnum {
  switch (chargeType) {
    case 'COMMON':
      return ChargeTypeEnum.Common;
    case 'BANK_DEPOSIT':
      return ChargeTypeEnum.BankDeposit;
    case 'CREDITCARD_BANK':
      return ChargeTypeEnum.CreditcardBankCharge;
    case 'DIVIDEND':
      return ChargeTypeEnum.Dividend;
    case 'FOREIGN_SECURITIES':
      return ChargeTypeEnum.ForeignSecurities;
    case 'INTERNAL':
      return ChargeTypeEnum.InternalTransfer;
    case 'VAT':
      return ChargeTypeEnum.MonthlyVat;
    case 'PAYROLL':
      return ChargeTypeEnum.Salary;
    case 'BUSINESS_TRIP':
      return ChargeTypeEnum.BusinessTrip;
    case 'CONVERSION':
      return ChargeTypeEnum.Conversion;
    case 'FINANCIAL':
      return ChargeTypeEnum.Financial;
    default:
      throw new Error(`Unsupported charge type: ${chargeType}`);
  }
}

export function normalizeOptionalDbType(
  chargeType?: charge_type | null,
): ChargeTypeEnum | undefined {
  if (!chargeType) {
    return undefined;
  }
  return normalizeDbType(chargeType);
}

/**
 * Request-scoped memoization of derived charge types, keyed by the
 * operation-scoped injector. A null-typed charge's type is derived from its
 * businesses/transactions and is probed up to ~10 times per charge by the
 * `__isTypeOf` chain (plus validation and suggestions) — cache the derivation
 * promise so it runs once per charge per request. Charges with an explicit
 * `type` bypass the cache entirely.
 */
const derivedChargeTypeCache = new WeakMap<Injector, Map<string, Promise<ChargeTypeEnum>>>();

export async function getChargeType(
  charge: IGetChargesByIdsResult,
  injector: Injector,
): Promise<ChargeTypeEnum> {
  const type = normalizeOptionalDbType(charge.type);
  if (type) {
    return type;
  }

  const cache = derivedChargeTypeCache.getOrInsertComputed(injector, () => new Map());
  const cached = cache.get(charge.id);
  if (cached) {
    return cached;
  }
  const derived = deriveChargeType(charge, injector);
  cache.set(charge.id, derived);
  return derived;
}

/**
 * Drops a charge's memoized derived type, for a caller that changed what it is derived from (say,
 * linked one of its bank transactions to a card statement) and reads the type again.
 */
export function forgetDerivedChargeType(injector: Injector, chargeId: string): void {
  derivedChargeTypeCache.get(injector)?.delete(chargeId);
}

async function deriveChargeType(
  charge: IGetChargesByIdsResult,
  injector: Injector,
): Promise<ChargeTypeEnum> {
  // A charge from the charges list carries its business trip and its transactions' accounts, so
  // its type needs no further reads.
  const enriched = isEnrichedFilteredCharge(charge);
  const [{ allBusinessIds, mainBusinessId }, isBusinessTrip, accountIds] = await Promise.all([
    getChargeBusinesses(charge, injector),
    enriched
      ? charge.business_trip_id != null
      : injector
          .get(BusinessTripsProvider)
          .getBusinessTripsByChargeIdLoader.load(charge.id)
          .then(trip => !!trip),
    enriched
      ? (charge.account_array ?? [])
      : injector
          .get(TransactionsProvider)
          .transactionsByChargeIDLoader.load(charge.id)
          .then(transactions => transactions.map(t => t.account_id)),
  ]);

  if (isBusinessTrip) {
    return ChargeTypeEnum.BusinessTrip;
  }

  const {
    bankDeposits: { bankDepositBusinessId },
    dividends: { dividendBusinessIds },
    authorities: { vatBusinessId },
    financialAccounts: { creditCardIds },
  } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

  if (
    bankDepositBusinessId &&
    (mainBusinessId === bankDepositBusinessId || allBusinessIds.includes(bankDepositBusinessId))
  ) {
    return ChargeTypeEnum.BankDeposit;
  }

  // The securities side is the general business *and* every per-security business: a trade's
  // counterparty is the security it traded, and the general one only where none was resolved.
  const foreignSecuritiesBusinessIds = await getForeignSecuritiesBusinessIds(injector);
  if (
    (mainBusinessId && foreignSecuritiesBusinessIds.has(mainBusinessId)) ||
    allBusinessIds.some(businessId => foreignSecuritiesBusinessIds.has(businessId))
  ) {
    return ChargeTypeEnum.ForeignSecurities;
  }

  if (new Set(accountIds.filter(Boolean)).size > 1) {
    return ChargeTypeEnum.InternalTransfer;
  }

  if (allBusinessIds.some(businessId => dividendBusinessIds.includes(businessId))) {
    return ChargeTypeEnum.Dividend;
  }

  if (mainBusinessId === vatBusinessId) {
    return ChargeTypeEnum.MonthlyVat;
  }

  // A card debit: counted against a card issuer business, or holding a bank transaction with a
  // stored link to the card statement(s) it settles (which also covers issuers with no business in
  // the admin context, and debits whose counterparty is not the issuer)
  if (
    (mainBusinessId && creditCardIds.includes(mainBusinessId)) ||
    (await injector
      .get(CreditCardStatementsProvider)
      .hasLinksByChargeIdLoader.load({ chargeId: charge.id, ownerId: charge.owner_id }))
  ) {
    return ChargeTypeEnum.CreditcardBankCharge;
  }

  return ChargeTypeEnum.Common;
}
