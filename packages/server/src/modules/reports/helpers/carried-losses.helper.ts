import type { Injector } from 'graphql-modules';
import { getLogger, serializeError } from '../../../observability/log.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { AdminContext } from '../../admin-context/types.js';
import { computeDonationsTaxCredit } from '../../corporate-taxes/helpers/donations-tax-credit.helper.js';
import { CorporateTaxesProvider } from '../../corporate-taxes/providers/corporate-taxes.provider.js';
import {
  deferredTaxBasketOf,
  sumEntityDebitBalance,
} from '../../ledger/helpers/deferred-tax-asset.helper.js';
import {
  FORM_1344_COLUMNS,
  FORM_1344_FIELDS_1214,
  type Form1344Amounts,
  type Form1344Column,
} from '../../report-1344/domain/form-1344.js';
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
 * computed one of its column.
 *
 * A year that cannot be counted (it has no tax rate, or its tax could not be computed) breaks the
 * chain: what is left of the losses after it is not known, so nothing computed is carried or used
 * from then on, until an opening is typed. That, and what else makes a balance uncertain (a typed
 * amount that may count a loss twice), is kept as a `LossDoubt` and shown as a warning, never as a
 * refusal.
 *
 * A loss stays in the basket it was made in (`TaxBasketKey`). What may use it, and in which order,
 * is decided by `computeDeferredTax`, the same function by which the tax expenses charge uses the
 * deferred tax asset: a loss at one rate offsets no income taxed at the other, and a capital loss
 * offsets a capital gain only.
 */

const { log } = getLogger(import.meta.url);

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
  /**
   * What is carried to the next year: opening - used + added, or 0 while a year that could not be
   * counted stops the computed losses
   */
  closing: number;
};

/**
 * Why the losses carried into a year may be wrong, or are not used at all. It concerns `baskets`,
 * each of them until an opening typed for a later year settles it (`TypedOpening.settled`).
 */
export type LossDoubt = {
  /** The year the doubt comes from */
  year: number;
  baskets: readonly TaxBasketKey[];
} & (
  | {
      /**
       * The year has books and could not be counted: it has no tax rate, or its tax failed.
       * Nothing computed is carried in the baskets
       */
      kind: 'NO_TAX_RATE' | 'TAX_FAILED';
    }
  | {
      /** Typed losses that no income of the year can use */
      kind: 'TYPED_NOT_READ';
      typed: number;
    }
  | {
      /** Typed losses of a column whose income the tax report does not know apart */
      kind: 'TYPED_COLUMN_UNKNOWN';
      column: Form1344Column;
      typed: number;
    }
  | {
      /** Typed losses added to the computed ones of the business column, which was left empty */
      kind: 'TYPED_BESIDE_COMPUTED';
      typed: number;
      computed: number;
    }
  | {
      /**
       * After a year that could not be counted, only the technology column was typed: it is taken as
       * the whole business loss
       */
      kind: 'TYPED_WITHOUT_BUSINESS';
      typed: number;
    }
  | {
      /** The typed business column replaced computed losses that may be of another column */
      kind: 'TYPED_REPLACES_COMPUTED';
      computed: number;
    }
);

/** Where a carried loss comes from */
export type LossOrigin = {
  /** The year that made the loss, or whose form 1344 it is typed on */
  year: number;
  /** The tax rate of the loss in the year that made it; `null` for a typed one */
  rate: number | null;
};

export type YearCarriedLosses = {
  /** The baskets with an opening, a typed one included, or a loss of the year */
  losses: CarriedLoss[];
  /** The tax the used losses save */
  taxSaved: number;
  /** The year's taxable income the used losses offset */
  incomeOffset: number;
  /** A loss was used at another tax rate than the one of the year it was made in */
  usedAtAnotherRate: boolean;
  /** Where the used losses may come from: each year whose loss was not used up before */
  usedFrom: readonly LossOrigin[];
  /** What may be wrong with the openings */
  doubts: readonly LossDoubt[];
  /** The columns of form 1344 to type an opening in before their losses are used again */
  columnsToType: readonly Form1344Column[];
  /**
   * The last earlier year whose computation the openings depend on: the year before when it carries
   * a loss in, else the last one that made or used a loss. `null` when nothing computed is carried.
   */
  dependsOnYear: number | null;
};

export const NO_CARRIED_LOSSES: YearCarriedLosses = Object.freeze({
  losses: [],
  taxSaved: 0,
  incomeOffset: 0,
  usedAtAnotherRate: false,
  usedFrom: [],
  doubts: [],
  columnsToType: [],
  dependsOnYear: null,
});

type OriginsByBasket = ReadonlyMap<TaxBasketKey, readonly LossOrigin[]>;

/** One year of the roll: what it opens with is used against its income, and its loss is added. */
export function applyCarriedLosses(
  taxBaskets: readonly LossTaxBasket[],
  opening: LossesByBasket,
  {
    typed = new Set(),
    origins = new Map(),
  }: {
    typed?: ReadonlySet<TaxBasketKey>;
    /** Where the opening losses come from */
    origins?: OriginsByBasket;
  } = {},
): Pick<
  YearCarriedLosses,
  'losses' | 'taxSaved' | 'incomeOffset' | 'usedAtAnotherRate' | 'usedFrom'
> {
  const left: LossesByBasket = { ...opening };
  let taxSaved = 0;
  let incomeOffset = 0;
  let usedAtAnotherRate = false;
  const usedFrom = new Set<LossOrigin>();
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
      const used = deferredTaxAssetUtilized[key] ?? 0;
      left[key] = toCents((left[key] ?? 0) - used);
      for (const origin of used > 0 ? (origins.get(key) ?? []) : []) {
        usedFrom.add(origin);
        usedAtAnotherRate ||= origin.rate !== null && origin.rate !== rate;
      }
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
  }).filter(({ opening, openingTyped, added }) => opening > 0 || openingTyped || added > 0);
  return {
    losses,
    taxSaved: toCents(taxSaved),
    incomeOffset: toCents(incomeOffset),
    usedAtAnotherRate,
    usedFrom: [...usedFrom],
  };
}

const COLUMNS_READ: ReadonlySet<Form1344Column> = new Set([
  'BUSINESS',
  'TECHNOLOGY_ENTERPRISE',
  'CAPITAL',
]);

export type TypedOpening = {
  /** The openings of the year, the typed ones in place */
  opening: LossesByBasket;
  /** The baskets shown as typed: a typed amount is in them, or replaced what they carried */
  typed: Set<TaxBasketKey>;
  /** The baskets that carry nothing computed any more */
  pinned: Set<TaxBasketKey>;
  /**
   * The baskets no earlier doubt is about any more: the pinned ones, and those that carry nothing
   * computed and have no column of their own once the business loss is typed. With two rates and no
   * technology regime that is the regular rate: a loss at it from before a year that could not be
   * counted is then left out, which can only show too much tax, as the form has no cell for it
   */
  settled: Set<TaxBasketKey>;
  doubts: LossDoubt[];
};

/**
 * The openings of a year once the losses of earlier years typed on form 1344 (row 1) are in place of
 * the `carried` ones. A typed cell, 0 included, replaces what is computed for its own column, and
 * an empty cell leaves what is computed for its column as it is. The columns take the income the
 * form itself offsets them against (`utilizedLosses` in `form-1344.ts`):
 *
 * - Under a technology regime the technology column is the loss at the preferred rate. The business
 *   column is the rest: the loss at the regular rate, or of years with one rate.
 * - Without the regime the business column is the business loss: at the preferred rate when the year
 *   has two. The technology column is then more of it in a year with one rate; in a year with two
 *   it has no income to offset, on the form too, so it is not read.
 *
 * Where a typed cell may count a computed loss twice or drop one of another column, a doubt says so.
 *
 * TODO(form 1344, Q1 and Q2): the accountant has not confirmed this placement yet.
 */
export function typedOpeningLosses(
  amounts: Form1344Amounts,
  {
    year,
    separateRates,
    technologyEnterprise,
  }: { year: number; separateRates: boolean; technologyEnterprise: boolean },
  carried: LossesByBasket = {},
): TypedOpening {
  const business = amounts['BUSINESS.OPENING'];
  const technology = amounts['TECHNOLOGY_ENTERPRISE.OPENING'];
  const capital = amounts['CAPITAL.OPENING'];
  const opening: LossesByBasket = { ...carried };
  const typed = new Set<TaxBasketKey>();
  const pinned = new Set<TaxBasketKey>();
  const settled = new Set<TaxBasketKey>();
  const doubts: LossDoubt[] = [];
  const pin = (basket: TaxBasketKey, amount: number) => {
    opening[basket] = amount;
    pinned.add(basket);
    settled.add(basket);
    typed.add(basket);
  };
  /** The basket is of a typed column, whose amount is in another basket */
  const empty = (basket: TaxBasketKey) => {
    if ((carried[basket] ?? 0) > 0) {
      typed.add(basket);
    }
    opening[basket] = 0;
    pinned.add(basket);
    settled.add(basket);
  };

  if (capital !== undefined) {
    pin('CAPITAL', capital);
  }
  const computedBusiness =
    (carried.ALL ?? 0) + (technologyEnterprise ? 0 : (carried.PREFERRED_RATE ?? 0));
  if (technology !== undefined) {
    if (technologyEnterprise) {
      pin('PREFERRED_RATE', technology);
    } else if (!separateRates && business === undefined && technology > 0) {
      opening.ALL = (carried.ALL ?? 0) + technology;
      typed.add('ALL');
    } else if (separateRates && technology > 0) {
      doubts.push({
        kind: 'TYPED_NOT_READ',
        year,
        baskets: ['PREFERRED_RATE'],
        typed: technology,
      });
    }
    if (!technologyEnterprise && !separateRates && business === undefined) {
      // a part of the business loss is typed, and there is no computed one beside it
      for (const basket of ['ALL', 'PREFERRED_RATE', 'REGULAR_RATE'] as const) {
        if (!carried[basket]) {
          settled.add(basket);
        }
      }
    }
    const counted = technologyEnterprise || !separateRates;
    if (counted && business === undefined && technology > 0 && computedBusiness > 0) {
      doubts.push({
        kind: 'TYPED_BESIDE_COMPUTED',
        year,
        baskets: ['ALL'],
        typed: technology,
        computed: computedBusiness,
      });
    }
  }
  if (business !== undefined) {
    // a loss that is replaced here, and that the form may have in another column
    let doubtful: TaxBasketKey | null = null;
    if (technologyEnterprise) {
      doubtful = technology === undefined ? 'ALL' : null;
    } else if (!separateRates) {
      doubtful = 'REGULAR_RATE';
    }
    const computed = doubtful ? (carried[doubtful] ?? 0) : 0;
    if (doubtful && computed > 0) {
      doubts.push({ kind: 'TYPED_REPLACES_COMPUTED', year, baskets: [doubtful], computed });
    }
    if (separateRates) {
      pin(technologyEnterprise ? 'REGULAR_RATE' : 'PREFERRED_RATE', business);
      // the loss of the years with one rate was a business loss
      empty('ALL');
      if (!technologyEnterprise && !(carried.REGULAR_RATE ?? 0)) {
        settled.add('REGULAR_RATE');
      }
    } else {
      pin('ALL', business + (technologyEnterprise ? 0 : (technology ?? 0)));
      empty('REGULAR_RATE');
      if (!technologyEnterprise) {
        empty('PREFERRED_RATE');
      }
    }
  }
  for (const column of FORM_1344_COLUMNS) {
    const amount = amounts[`${column}.OPENING`] ?? 0;
    if (amount > 0 && !COLUMNS_READ.has(column)) {
      doubts.push({
        kind: 'TYPED_COLUMN_UNKNOWN',
        year,
        baskets: BASKETS,
        column,
        typed: amount,
      });
    }
  }
  return { opening, typed, pinned, settled, doubts };
}

export type CarriedLossesYear = {
  year: number;
  /** The baskets of the year's tax; a reason when the year could not be counted */
  taxBaskets: readonly LossTaxBasket[] | 'NO_TAX_RATE' | 'TAX_FAILED';
  /** The cells typed on form 1344 of the year, and what decides where they go */
  form1344?: {
    amounts: Form1344Amounts;
    separateRates: boolean;
    technologyEnterprise: boolean;
  };
};

const isNotCounted = ({ kind }: LossDoubt) => kind === 'NO_TAX_RATE' || kind === 'TAX_FAILED';

/** The columns of form 1344 the openings of `baskets` are typed in (`typedOpeningLosses`) */
function columnsOf(
  baskets: ReadonlySet<TaxBasketKey>,
  technologyEnterprise: boolean,
): Form1344Column[] {
  const columns = new Set(
    [...baskets].map((basket): Form1344Column => {
      if (basket === 'CAPITAL') {
        return 'CAPITAL';
      }
      return technologyEnterprise && basket === 'PREFERRED_RATE'
        ? 'TECHNOLOGY_ENTERPRISE'
        : 'BUSINESS';
    }),
  );
  return FORM_1344_COLUMNS.filter(column => columns.has(column));
}

/**
 * Rolls the losses over the years, given in order without a gap; what a year closes with, the next
 * opens with. After a year that could not be counted a basket carries nothing, not even the losses
 * of the years after it, until an opening is typed for it.
 */
export function rollCarriedLosses(
  years: readonly CarriedLossesYear[],
): Map<number, YearCarriedLosses> {
  const byYear = new Map<number, YearCarriedLosses>();
  let carried: LossesByBasket = {};
  let doubts: LossDoubt[] = [];
  const origins = new Map<TaxBasketKey, LossOrigin[]>();
  /** The last year each basket made or used a computed loss */
  const movedIn = new Map<TaxBasketKey, number>();
  for (const { year, taxBaskets, form1344 } of years) {
    const { opening, typed, pinned, settled, ...typedOpening } = typedOpeningLosses(
      form1344?.amounts ?? {},
      { year, separateRates: false, technologyEnterprise: false, ...form1344 },
      carried,
    );
    const wasStopped = doubts.some(doubt => isNotCounted(doubt) && doubt.baskets.includes('ALL'));
    doubts = [
      ...doubts
        .map(doubt => ({
          ...doubt,
          baskets: doubt.baskets.filter(basket => !settled.has(basket)),
        }))
        .filter(({ baskets }) => baskets.length > 0),
      ...typedOpening.doubts,
    ];
    const stopped = new Set(doubts.filter(isNotCounted).flatMap(({ baskets }) => baskets));
    if (wasStopped && !stopped.has('ALL') && form1344?.amounts['BUSINESS.OPENING'] === undefined) {
      const typedTechnology = form1344?.amounts['TECHNOLOGY_ENTERPRISE.OPENING'] ?? 0;
      doubts.push({
        kind: 'TYPED_WITHOUT_BUSINESS',
        year,
        baskets: ['ALL'],
        typed: typedTechnology,
      });
    }
    for (const basket of pinned) {
      origins.delete(basket);
      movedIn.delete(basket);
    }
    for (const basket of typed) {
      if ((opening[basket] ?? 0) > 0) {
        origins.set(basket, [...(origins.get(basket) ?? []), { year, rate: null }]);
      }
    }
    const computedCarriedIn = BASKETS.some(
      basket => !pinned.has(basket) && (carried[basket] ?? 0) > 0,
    );

    const counted = typeof taxBaskets !== 'string';
    const result = applyCarriedLosses(counted ? taxBaskets : [], opening, { typed, origins });
    const losses = result.losses.map(loss =>
      counted && !stopped.has(loss.basket) ? loss : { ...loss, closing: 0 },
    );
    byYear.set(year, {
      ...result,
      losses,
      doubts,
      columnsToType: columnsOf(stopped, form1344?.technologyEnterprise ?? false),
      dependsOnYear: computedCarriedIn
        ? year - 1
        : movedIn.size > 0
          ? Math.max(...movedIn.values())
          : null,
    });

    carried = {};
    if (!counted) {
      doubts = [...doubts, { kind: taxBaskets, year, baskets: BASKETS }];
      origins.clear();
      movedIn.clear();
      continue;
    }
    for (const { basket, used, added, closing } of losses) {
      if (stopped.has(basket)) {
        continue;
      }
      carried[basket] = closing;
      if (used > 0 || added > 0) {
        movedIn.set(basket, year);
      }
      if (closing <= 0) {
        origins.delete(basket);
      }
      const madeAt = taxBaskets.find(({ basket: key }) => key === basket)?.rate;
      if (added > 0 && madeAt) {
        origins.set(basket, [...(origins.get(basket) ?? []), { year, rate: madeAt }]);
      }
    }
  }
  return byYear;
}

export type YearTax = Awaited<ReturnType<typeof calculateYearTax>>;

/**
 * The year's tax after the losses of earlier years and after the credit for donations, before the
 * foreign tax credit. The credits are computed again in the order of the tax expenses charge, as the
 * losses leave less income and less tax for them. The charge books another amount when the ledger's
 * deferred tax asset is not of the same losses (`unbookedLossesWarnings`).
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

const FIRST_TAX_YEAR = 2000;

/**
 * The carried losses of every year from the start of the books up to `lastYear`.
 *
 * The books start at the first year with ledger, but not before the first year the business keeps
 * its books here (`initialAccounterYear`): what is booked earlier is not a whole year. A year with
 * typed openings before that starts the roll earlier.
 *
 * An earlier year with no tax rate, or whose tax cannot be computed, stops the computed losses of the
 * years after it and does not fail them.
 */
export async function loadCarriedLosses(
  injector: Injector,
  {
    adminContext,
    ledgerYears,
    lastYear,
    taxOfYear,
  }: {
    adminContext: Pick<AdminContext, 'ownerId' | 'initialAccounterYear'>;
    /** The years the business has ledger in */
    ledgerYears: ReadonlySet<number>;
    lastYear: number;
    /** The tax computation of a year (`calculateYearTax`) */
    taxOfYear: (year: number) => Promise<Pick<YearTax, 'taxBaskets'>>;
  },
): Promise<ReadonlyMap<number, YearCarriedLosses>> {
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
    Math.max(Math.min(...ledgerYears), initialAccounterYear ?? 0),
    ...typedByYear.keys(),
  );
  const rates: { year: number; separateRates: boolean | undefined }[] = [];
  for (let year = firstYear; year <= lastYear; year++) {
    const rate = await injector
      .get(CorporateTaxesProvider)
      .getCorporateTaxByCorporateIdAndDate(ownerId, `${year}-01-01` as TimelessDateString);
    rates.push({
      year,
      separateRates: rate && Number(rate.tax_rate) !== Number(rate.original_tax_rate),
    });
  }

  const basketsOfYear = async (
    year: number,
    hasRate: boolean,
  ): Promise<CarriedLossesYear['taxBaskets']> => {
    if (!hasRate) {
      // without books there is no loss or profit to miss
      return ledgerYears.has(year) ? 'NO_TAX_RATE' : [];
    }
    try {
      return (await taxOfYear(year)).taxBaskets;
    } catch (error) {
      log('warn', 'carried-losses-year-failed', { ownerId, year, error: serializeError(error) });
      return 'TAX_FAILED';
    }
  };
  const years: CarriedLossesYear[] = [];
  for (const [index, { year, separateRates }] of rates.entries()) {
    const amounts = typedByYear.get(year);
    years.push({
      year,
      taxBaskets: await basketsOfYear(year, separateRates !== undefined),
      form1344: {
        amounts: amounts ?? {},
        // a loss from before the first known rate is placed for the rates it will be used at
        separateRates:
          rates.slice(index).find(rate => rate.separateRates !== undefined)?.separateRates ?? false,
        technologyEnterprise: taxIncentivesForYear(regimes, year).activeRegimes.some(
          isTechnologyRegime,
        ),
      },
    });
  }
  return rollCarriedLosses(years);
}

type AssetRecord = Parameters<typeof sumEntityDebitBalance>[0][number] & {
  reference1: string | null;
};

/** The years of the doubts of `kind`, as they are listed in a sentence */
const yearsInDoubt = (doubts: readonly LossDoubt[], kind: LossDoubt['kind']) =>
  doubts
    .filter(doubt => doubt.kind === kind)
    .map(({ year }) => year)
    .join(', ');

/** What the doubts about the losses carried into `year` mean, each a whole sentence. */
function doubtWarnings(
  year: number,
  { doubts, columnsToType }: Pick<YearCarriedLosses, 'doubts' | 'columnsToType'>,
): string[] {
  const warnings: string[] = [];
  const columns = columnsToType.map(column => FORM_1344_FIELDS_1214[column]).join(', ');
  const withoutRate = yearsInDoubt(doubts, 'NO_TAX_RATE');
  if (withoutRate) {
    warnings.push(
      `Computed losses of earlier years (form 1344 columns ${columns}) are not used in ${year}: no corporate tax rate is set for ${withoutRate}, so it is not known what is left of them. Set the rate, or type the losses of earlier years in those columns of form 1344 of ${year} (row 1), 0 if there are none`,
    );
  }
  const failed = yearsInDoubt(doubts, 'TAX_FAILED');
  if (failed) {
    warnings.push(
      `Computed losses of earlier years (form 1344 columns ${columns}) are not used in ${year}: the tax of ${failed} could not be computed, so it is not known what is left of them. Open the tax report of ${failed} to see the error, or type the losses of earlier years in those columns of form 1344 of ${year} (row 1), 0 if there are none`,
    );
  }
  const { BUSINESS: business, TECHNOLOGY_ENTERPRISE: technology } = FORM_1344_FIELDS_1214;
  for (const doubt of doubts) {
    switch (doubt.kind) {
      case 'TYPED_NOT_READ':
        warnings.push(
          `The losses of ${doubt.typed} typed in column ${technology} of form 1344 of ${doubt.year} (row 1) are not counted: that year has two tax rates and no technology regime, so the column has no income to offset. Type them in column ${business} if they are business losses`,
        );
        break;
      case 'TYPED_COLUMN_UNKNOWN':
        warnings.push(
          `The losses of ${doubt.typed} typed in column ${FORM_1344_FIELDS_1214[doubt.column]} of form 1344 of ${doubt.year} (row 1) are not counted: this report does not know which income they can offset`,
        );
        break;
      case 'TYPED_BESIDE_COMPUTED':
        warnings.push(
          `Losses of earlier years may be counted twice: ${doubt.typed} is typed in column ${technology} of form 1344 of ${doubt.year} (row 1), and as column ${business} is empty, the computed losses of ${Math.round(doubt.computed)} are counted as well. Type column ${business} too, 0 if it has none`,
        );
        break;
      case 'TYPED_WITHOUT_BUSINESS':
        warnings.push(
          `Only column ${technology} of the business losses is typed on form 1344 of ${doubt.year} (row 1), so its ${doubt.typed} is counted as the whole business loss of earlier years. Type column ${business} too, 0 if it has none`,
        );
        break;
      case 'TYPED_REPLACES_COMPUTED':
        warnings.push(
          `The losses typed in column ${business} of form 1344 of ${doubt.year} (row 1) replace computed losses of ${Math.round(doubt.computed)} that may belong to another column: check that the typed losses include them`,
        );
        break;
    }
  }
  return warnings;
}

/**
 * What a reader of the carried losses of `year` has to know, each a whole sentence:
 * - an earlier year they depend on is not locked, so they can still change;
 * - they are not used, or may be wrong, and why (`LossDoubt`);
 * - the tax expenses charge would use another amount: it uses the deferred tax asset of the ledger
 *   (`recordsBefore`: the ledger before the year). The asset is there only once the charges of the
 *   loss years were generated, and it is in amounts of tax, at the rate of the loss year.
 */
export function carriedLossesWarnings(
  year: number,
  carriedLosses: ReadonlyMap<number, YearCarriedLosses>,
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
  const yearLosses = carriedLosses.get(year) ?? NO_CARRIED_LOSSES;
  const { taxSaved, usedAtAnotherRate, dependsOnYear } = yearLosses;
  const warnings: string[] = [];

  if (dependsOnYear !== null && !(ledgerLock && ledgerLock >= `${dependsOnYear}-12-31`)) {
    warnings.push(
      `The losses carried into ${year} can still change: the ledger of ${dependsOnYear} is not locked`,
    );
  }
  warnings.push(...doubtWarnings(year, yearLosses));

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
    // without an asset to use, the charges are missing whatever the rates are
    if (usedAtAnotherRate && savedInLedger > 0) {
      warnings.push(
        `Losses of earlier years save ${Math.round(taxSaved)} of the tax of ${year} here, and ${Math.round(savedInLedger)} by the deferred tax asset in the ledger, which the year-end tax charge uses: one cause can be that the tax rate of ${year} is not the rate of the year the loss was made in. This report offsets the loss against the income, and the ledger keeps the tax the loss was worth in its own year, so ask the accountant which of them is right. Check also that the tax charges of the earlier years were generated in their order, and the losses typed on form 1344. Only the tax of ${year} is compared, not the losses left after it`,
      );
      return warnings;
    }
    warnings.push(
      `Losses of earlier years save ${Math.round(taxSaved)} of the tax of ${year} here, and ${Math.round(savedInLedger)} by the deferred tax asset in the ledger, which the year-end tax charge uses: generate the tax charges of the earlier years in their order, and check the losses typed on form 1344. Only the tax of ${year} is compared, not the losses left after it`,
    );
  }
  return warnings;
}
