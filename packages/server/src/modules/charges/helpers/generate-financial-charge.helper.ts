import { GraphQLError, type GraphQLResolveInfo } from 'graphql';
import type { Injector } from 'graphql-modules';
import { errorSimplifier } from '../../../shared/errors.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../admin-context/types.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { isYearLocked } from '../../ledger/helpers/ledger-lock-date.helper.js';
import {
  fairValueChargeDescription,
  missingFairValueTaxCategories,
  securitiesSettingsMissingError,
} from '../../ledger/helpers/securities-fair-value-ledger.helper.js';
import { generateLedgerRecordsForFinancialCharge } from '../../ledger/resolvers/ledger-generation/financial-ledger-generation.resolver.js';
import { ChargesProvider } from '../providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../types.js';
import {
  financialChargeAlreadyExistsError,
  financialChargePeriodDate,
  findExistingFinancialCharges,
  type FinancialChargeKind,
} from './financial-charge-lookup.helper.js';
import {
  getFinancialTagId,
  insertTaggedFinancialCharge,
  loadGeneratedCharge,
} from './financial-charge.helper.js';

/**
 * Validates an explicit write-target business against the caller's memberships, then loads that
 * business's admin context (not the request's primary), so charge generation uses the correct
 * per-business tax configuration.
 */
export async function getWriteTargetAdminContext(
  injector: Injector,
  ownerId: string,
): Promise<{ ownerId: string; adminContext: AdminContext }> {
  const target = await injector.get(ScopeProvider).resolveWriteTarget(ownerId);
  const targetAdminContext = await injector
    .get(AdminContextProvider)
    .adminContextByOwnerIdLoader.load(target);
  if (!targetAdminContext) {
    throw new GraphQLError('Admin context not found for the target business', {
      extensions: { code: 'NOT_FOUND' },
    });
  }
  return { ownerId: target, adminContext: targetAdminContext };
}

/** Lower-case name of a kind for error messages, as they read before the kinds were shared */
const ERROR_NAMES: Record<FinancialChargeKind, string> = {
  revaluation: 'revaluation charge',
  bankDepositsRevaluation: 'bank deposits revaluation charge',
  taxExpenses: 'tax expenses charge',
  depreciation: 'depreciation charge',
  recoveryReserve: 'recovery reserve charge',
  vacationReserve: 'vacation reserves charge',
  securitiesFairValue: 'securities fair value charge',
};

/**
 * The tax category a kind of charge is created with and the description it is generated with, or a
 * thrown error when the business has not set what the charge needs.
 */
function chargeSettings(
  kind: FinancialChargeKind,
  date: TimelessDateString,
  ownerId: string,
  adminContext: AdminContext,
): { taxCategoryId: string; description: string } {
  const year = date.substring(0, 4);
  switch (kind) {
    case 'revaluation':
      return {
        taxCategoryId: adminContext.general.taxCategories.exchangeRevaluationTaxCategoryId,
        description: `Revaluation charge for ${date}`,
      };
    case 'bankDepositsRevaluation': {
      const taxCategoryId = adminContext.bankDeposits.bankDepositInterestIncomeTaxCategoryId;
      if (!taxCategoryId) {
        throw new GraphQLError('Bank deposit interest income tax category missing');
      }
      return { taxCategoryId, description: `Bank deposits revaluation charge for ${date}` };
    }
    case 'taxExpenses':
      return {
        taxCategoryId: adminContext.authorities.taxExpensesTaxCategoryId,
        description: `Tax expenses charge for ${year}`,
      };
    case 'depreciation': {
      const taxCategoryId = adminContext.depreciation.accumulatedDepreciationTaxCategoryId;
      if (!taxCategoryId) {
        throw new GraphQLError('Accumulated depreciation tax category missing');
      }
      return { taxCategoryId, description: `Depreciation charge for ${year}` };
    }
    case 'recoveryReserve': {
      const taxCategoryId = adminContext.salaries.recoveryReserveTaxCategoryId;
      if (!taxCategoryId) {
        throw new GraphQLError('Recovery reserve tax category missing');
      }
      return { taxCategoryId, description: `Recovery reserve charge for ${year}` };
    }
    case 'vacationReserve': {
      const taxCategoryId = adminContext.salaries.vacationReserveTaxCategoryId;
      if (!taxCategoryId) {
        throw new GraphQLError('Vacation reserve tax category missing');
      }
      return { taxCategoryId, description: `Vacation reserves charge for ${year}` };
    }
    case 'securitiesFairValue': {
      // all three, not only the one the charge is tagged with: without the gain and loss
      // categories the charge would be created with a ledger that cannot be booked
      const { taxCategories } = adminContext.foreignSecurities;
      const missingKeys = missingFairValueTaxCategories(taxCategories);
      const taxCategoryId = taxCategories.FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT;
      if (missingKeys.length > 0 || !taxCategoryId) {
        throw securitiesSettingsMissingError(ownerId, missingKeys);
      }
      return { taxCategoryId, description: fairValueChargeDescription(Number(year)) };
    }
  }
}

/** Refuses a period on or before the ledger lock, with the message each mutation always gave */
function assertNotLocked(
  kind: FinancialChargeKind,
  date: TimelessDateString,
  ledgerLock: TimelessDateString | undefined,
) {
  // the revaluations are refused by their own date, the yearly charges by their year
  const byDate = kind === 'revaluation' || kind === 'bankDepositsRevaluation';
  const locked = byDate ? !!ledgerLock && date <= ledgerLock : isYearLocked(date, ledgerLock);
  if (locked) {
    throw new GraphQLError(
      `Cannot generate ${ERROR_NAMES[kind]} for ${byDate ? date : date.substring(0, 4)}: ledger is locked until ${ledgerLock}`,
    );
  }
}

/**
 * Creates one year-end financial charge of a business, unless the business already has that kind
 * of charge for the period, and generates its ledger.
 *
 * The period is the revaluation date for an exchange revaluation and the year of `date` for every
 * other kind. An existing charge is refused with {@link financialChargeAlreadyExistsError} and
 * nothing is created. The lookup and the insert run in one transaction under an advisory lock on
 * (owner, kind, period), so two concurrent requests cannot both create the charge: the second one
 * waits for the first to commit, then finds its charge.
 *
 * The ledger is generated after the charge is committed, as before: a ledger generation failure
 * is not reported, and the charge is still returned.
 */
export async function generateFinancialChargeOfKind(
  kind: FinancialChargeKind,
  { ownerId, date }: { ownerId: string; date: TimelessDateString },
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
): Promise<IGetChargesByIdsResult> {
  const { injector } = context;
  const { ownerId: targetId, adminContext } = await getWriteTargetAdminContext(injector, ownerId);
  assertNotLocked(kind, date, adminContext.ledgerLock);
  const { taxCategoryId, description } = chargeSettings(kind, date, targetId, adminContext);
  const periodDate = financialChargePeriodDate(kind, date);

  try {
    const tagId = await getFinancialTagId(injector);

    const chargeId = await injector.get(TenantAwareDBClient).transaction(async client => {
      await injector
        .get(ChargesProvider)
        .lockFinancialChargeGeneration({ ownerId: targetId, kind, period: periodDate }, client);
      const existing = await findExistingFinancialCharges(
        injector,
        targetId,
        adminContext,
        periodDate,
        [kind],
      );
      // a period with several charges of the kind (from before duplicates were refused) is refused too
      const existingCharge = existing[kind]?.[0];
      if (existingCharge) {
        throw financialChargeAlreadyExistsError(kind, date, existingCharge.id);
      }
      return insertTaggedFinancialCharge(
        injector,
        { ownerId: targetId, taxCategoryId, description, tagId },
        client,
      );
    });

    const charge = await loadGeneratedCharge(injector, chargeId);

    await generateLedgerRecordsForFinancialCharge(
      charge,
      { insertLedgerRecordsIfNotExists: true },
      context,
      info,
    );

    return charge;
  } catch (e) {
    throw errorSimplifier(`Error generating ${ERROR_NAMES[kind]}`, e);
  }
}

/**
 * The kinds `generateFinancialCharges` creates, in order. The tax expenses come last: they are
 * computed from the year's profit, which the other charges change.
 */
export const BULK_FINANCIAL_CHARGE_KINDS: readonly FinancialChargeKind[] = [
  'revaluation',
  'bankDepositsRevaluation',
  'depreciation',
  'recoveryReserve',
  'vacationReserve',
  'securitiesFairValue',
  'taxExpenses',
];

/**
 * Whether a business has set what a kind of charge needs. A kind it has not set up is skipped by
 * the bulk generation, as the annual report shows no slot for it.
 */
export function isFinancialChargeKindConfigured(
  kind: FinancialChargeKind,
  ownerId: string,
  adminContext: AdminContext,
): boolean {
  try {
    chargeSettings(kind, `2000-12-31` as TimelessDateString, ownerId, adminContext);
    return true;
  } catch {
    return false;
  }
}
