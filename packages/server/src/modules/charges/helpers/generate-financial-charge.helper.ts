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
import {
  missingRequiredInputs,
  yearEndInputs,
  yearEndInputsMissingError,
  type YearEndInputsSlot,
} from '../../ledger/helpers/year-end-inputs.helper.js';
import { generateLedgerRecordsForFinancialCharge } from '../../ledger/resolvers/ledger-generation/financial-ledger-generation.resolver.js';
import { ChargesProvider } from '../providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../types.js';
import {
  FINANCIAL_CHARGE_ALREADY_EXISTS_CODE,
  FINANCIAL_CHARGE_KIND_VALUES,
  financialChargeAlreadyExistsError,
  financialChargeName,
  financialChargePeriodDate,
  financialChargePeriodOfDescription,
  financialChargeTaxCategories,
  findYearEndFinancialCharges,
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
 * Refuses to create the charge of a slot whose entry lacks a required input. A slot that is taken
 * is left to the duplicate check: that the charge exists is what the user needs to hear.
 */
async function assertInputsForNewCharge(
  slot: YearEndInputsSlot,
  adminContext: AdminContext,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
): Promise<void> {
  const missing = missingRequiredInputs(await yearEndInputs(slot, adminContext, context, info));
  if (missing.length === 0) {
    return;
  }
  const { registered, unassigned } = await findYearEndFinancialCharges(
    context.injector,
    slot.ownerId,
    adminContext,
    slot.period,
    [slot.kind],
  );
  if (!registered[slot.kind] && !unassigned[slot.kind]?.length) {
    throw yearEndInputsMissingError(slot, missing);
  }
}

/**
 * Creates one year-end financial charge of a business, registers it for its slot in
 * `year_end_financial_charges`, and generates its ledger.
 *
 * The period is the revaluation date for an exchange revaluation and the year of `date` for every
 * other kind. A slot that already has a charge is refused with
 * {@link financialChargeAlreadyExistsError}, and so is one with charges waiting to be assigned to
 * it; nothing is created then. The lookup, the insert and the registration run in one transaction
 * under an advisory lock on (owner, kind, period), and the table's unique slot constraint backs
 * it: two concurrent requests cannot both create the charge.
 *
 * An entry whose required inputs are missing (see `yearEndInputs`) is refused before anything is
 * created, with `yearEndInputsMissingError`. Only the creation is: an entry that exists is regenerated
 * from what there is, and stays incomplete on the annual audit's step 4 and in the lock check.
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
    await assertInputsForNewCharge(
      { ownerId: targetId, kind, period: periodDate },
      adminContext,
      context,
      info,
    );
    const tagId = await getFinancialTagId(injector);

    const chargeId = await injector.get(TenantAwareDBClient).transaction(async client => {
      await injector
        .get(ChargesProvider)
        .lockFinancialChargeGeneration({ ownerId: targetId, kind, period: periodDate }, client);
      const existing = await findYearEndFinancialCharges(
        injector,
        targetId,
        adminContext,
        periodDate,
        [kind],
      );
      const registered = existing.registered[kind];
      if (registered) {
        throw financialChargeAlreadyExistsError(kind, date, [registered.id]);
      }
      // a charge that looks like this one but is not registered: assign it, do not add another
      const unassigned = existing.unassigned[kind];
      if (unassigned?.length) {
        throw financialChargeAlreadyExistsError(
          kind,
          date,
          unassigned.map(charge => charge.id),
          true,
        );
      }
      const newChargeId = await insertTaggedFinancialCharge(
        injector,
        { ownerId: targetId, taxCategoryId, description, tagId },
        client,
      );
      const slotTaken = !(await injector.get(ChargesProvider).insertYearEndFinancialCharge(
        {
          chargeId: newChargeId,
          ownerId: targetId,
          kind: FINANCIAL_CHARGE_KIND_VALUES[kind],
          period: periodDate,
        },
        client,
      ));
      if (slotTaken) {
        // registered meanwhile without the lock (it cannot be through this function): roll back
        throw new GraphQLError(`${financialChargeName(kind, date)} already exists`, {
          extensions: { code: FINANCIAL_CHARGE_ALREADY_EXISTS_CODE, kind },
        });
      }
      return newChargeId;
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

/**
 * Registers an existing charge as a business's year-end financial charge of a kind and period, for
 * a slot that has none: a charge from before slots were registered, or one of several candidates.
 *
 * The charge must be a FINANCIAL charge created with the kind's tax category, and its description
 * must name the period, since its ledger is generated from both. Refused when the slot already has
 * a charge, or the charge fills another slot. The caller must be allowed to write to the charge's
 * business.
 */
export async function assignYearEndFinancialCharge(
  injector: Injector,
  {
    chargeId,
    kind,
    date,
  }: { chargeId: string; kind: FinancialChargeKind; date: TimelessDateString },
): Promise<IGetChargesByIdsResult> {
  const chargesProvider = injector.get(ChargesProvider);
  const charge = await chargesProvider.getChargeByIdLoader.load(chargeId);
  if (!charge) {
    throw new GraphQLError(`Charge ID="${chargeId}" not found`, {
      extensions: { code: 'NOT_FOUND' },
    });
  }
  const { ownerId, adminContext } = await getWriteTargetAdminContext(injector, charge.owner_id);
  const periodDate = financialChargePeriodDate(kind, date);
  const name = financialChargeName(kind, date);

  const taxCategoryId = financialChargeTaxCategories(adminContext)[kind];
  if (!taxCategoryId) {
    throw new GraphQLError(`The business has no tax category set for the ${ERROR_NAMES[kind]}`);
  }
  // the charge's own stored category and description, not a counterparty's default category
  const stored = (
    await chargesProvider.getFinancialChargesByTaxCategories({
      ownerId,
      taxCategoryIds: [taxCategoryId],
    })
  ).find(row => row.id === chargeId);
  if (!stored) {
    throw new GraphQLError(
      `Charge ID="${chargeId}" cannot be the ${name}: it must be a FINANCIAL charge created with the ${ERROR_NAMES[kind]} tax category`,
    );
  }
  if (financialChargePeriodOfDescription(kind, stored.user_description) !== periodDate) {
    throw new GraphQLError(
      `Charge ID="${chargeId}" cannot be the ${name}: its description must name ${kind === 'revaluation' ? periodDate : periodDate.substring(0, 4)}, which its ledger is generated for`,
    );
  }

  await injector.get(TenantAwareDBClient).transaction(async client => {
    await chargesProvider.lockFinancialChargeGeneration(
      { ownerId, kind, period: periodDate },
      client,
    );
    const [registered] = await chargesProvider.getYearEndFinancialChargesByChargeIds([chargeId]);
    if (registered) {
      throw new GraphQLError(
        `Charge ID="${chargeId}" already fills the ${registered.kind} slot of ${registered.period}`,
      );
    }
    const inserted = await chargesProvider.insertYearEndFinancialCharge(
      { chargeId, ownerId, kind: FINANCIAL_CHARGE_KIND_VALUES[kind], period: periodDate },
      client,
    );
    if (!inserted) {
      throw new GraphQLError(`${name} is already assigned to another charge`, {
        extensions: { code: FINANCIAL_CHARGE_ALREADY_EXISTS_CODE, kind },
      });
    }
  });

  return charge;
}
