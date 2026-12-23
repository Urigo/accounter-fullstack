import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { YearEndFinancialChargeKind } from '../../../__generated__/types.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { AdminContext } from '../../admin-context/types.js';
import { ChargesProvider } from '../providers/charges.provider.js';
import type { IGetChargesByFiltersResult } from '../types.js';

/**
 * The year-end financial charges a business generates once per period: once a year, apart from the
 * exchange revaluation, which is generated once per revaluation date.
 */
export const FINANCIAL_CHARGE_KINDS = [
  'revaluation',
  'bankDepositsRevaluation',
  'taxExpenses',
  'depreciation',
  'recoveryReserve',
  'vacationReserve',
  'securitiesFairValue',
] as const;

export type FinancialChargeKind = (typeof FINANCIAL_CHARGE_KINDS)[number];

export type ExistingFinancialCharge = IGetChargesByFiltersResult;

/** The `extensions.code` of the error for a financial charge that already exists for its period */
export const FINANCIAL_CHARGE_ALREADY_EXISTS_CODE = 'FINANCIAL_CHARGE_ALREADY_EXISTS';

/**
 * Each kind as `year_end_financial_charges.kind` and the GraphQL enum `YearEndFinancialChargeKind`
 * name it
 */
export const FINANCIAL_CHARGE_KIND_VALUES: Record<FinancialChargeKind, YearEndFinancialChargeKind> =
  {
    revaluation: 'REVALUATION',
    bankDepositsRevaluation: 'BANK_DEPOSITS_REVALUATION',
    taxExpenses: 'TAX_EXPENSES',
    depreciation: 'DEPRECIATION',
    recoveryReserve: 'RECOVERY_RESERVE',
    vacationReserve: 'VACATION_RESERVE',
    securitiesFairValue: 'SECURITIES_FAIR_VALUE',
  };

/** The kind a `year_end_financial_charges.kind` or `YearEndFinancialChargeKind` value names */
export function financialChargeKindOfValue(value: string): FinancialChargeKind | undefined {
  return FINANCIAL_CHARGE_KINDS.find(kind => FINANCIAL_CHARGE_KIND_VALUES[kind] === value);
}

/** How each kind is named in messages, as in "Recovery reserve charge for 2025" */
const FINANCIAL_CHARGE_LABELS: Record<FinancialChargeKind, string> = {
  revaluation: 'Revaluation charge',
  bankDepositsRevaluation: 'Bank deposits revaluation charge',
  taxExpenses: 'Tax expenses charge',
  depreciation: 'Depreciation charge',
  recoveryReserve: 'Recovery reserve charge',
  vacationReserve: 'Vacation reserves charge',
  securitiesFairValue: 'Securities fair value charge',
};

/**
 * The tax category each kind of charge is generated with, or `null` when the business has not set
 * it, in which case it has no such charge. The ledger generation picks a financial charge's kind by
 * this category. Every kind has a category of its own: the bank deposits revaluation books against
 * the exchange revaluation category too, but it is created with the bank deposit interest income
 * category.
 */
export function financialChargeTaxCategories(
  adminContext: AdminContext,
): Record<FinancialChargeKind, string | null> {
  return {
    revaluation: adminContext.general.taxCategories.exchangeRevaluationTaxCategoryId ?? null,
    bankDepositsRevaluation:
      adminContext.bankDeposits.bankDepositInterestIncomeTaxCategoryId ?? null,
    taxExpenses: adminContext.authorities.taxExpensesTaxCategoryId ?? null,
    depreciation: adminContext.depreciation.accumulatedDepreciationTaxCategoryId ?? null,
    recoveryReserve: adminContext.salaries.recoveryReserveTaxCategoryId ?? null,
    vacationReserve: adminContext.salaries.vacationReserveTaxCategoryId ?? null,
    securitiesFairValue:
      adminContext.foreignSecurities.taxCategories.FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT ?? null,
  };
}

function yearOf(date: TimelessDateString): string {
  return date.substring(0, 4);
}

/**
 * The period a kind of financial charge is generated once for, as a date: the revaluation date for
 * an exchange revaluation, and December 31 of the date's year for every other kind. It is the
 * `period` of the charge's `year_end_financial_charges` row.
 */
export function financialChargePeriodDate(
  kind: FinancialChargeKind,
  date: TimelessDateString,
): TimelessDateString {
  return kind === 'revaluation' ? date : (`${yearOf(date)}-12-31` as TimelessDateString);
}

/**
 * The period a charge's description names, as its ledger generation reads it: the first
 * yyyy-mm-dd date for an exchange revaluation, December 31 of the first four-digit year from 2000
 * for every other kind. `null` when it names none.
 */
export function financialChargePeriodOfDescription(
  kind: FinancialChargeKind,
  description: string | null | undefined,
): TimelessDateString | null {
  if (!description) {
    return null;
  }
  if (kind === 'revaluation') {
    return (description.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] as TimelessDateString) ?? null;
  }
  const year = description.match(/\b\d{4}\b/)?.[0];
  return year && Number(year) >= 2000 ? (`${year}-12-31` as TimelessDateString) : null;
}

/** How a kind of financial charge is named in messages, with its period: "Depreciation charge for 2025" */
export function financialChargeName(kind: FinancialChargeKind, date: TimelessDateString): string {
  return `${FINANCIAL_CHARGE_LABELS[kind]} for ${kind === 'revaluation' ? date : yearOf(date)}`;
}

export type YearEndFinancialCharges = {
  /** The charge registered for each kind's slot (`year_end_financial_charges`) */
  registered: Partial<Record<FinancialChargeKind, ExistingFinancialCharge>>;
  /**
   * For every slot, registered or not, the charges that look like its charge but are not
   * registered: created with its tax category, their description naming its period, and filling
   * no slot. Charges from before the table, or made by hand. For an empty slot they are the
   * candidates `assignYearEndFinancialCharge` registers one of; for a registered slot they are
   * duplicates whose ledgers book the same period again, to be deleted. A kind with none is left
   * out.
   */
  unassigned: Partial<Record<FinancialChargeKind, ExistingFinancialCharge[]>>;
};

/**
 * The year-end financial charges of a business for a period (`date`: the revaluation date for an
 * exchange revaluation, any date of the year for every other kind).
 *
 * A slot's charge is the one registered for it in `year_end_financial_charges`, written when the
 * charge is generated or assigned; neither its ledger nor its dates count. The table allows one
 * charge per slot. The charges that look like a slot's charge but fill none are returned apart, for
 * every slot: the annual audit lists them (candidates of an empty slot, duplicates of a registered
 * one), and the generate mutations refuse to add another.
 *
 * `ownerId` is the business, resolved through the ScopeProvider, and `adminContext` its own admin
 * context. Shared by `annualFinancialCharges` and the generate mutations, so a charge the report
 * shows is one they refuse to create again.
 */
export async function findYearEndFinancialCharges(
  injector: Injector,
  ownerId: string,
  adminContext: AdminContext,
  date: TimelessDateString,
  kinds: readonly FinancialChargeKind[] = FINANCIAL_CHARGE_KINDS,
): Promise<YearEndFinancialCharges> {
  const result: YearEndFinancialCharges = { registered: {}, unassigned: {} };
  const taxCategories = financialChargeTaxCategories(adminContext);
  const applicableKinds = kinds.filter(kind => taxCategories[kind]);
  if (applicableKinds.length === 0) {
    return result;
  }
  const chargesProvider = injector.get(ChargesProvider);

  const periods = [...new Set(applicableKinds.map(kind => financialChargePeriodDate(kind, date)))];
  const registeredRows = await chargesProvider.getYearEndFinancialCharges({ ownerId, periods });
  const registeredIds = new Map<FinancialChargeKind, string>();
  for (const row of registeredRows) {
    const kind = financialChargeKindOfValue(row.kind);
    if (
      kind &&
      applicableKinds.includes(kind) &&
      row.period === financialChargePeriodDate(kind, date)
    ) {
      registeredIds.set(kind, row.charge_id);
    }
  }

  // for every slot, the charges that look like its charge but fill no slot: candidates of an empty
  // slot, duplicates of a registered one
  const rows = await chargesProvider.getFinancialChargesByTaxCategories({
    ownerId,
    taxCategoryIds: [...new Set(applicableKinds.map(kind => taxCategories[kind]!))],
  });
  const matching = rows.flatMap(row =>
    applicableKinds
      .filter(
        kind =>
          taxCategories[kind] === row.tax_category_id &&
          financialChargePeriodOfDescription(kind, row.user_description) ===
            financialChargePeriodDate(kind, date),
      )
      .map(kind => ({ kind, id: row.id })),
  );
  // a charge that fills a slot (this one, or another kind or period) is not a look-alike
  const taken = new Set(
    (
      await chargesProvider.getYearEndFinancialChargesByChargeIds([
        ...new Set(matching.map(({ id }) => id)),
      ])
    ).map(row => row.charge_id),
  );
  const unassignedIds = new Map<FinancialChargeKind, string[]>();
  for (const { kind, id } of matching) {
    if (!taken.has(id)) {
      unassignedIds.set(kind, [...(unassignedIds.get(kind) ?? []), id]);
    }
  }

  const allIds = [...registeredIds.values(), ...[...unassignedIds.values()].flat()];
  if (allIds.length === 0) {
    return result;
  }
  const charges = await chargesProvider.getChargesByFilters({
    IDs: [...new Set(allIds)],
    ownerIds: [ownerId],
  });
  const byId = new Map(charges.map(charge => [charge.id, charge]));
  for (const [kind, id] of registeredIds) {
    const charge = byId.get(id);
    if (charge) {
      result.registered[kind] = charge;
    }
  }
  for (const [kind, ids] of unassignedIds) {
    const kindCharges = ids
      .map(id => byId.get(id))
      .filter((charge): charge is ExistingFinancialCharge => !!charge)
      .sort((a, b) => a.id.localeCompare(b.id));
    if (kindCharges.length > 0) {
      result.unassigned[kind] = kindCharges;
    }
  }
  return result;
}

/**
 * The error for generating a financial charge that the business already has for the period: one
 * registered for the slot, or, when `unassigned`, ones that are not registered yet and should be
 * assigned to it rather than generated again.
 */
export function financialChargeAlreadyExistsError(
  kind: FinancialChargeKind,
  date: TimelessDateString,
  existingChargeIds: readonly string[],
  unassigned = false,
): GraphQLError {
  const ids = existingChargeIds.map(id => `"${id}"`).join(', ');
  const message = unassigned
    ? `${financialChargeName(kind, date)} already exists but is not assigned to its slot (charge ID ${ids}). Assign it with assignYearEndFinancialCharge`
    : `${financialChargeName(kind, date)} already exists (charge ID=${ids})`;
  return new GraphQLError(message, {
    extensions: {
      code: FINANCIAL_CHARGE_ALREADY_EXISTS_CODE,
      kind,
      chargeId: existingChargeIds[0],
      ...(unassigned ? { unassigned: true, chargeIds: [...existingChargeIds] } : {}),
    },
  });
}
