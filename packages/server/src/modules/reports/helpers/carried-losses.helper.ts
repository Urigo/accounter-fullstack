import type { Injector } from 'graphql-modules';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { AdminContext } from '../../admin-context/types.js';
import { computeDonationsTaxCredit } from '../../corporate-taxes/helpers/donations-tax-credit.helper.js';
import { CorporateTaxesProvider } from '../../corporate-taxes/providers/corporate-taxes.provider.js';
import {
  deferredTaxBasketOf,
  sumEntityDebitBalance,
} from '../../ledger/resolvers/ledger-generation/financial-ledger-generation/tax-expenses-ledger-generation.resolver.js';
import type { Form1344Amounts } from '../../report-1344/domain/form-1344.js';
import { mapReport1344ProfileRow } from '../../report-1344/helpers/report-1344-profile.helper.js';
import { Report1344ProfileProvider } from '../../report-1344/providers/report-1344-profile.provider.js';
import { mapTaxIncentiveRegimeRow } from '../../tax-incentives/helpers/tax-incentive-regime-row.helper.js';
import {
  isTechnologyRegime,
  taxIncentivesForYear,
} from '../../tax-incentives/helpers/tax-incentives.helper.js';
import { TaxIncentivesProvider } from '../../tax-incentives/providers/tax-incentives.provider.js';
import {
  computeDeferredTax,
  totalTaxableIncome,
  type calculateYearTax,
  type DeferredTaxByBasket,
  type TaxBasket,
  type TaxBasketKey,
} from './tax.helper.js';

/**
 * The tax losses a business carries from one tax year to the next (הפסדים מועברים), in amounts of
 * income: what each year opens with, uses, adds and carries on.
 *
 * The balances are computed year by year from the start of the books, from each year's own tax
 * computation, so nothing has to be closed, booked or typed for a loss to be carried. Losses from
 * before the books are typed on row 1 of form 1344: from that year on, the typed amount replaces the
 * computed one.
 *
 * A loss stays in the basket it was made in (`TaxBasketKey`). What may use it, and in which order,
 * is decided by `computeDeferredTax`, the same function by which the tax expenses charge uses the
 * deferred tax asset: a loss at one rate offsets no income taxed at the other, and a capital loss
 * offsets a capital gain only.
 */

/** Loss balances, or movements on them, by the basket the loss was made in; positive amounts */
export type LossesByBasket = Partial<Record<TaxBasketKey, number>>;

const BASKETS = [
  'ALL',
  'PREFERRED_RATE',
  'REGULAR_RATE',
  'CAPITAL',
] as const satisfies TaxBasketKey[];

const toCents = (amount: number) => Math.round(amount * 100) / 100;

type LossTaxBasket = Pick<TaxBasket, 'basket' | 'income' | 'rate' | 'capitalGainTax' | 'loss'>;

export type CarriedLoss = {
  basket: TaxBasketKey;
  /** The losses of earlier years at the start of the year */
  opening: number;
  /** The opening was typed on form 1344 of the year; it is computed otherwise */
  openingTyped: boolean;
  /** The part of the opening offset against the year's income */
  used: number;
  /** The year's own loss */
  added: number;
  /** What is carried to the next year: opening - used + added */
  closing: number;
};

export type YearCarriedLosses = {
  /** The baskets with an opening or a loss of the year; empty when there are none */
  losses: CarriedLoss[];
  /** The tax the used losses save */
  taxSaved: number;
  /** The year's taxable income the used losses offset */
  incomeOffset: number;
};

export const NO_CARRIED_LOSSES: YearCarriedLosses = Object.freeze({
  losses: [],
  taxSaved: 0,
  incomeOffset: 0,
});

/** One year of the roll: what it opens with is used against its income, and its loss is added. */
export function applyCarriedLosses(
  taxBaskets: readonly LossTaxBasket[],
  opening: LossesByBasket,
  typed: ReadonlySet<TaxBasketKey> = new Set(),
): YearCarriedLosses {
  const left: LossesByBasket = { ...opening };
  let taxSaved = 0;
  let incomeOffset = 0;
  for (const { basket, income, rate, capitalGainTax } of taxBaskets) {
    if (rate <= 0) {
      continue;
    }
    // at a rate of 1 the tax amounts of `computeDeferredTax` are amounts of income
    const { deferredTaxAssetUtilized, incomeOffsetByLosses } = computeDeferredTax({
      taxBaskets: [
        {
          basket,
          rate: 1,
          tax: Math.max(0, income),
          capitalGainTax: capitalGainTax / rate,
          lossTax: 0,
        },
      ],
      openingDeferredTaxAsset: left,
    });
    for (const key of BASKETS) {
      left[key] = toCents((left[key] ?? 0) - (deferredTaxAssetUtilized[key] ?? 0));
    }
    incomeOffset += incomeOffsetByLosses;
    taxSaved += incomeOffsetByLosses * rate;
  }

  const losses = BASKETS.map((basket): CarriedLoss => {
    const openingLoss = opening[basket] ?? 0;
    const leftLoss = left[basket] ?? 0;
    const added = toCents(taxBaskets.find(({ basket: key }) => key === basket)?.loss ?? 0);
    return {
      basket,
      opening: openingLoss,
      openingTyped: typed.has(basket),
      used: toCents(openingLoss - leftLoss),
      added,
      closing: toCents(leftLoss + added),
    };
  }).filter(({ opening, added }) => opening > 0 || added > 0);
  return { losses, taxSaved: toCents(taxSaved), incomeOffset: toCents(incomeOffset) };
}

/**
 * What the losses of earlier years typed on form 1344 (row 1) replace, by basket. The columns take
 * the income the form itself offsets them against (`utilizedLosses` in `form-1344.ts`):
 *
 * - One tax rate: the business and technology columns together are the whole business loss.
 * - Two rates under a technology regime: the technology column is the loss at the preferred rate,
 *   the business column the loss of the other income.
 * - Two rates otherwise: the business column is the loss at the preferred rate. The technology
 *   column has no income to offset, on the form too, so it is not read.
 *
 * TODO(form 1344, Q1 and Q2): the accountant has not confirmed this placement yet.
 */
export function typedOpeningLosses(
  amounts: Form1344Amounts,
  {
    separateRates,
    technologyEnterprise,
  }: { separateRates: boolean; technologyEnterprise: boolean },
): LossesByBasket {
  const business = amounts['BUSINESS.OPENING'];
  const technology = amounts['TECHNOLOGY_ENTERPRISE.OPENING'];
  const capital = amounts['CAPITAL.OPENING'];
  const typed: LossesByBasket = capital === undefined ? {} : { CAPITAL: capital };
  if (!separateRates) {
    return business === undefined && technology === undefined
      ? typed
      : {
          ...typed,
          ALL: (business ?? 0) + (technology ?? 0),
          PREFERRED_RATE: 0,
          REGULAR_RATE: 0,
        };
  }
  if (technologyEnterprise && technology !== undefined) {
    typed.PREFERRED_RATE = technology;
  }
  if (business !== undefined) {
    typed[technologyEnterprise ? 'REGULAR_RATE' : 'PREFERRED_RATE'] = business;
    // the loss of the years with one rate was a business loss
    typed.ALL = 0;
  }
  return typed;
}

export type CarriedLossesYear = {
  year: number;
  taxBaskets: readonly LossTaxBasket[];
  /** Typed openings, which replace what earlier years carry */
  typedOpening?: LossesByBasket;
};

/** Rolls the losses over the years, given in order; what a year closes with, the next opens with. */
export function rollCarriedLosses(
  years: readonly CarriedLossesYear[],
): Map<number, YearCarriedLosses> {
  const byYear = new Map<number, YearCarriedLosses>();
  let carried: LossesByBasket = {};
  for (const { year, taxBaskets, typedOpening = {} } of years) {
    const result = applyCarriedLosses(
      taxBaskets,
      { ...carried, ...typedOpening },
      new Set(Object.keys(typedOpening) as TaxBasketKey[]),
    );
    byYear.set(year, result);
    carried = Object.fromEntries(result.losses.map(({ basket, closing }) => [basket, closing]));
  }
  return byYear;
}

export type YearTax = Awaited<ReturnType<typeof calculateYearTax>>;

/**
 * The year's tax after the losses of earlier years and after the credit for donations, before the
 * foreign tax credit: what the tax expenses charge books as current tax. The credits are computed
 * again in the charge's order, as the losses leave less income and less tax for them.
 */
export function taxAfterCarriedLosses(
  year: number,
  tax: Pick<
    YearTax,
    'taxBaskets' | 'currentTaxExpense' | 'foreignTaxCredit' | 'donations' | 'specialTaxRate'
  >,
  { taxSaved, incomeOffset }: Pick<YearCarriedLosses, 'taxSaved' | 'incomeOffset'>,
): number {
  if (taxSaved <= 0) {
    return tax.currentTaxExpense;
  }
  const taxOfYear = tax.taxBaskets.reduce((total, basket) => total + basket.tax, 0);
  const taxBeforeCredits = Math.max(0, toCents(taxOfYear - taxSaved));
  const { credit } = computeDonationsTaxCredit({
    year,
    donations: tax.donations.amount,
    taxableIncome: totalTaxableIncome(tax.taxBaskets) - incomeOffset,
    taxDue: taxBeforeCredits - Math.min(tax.foreignTaxCredit, taxBeforeCredits),
    corporateTaxRate: tax.specialTaxRate,
  });
  return toCents(taxBeforeCredits - credit);
}

export type CarriedLosses = {
  byYear: ReadonlyMap<number, YearCarriedLosses>;
  /** Years left out of the roll: they have books and no corporate tax rate, so no computed loss */
  yearsWithoutTaxRate: number[];
};

const FIRST_TAX_YEAR = 2000;

/**
 * The carried losses of every year from the start of the books up to `lastYear`.
 *
 * The books start at the first year with ledger, but not before the first year the business keeps
 * its books here (`initialAccounterYear`): what is booked earlier is not a whole year. A year with
 * typed openings before that starts the roll earlier.
 */
export async function loadCarriedLosses(
  injector: Injector,
  {
    adminContext,
    firstLedgerYear,
    lastYear,
    taxOfYear,
  }: {
    adminContext: Pick<AdminContext, 'ownerId' | 'initialAccounterYear'>;
    /** The first year the business has ledger in; `null` when it has none */
    firstLedgerYear: number | null;
    lastYear: number;
    /** The tax computation of a year (`calculateYearTax`) */
    taxOfYear: (year: number) => Promise<Pick<YearTax, 'taxBaskets'>>;
  },
): Promise<CarriedLosses> {
  const { ownerId, initialAccounterYear } = adminContext;
  const [regimeRows, profileRows] = await Promise.all([
    injector.get(TaxIncentivesProvider).getRegimesByOwnerIdLoader.load(ownerId),
    injector.get(Report1344ProfileProvider).getProfileByOwnerAndYearLoader.loadMany(
      Array.from({ length: Math.max(0, lastYear - FIRST_TAX_YEAR + 1) }, (_, index) => ({
        ownerId,
        year: FIRST_TAX_YEAR + index,
      })),
    ),
  ]);
  const regimes = regimeRows.map(mapTaxIncentiveRegimeRow);
  const typedByYear = new Map<number, Form1344Amounts>();
  for (const row of profileRows) {
    if (row instanceof Error) {
      throw row;
    }
    const { amounts } = mapReport1344ProfileRow(row);
    if (row && Object.keys(amounts).some(cell => cell.endsWith('.OPENING'))) {
      typedByYear.set(row.year, amounts);
    }
  }

  const firstYear = Math.min(
    Math.max(firstLedgerYear ?? Infinity, initialAccounterYear ?? 0),
    ...typedByYear.keys(),
  );
  const years: CarriedLossesYear[] = [];
  const yearsWithoutTaxRate: number[] = [];
  for (let year = firstYear; year <= lastYear; year++) {
    const taxRate = await injector
      .get(CorporateTaxesProvider)
      .getCorporateTaxByCorporateIdAndDate(ownerId, `${year}-01-01` as TimelessDateString);
    if (!taxRate) {
      yearsWithoutTaxRate.push(year);
      continue;
    }
    const { taxBaskets } = await taxOfYear(year);
    years.push({
      year,
      taxBaskets,
      typedOpening: typedOpeningLosses(typedByYear.get(year) ?? {}, {
        separateRates: taxBaskets.some(({ basket }) => basket === 'PREFERRED_RATE'),
        technologyEnterprise: taxIncentivesForYear(regimes, year).activeRegimes.some(
          isTechnologyRegime,
        ),
      }),
    });
  }
  return { byYear: rollCarriedLosses(years), yearsWithoutTaxRate };
}

type AssetRecord = Parameters<typeof sumEntityDebitBalance>[0][number] & {
  reference1: string | null;
};

/**
 * What a reader of the carried losses of `year` has to know, each a whole sentence:
 * - the year before is not locked, so what it carries can still change;
 * - earlier years are left out for want of a tax rate;
 * - the tax expenses charge would use another amount: it uses the deferred tax asset of the ledger
 *   (`recordsBefore`: the ledger before the year), which is there only once the charges of the loss
 *   years were generated.
 */
export function carriedLossesWarnings(
  year: number,
  { byYear, yearsWithoutTaxRate }: CarriedLosses,
  {
    taxBaskets,
    ledgerLock,
    recordsBefore,
    deferredTaxAssetTaxCategoryId,
  }: {
    taxBaskets: YearTax['taxBaskets'];
    ledgerLock: string | undefined;
    recordsBefore: readonly AssetRecord[];
    deferredTaxAssetTaxCategoryId: string | null | undefined;
  },
): string[] {
  const { losses, taxSaved } = byYear.get(year) ?? NO_CARRIED_LOSSES;
  const warnings: string[] = [];

  const lastYear = year - 1;
  const computedOpening = losses.some(({ opening, openingTyped }) => opening > 0 && !openingTyped);
  if (computedOpening && !(ledgerLock && ledgerLock >= `${lastYear}-12-31`)) {
    warnings.push(
      `The losses carried into ${year} can still change: the ledger of ${lastYear} is not locked`,
    );
  }

  const leftOut = yearsWithoutTaxRate.filter(withoutRate => withoutRate < year);
  if (leftOut.length > 0) {
    warnings.push(
      `The losses carried into ${year} may be too low: no corporate tax rate is set for ${leftOut.join(', ')}, so a loss of those years is not counted`,
    );
  }

  const asset: DeferredTaxByBasket = {};
  if (deferredTaxAssetTaxCategoryId) {
    for (const [basket, records] of Map.groupBy(recordsBefore, record =>
      deferredTaxBasketOf(record.reference1),
    )) {
      asset[basket] = sumEntityDebitBalance(records, deferredTaxAssetTaxCategoryId);
    }
  }
  const { deferredTaxAssetUtilized } = computeDeferredTax({
    taxBaskets,
    openingDeferredTaxAsset: asset,
  });
  const savedInLedger = Object.values(deferredTaxAssetUtilized).reduce(
    (total, amount) => total + amount,
    0,
  );
  // whole shekels, as typed losses are
  if (Math.abs(savedInLedger - taxSaved) >= 1) {
    warnings.push(
      `Losses of earlier years save ${Math.round(taxSaved)} of the tax of ${year} here, and ${Math.round(savedInLedger)} by the deferred tax asset in the ledger, which the year-end tax charge uses: generate the tax charges of the earlier years in their order, and check the losses typed on form 1344`,
    );
  }
  return warnings;
}
