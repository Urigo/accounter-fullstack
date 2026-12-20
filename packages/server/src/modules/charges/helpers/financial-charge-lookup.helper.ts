import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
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
 * it, in which case it has no such charge. Every kind has a category of its own: the bank deposits
 * revaluation books against the exchange revaluation category too, but it is created with the bank
 * deposit interest income category.
 */
function financialChargeTaxCategories(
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
 * The period a charge's description names, read as its ledger generation reads it: the first
 * yyyy-mm-dd date for an exchange revaluation, the first four-digit year for every other kind.
 * `null` when the description names none, as a charge whose ledger cannot be generated.
 */
export function financialChargePeriodOfDescription(
  kind: FinancialChargeKind,
  description: string | null | undefined,
): string | null {
  if (!description) {
    return null;
  }
  const match =
    kind === 'revaluation'
      ? description.match(/\b\d{4}-\d{2}-\d{2}\b/)
      : description.match(/\b\d{4}\b/);
  return match?.[0] ?? null;
}

/**
 * The period a kind of financial charge is generated once for, as a date: the revaluation date for
 * an exchange revaluation, and December 31 of the date's year for every other kind.
 */
export function financialChargePeriodDate(
  kind: FinancialChargeKind,
  date: TimelessDateString,
): TimelessDateString {
  return kind === 'revaluation' ? date : (`${yearOf(date)}-12-31` as TimelessDateString);
}

/** How a kind of financial charge is named in messages, with its period: "Depreciation charge for 2025" */
export function financialChargeName(kind: FinancialChargeKind, date: TimelessDateString): string {
  return `${FINANCIAL_CHARGE_LABELS[kind]} for ${kind === 'revaluation' ? date : yearOf(date)}`;
}

/** Every charge found for each kind, in a stable order. A kind with none is left out. */
export type FinancialChargeCandidates = Partial<
  Record<FinancialChargeKind, ExistingFinancialCharge[]>
>;

/**
 * Finds the year-end financial charges a business already has for a period, every one of them per
 * kind. A charge counts for a kind when it was generated for it and for that period:
 * - it is a FINANCIAL charge of the business created with the kind's tax category (the category
 *   stored on the charge, which every generate mutation sets), and
 * - the period its description names is the requested one: the revaluation date for an exchange
 *   revaluation, the year of `date` for every other kind. That is the period its ledger is
 *   generated for.
 *
 * Neither its ledger nor its dates count: a manual charge with lines on December 31 of the year is
 * not that year's charge, and a generated charge without a ledger (a loss-year tax charge, a ledger
 * that failed or is not generated yet) still is.
 *
 * A kind can have more than one charge (generated twice before duplicates were refused, or copied
 * by hand); the caller decides what to do with them. A charge counts for one kind only, as each
 * kind has a tax category of its own. Should two kinds share one, the description's label decides.
 *
 * `ownerId` is the business, resolved through the ScopeProvider, and `adminContext` its own admin
 * context. Shared by `annualFinancialCharges` and the generate mutations, so a charge the report
 * shows is one they refuse to create again.
 */
export async function findExistingFinancialCharges(
  injector: Injector,
  ownerId: string,
  adminContext: AdminContext,
  date: TimelessDateString,
  kinds: readonly FinancialChargeKind[] = FINANCIAL_CHARGE_KINDS,
): Promise<FinancialChargeCandidates> {
  const taxCategories = financialChargeTaxCategories(adminContext);
  const applicableKinds = kinds.filter(kind => taxCategories[kind]);
  const found: FinancialChargeCandidates = {};
  if (applicableKinds.length === 0) {
    return found;
  }

  const chargesProvider = injector.get(ChargesProvider);
  // every kind, not only the requested ones, so a charge is never counted for two kinds
  const allCategories = FINANCIAL_CHARGE_KINDS.map(kind => taxCategories[kind]).filter(
    (id): id is string => !!id,
  );
  const rows = await chargesProvider.getFinancialChargesByTaxCategories({
    ownerId,
    taxCategoryIds: [...new Set(allCategories)],
  });

  const matchedIds = new Map<FinancialChargeKind, string[]>();
  for (const row of rows) {
    let matchingKinds = FINANCIAL_CHARGE_KINDS.filter(
      kind =>
        taxCategories[kind] === row.tax_category_id &&
        financialChargePeriodOfDescription(kind, row.user_description) ===
          (kind === 'revaluation' ? date : yearOf(date)),
    );
    if (matchingKinds.length > 1) {
      const description = row.user_description?.trim().toLowerCase() ?? '';
      const labelled = matchingKinds.filter(kind =>
        description.startsWith(FINANCIAL_CHARGE_LABELS[kind].toLowerCase()),
      );
      // one kind only: by its label when it names one, else the first of them
      matchingKinds = labelled.length > 0 ? labelled.slice(0, 1) : matchingKinds.slice(0, 1);
    }
    const [kind] = matchingKinds;
    if (kind && applicableKinds.includes(kind)) {
      matchedIds.set(kind, [...(matchedIds.get(kind) ?? []), row.id]);
    }
  }
  if (matchedIds.size === 0) {
    return found;
  }

  const charges = await chargesProvider.getChargesByFilters({
    IDs: [...matchedIds.values()].flat(),
    ownerIds: [ownerId],
  });
  for (const [kind, ids] of matchedIds) {
    const kindCharges = charges
      .filter(charge => ids.includes(charge.id))
      .sort((a, b) => a.id.localeCompare(b.id));
    if (kindCharges.length > 0) {
      found[kind] = kindCharges;
    }
  }

  return found;
}

/**
 * The charge of each kind when there is exactly one, and the kinds with more than one: a slot is
 * filled only by a charge it can be sure of.
 */
export function splitFinancialChargeCandidates(candidates: FinancialChargeCandidates): {
  single: Partial<Record<FinancialChargeKind, ExistingFinancialCharge>>;
  ambiguous: { kind: FinancialChargeKind; charges: ExistingFinancialCharge[] }[];
} {
  const single: Partial<Record<FinancialChargeKind, ExistingFinancialCharge>> = {};
  const ambiguous: { kind: FinancialChargeKind; charges: ExistingFinancialCharge[] }[] = [];
  for (const kind of FINANCIAL_CHARGE_KINDS) {
    const charges = candidates[kind];
    if (!charges?.length) {
      continue;
    }
    if (charges.length === 1) {
      single[kind] = charges[0];
    } else {
      ambiguous.push({ kind, charges });
    }
  }
  return { single, ambiguous };
}

/** The error for generating a financial charge that the business already has for the period */
export function financialChargeAlreadyExistsError(
  kind: FinancialChargeKind,
  date: TimelessDateString,
  existingChargeId: string,
): GraphQLError {
  return new GraphQLError(
    `${financialChargeName(kind, date)} already exists (charge ID="${existingChargeId}")`,
    {
      extensions: {
        code: FINANCIAL_CHARGE_ALREADY_EXISTS_CODE,
        kind,
        chargeId: existingChargeId,
      },
    },
  );
}
