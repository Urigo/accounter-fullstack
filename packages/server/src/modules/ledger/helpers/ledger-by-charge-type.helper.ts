import type { GraphQLResolveInfo } from 'graphql';
import type { CommonError, Maybe, ResolverTypeWrapper } from '../../../__generated__/types.js';
import { ChargeTypeEnum } from '../../../shared/enums.js';
import { LedgerRecordsProto } from '../../../shared/types/index.js';
import { getChargeType } from '../../charges/helpers/charge-type.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { LedgerProvider } from '../providers/ledger.provider.js';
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
import type { IGetLedgerRecordsByChargesIdsResult, LedgerGenerator } from '../types.js';
import { getChargeLedgerContext } from './charge-business.helper.js';
import { isLedgerRecordFrozen, reconcileLedgerWithLock } from './ledger-lock-reconcile.helper.js';
import { isChargeLocked } from './ledger-lock.js';

/**
 * A fresh generation of the charge's ledger from its current data, with no regard to the ledger
 * lock: records may be dated in the locked period. Use `ledgerGenerationByCharge` unless the
 * caller reconciles the result with the lock itself (see `reconcileLedgerWithLock`).
 */
export async function generateChargeLedger(
  charge: IGetChargesByIdsResult,
  params: {
    insertLedgerRecordsIfNotExists: boolean;
  },
  context: GraphQLModules.ModuleContext,
  info: GraphQLResolveInfo,
): Promise<Maybe<ResolverTypeWrapper<CommonError | LedgerRecordsProto>>> {
  const { injector } = context;
  const chargeType = await getChargeType(charge, injector);
  const ledgerGenerationMap: Record<ChargeTypeEnum, LedgerGenerator> = {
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
 * The ledger the charge should have: a fresh generation, reconciled with the ledger lock.
 *
 * A charge the lock does not touch gets the generation as it is. For a charge with frozen records,
 * or with a date in the locked period, the answer is the frozen records, which never change, plus
 * what should stand beside them in the open period: reversals of the frozen records the generation
 * no longer produces, and the generated records no frozen record books, dated after the lock.
 * Compared with the stored records, it shows what a regeneration would add.
 *
 * Such a charge's ledger is never stored from here, whatever `insertLedgerRecordsIfNotExists`
 * says: posting into the open period on behalf of a closed one takes `regenerateLedgerRecords`.
 */
export async function ledgerGenerationByCharge(
  charge: IGetChargesByIdsResult,
  params: {
    insertLedgerRecordsIfNotExists: boolean;
  },
  context: GraphQLModules.ModuleContext,
  info: GraphQLResolveInfo,
): Promise<Maybe<ResolverTypeWrapper<CommonError | LedgerRecordsProto>>> {
  const { injector } = context;
  const { ledgerLock } = await getChargeLedgerContext(charge, injector);
  const loadStored = () =>
    injector.get(LedgerProvider).getLedgerRecordsByChargesIdLoader.load(charge.id);

  const touchesLock =
    !!ledgerLock &&
    ((await isChargeLocked(charge, injector, ledgerLock)) ||
      (await loadStored()).some(record => isLedgerRecordFrozen(record, ledgerLock)));
  if (!touchesLock) {
    return generateChargeLedger(charge, params, context, info);
  }

  const generated = await generateChargeLedger(
    charge,
    { insertLedgerRecordsIfNotExists: false },
    context,
    info,
  );
  if (!generated || 'message' in generated) {
    return generated;
  }
  const { frozenRecords, target } = reconcileLedgerWithLock(
    await loadStored(),
    generated.records as IGetLedgerRecordsByChargesIdsResult[],
    ledgerLock,
  );
  return { ...generated, records: [...frozenRecords, ...target] };
}
