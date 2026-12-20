import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { AdminContext } from '../../admin-context/types.js';
import { fairValueChargeDescription } from '../../ledger/helpers/securities-fair-value-ledger.helper.js';
import { ChargesProvider } from '../providers/charges.provider.js';
import type { IGetChargesByFiltersResult } from '../types.js';
import { findAnnualFinancialCharge } from './annual-financial-charges.helper.js';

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

type FinancialChargeSpec = {
  /**
   * The tax category the charge is generated with, or `null` when the business has not set it, in
   * which case it has no such charge
   */
  taxCategoryId: string | null;
  /**
   * Whether a FINANCIAL charge dated in the period is this kind. Matched by the ledger
   * counterparties, which is how the year-end charges have always been found.
   */
  matchesDated: (charge: ExistingFinancialCharge) => boolean;
  /**
   * The start of the description the charge is generated with for the period. It carries the
   * period, and is read back when its ledger is generated.
   */
  descriptionPrefix: (date: TimelessDateString) => string;
};

function yearOf(date: TimelessDateString): string {
  return date.substring(0, 4);
}

function includesCounterparty(charge: ExistingFinancialCharge, id: string | null | undefined) {
  return !!id && !!charge.business_array?.includes(id);
}

function financialChargeSpecs(
  adminContext: AdminContext,
): Record<FinancialChargeKind, FinancialChargeSpec> {
  const { exchangeRevaluationTaxCategoryId } = adminContext.general.taxCategories;
  const { taxExpensesTaxCategoryId } = adminContext.authorities;
  const { bankDepositBusinessId, bankDepositInterestIncomeTaxCategoryId } =
    adminContext.bankDeposits;
  const { accumulatedDepreciationTaxCategoryId } = adminContext.depreciation;
  const { recoveryReserveTaxCategoryId, vacationReserveTaxCategoryId } = adminContext.salaries;
  const fairValueAdjustmentId =
    adminContext.foreignSecurities.taxCategories.FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT ?? null;

  return {
    revaluation: {
      taxCategoryId: exchangeRevaluationTaxCategoryId,
      // The bank deposits revaluation books against the exchange revaluation tax category too, so
      // that counterparty alone does not tell the two apart: the tax category the charge was
      // created with does
      matchesDated: charge =>
        includesCounterparty(charge, exchangeRevaluationTaxCategoryId) &&
        (!bankDepositInterestIncomeTaxCategoryId ||
          charge.tax_category_id !== bankDepositInterestIncomeTaxCategoryId),
      descriptionPrefix: date => `Revaluation charge for ${date}`,
    },
    bankDepositsRevaluation: {
      taxCategoryId: bankDepositInterestIncomeTaxCategoryId,
      matchesDated: charge =>
        !!bankDepositInterestIncomeTaxCategoryId &&
        includesCounterparty(charge, bankDepositBusinessId),
      descriptionPrefix: date => `Bank deposits revaluation charge for ${yearOf(date)}`,
    },
    taxExpenses: {
      taxCategoryId: taxExpensesTaxCategoryId,
      matchesDated: charge => includesCounterparty(charge, taxExpensesTaxCategoryId),
      descriptionPrefix: date => `Tax expenses charge for ${yearOf(date)}`,
    },
    depreciation: {
      taxCategoryId: accumulatedDepreciationTaxCategoryId ?? null,
      matchesDated: charge => includesCounterparty(charge, accumulatedDepreciationTaxCategoryId),
      descriptionPrefix: date => `Depreciation charge for ${yearOf(date)}`,
    },
    recoveryReserve: {
      taxCategoryId: recoveryReserveTaxCategoryId ?? null,
      matchesDated: charge => includesCounterparty(charge, recoveryReserveTaxCategoryId),
      descriptionPrefix: date => `Recovery reserve charge for ${yearOf(date)}`,
    },
    vacationReserve: {
      taxCategoryId: vacationReserveTaxCategoryId ?? null,
      matchesDated: charge => includesCounterparty(charge, vacationReserveTaxCategoryId),
      descriptionPrefix: date => `Vacation reserves charge for ${yearOf(date)}`,
    },
    securitiesFairValue: {
      taxCategoryId: fairValueAdjustmentId,
      matchesDated: charge =>
        !!fairValueAdjustmentId && charge.tax_category_id === fairValueAdjustmentId,
      descriptionPrefix: date => fairValueChargeDescription(Number(yearOf(date))),
    },
  };
}

/**
 * The period a kind of financial charge is generated once for, as a date: the revaluation date for
 * an exchange revaluation, and December 31 of the date's year for every other kind. It is the date
 * the charge's ledger is booked on, so the charge is found by it.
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

/**
 * Finds the year-end financial charges a business already has for a period, one per kind: the ones
 * dated on the period's date (`date`), found by their ledger, and the ones without a ledger (a
 * loss-year tax charge, a fair value charge that booked nothing, a charge whose ledger failed or is
 * not generated yet), found by the tax category and the description they were generated with.
 *
 * `ownerId` is the business, resolved through the ScopeProvider, and `adminContext` its own admin
 * context, whose tax categories the charges are recognized by.
 *
 * Every kind but the exchange revaluation is found by the year of `date`, so pass December 31 of
 * the year for them (see {@link financialChargePeriodDate}). Shared by `annualFinancialCharges`
 * and the generate mutations, so a charge the report shows is one they refuse to create again.
 */
export async function findExistingFinancialCharges(
  injector: Injector,
  ownerId: string,
  adminContext: AdminContext,
  date: TimelessDateString,
  kinds: readonly FinancialChargeKind[] = FINANCIAL_CHARGE_KINDS,
): Promise<Partial<Record<FinancialChargeKind, ExistingFinancialCharge>>> {
  const specs = financialChargeSpecs(adminContext);
  const applicableKinds = kinds.filter(kind => specs[kind].taxCategoryId);
  const found: Partial<Record<FinancialChargeKind, ExistingFinancialCharge>> = {};
  if (applicableKinds.length === 0) {
    return found;
  }

  const chargesProvider = injector.get(ChargesProvider);
  const datedCharges = await chargesProvider.getChargesByFilters({
    ownerIds: [ownerId],
    type: 'FINANCIAL',
    fromAnyDate: date,
    toAnyDate: date,
  });
  for (const kind of applicableKinds) {
    const charge = datedCharges.find(specs[kind].matchesDated);
    if (charge) {
      found[kind] = charge;
    }
  }

  const missingKinds = applicableKinds.filter(kind => !found[kind]);
  if (missingKinds.length === 0) {
    return found;
  }

  // Ledger-less charges (a loss-year tax charge, a fair-value charge that booked nothing, a
  // charge whose ledger failed or is not generated yet) have no dates. Find them in the owner's
  // full FINANCIAL list by the tax category the generator tags them with and the year in the
  // description (a single yearless charge of that category is also accepted), so editing the
  // description does not hide the charge; fall back to the generated-description prefix.
  const allFinancialCharges = await chargesProvider.getChargesByFilters({
    ownerIds: [ownerId],
    type: 'FINANCIAL',
  });
  for (const kind of missingKinds) {
    const { taxCategoryId, descriptionPrefix } = specs[kind];
    const prefix = descriptionPrefix(date).toLowerCase();
    const charge =
      findAnnualFinancialCharge({
        datedCharges: [],
        allFinancialCharges,
        taxCategoryId,
        year: Number(yearOf(date)),
      }) ??
      allFinancialCharges.find(
        c =>
          c.tax_category_id === taxCategoryId &&
          !!c.user_description?.trim().toLowerCase().startsWith(prefix),
      );
    if (charge) {
      found[kind] = charge;
    }
  }

  return found;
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
