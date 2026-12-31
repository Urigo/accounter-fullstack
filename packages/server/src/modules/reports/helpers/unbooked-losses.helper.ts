import type { Injector } from 'graphql-modules';
import {
  endOfTimelessYear,
  getTimelessDateYear,
  timelessDateFromParts,
} from '../../../shared/helpers/index.js';
import type { AdminContext } from '../../admin-context/types.js';
import { ClassificationHistoryProvider } from '../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import { loadCarriedLosses, NO_CARRIED_LOSSES } from './carried-losses.helper.js';
import { decorateLedgerRecords, type DecoratedLedgerRecord } from './profit-and-loss.helper.js';
import { calculateYearTax, type TaxBasket } from './tax.helper.js';

/**
 * What the tax expenses charge of `year` has to say when the tax report offsets losses of earlier
 * years that the charge does not. The charge uses the deferred tax asset of the ledger only: a loss
 * whose year has no tax charge, or that is typed on form 1344, is not in it. The charge stays as it
 * is, and this names what to do.
 *
 * A difference that is only of the tax rates (`usedAtAnotherRate`) is left to the tax report.
 */
export async function unbookedLossesWarnings(
  injector: Injector,
  {
    ownerId,
    adminContext,
    year,
    taxBaskets,
    savedByAsset,
    decoratedLedgerByYear,
  }: {
    /** The business of the charge */
    ownerId: string;
    /** The settings of that business */
    adminContext: AdminContext;
    year: number;
    taxBaskets: TaxBasket[];
    /** The tax the charge saves by the deferred tax asset */
    savedByAsset: number;
    /** The decorated ledger of the year and the two before it */
    decoratedLedgerByYear: ReadonlyMap<number, DecoratedLedgerRecord[]>;
  },
): Promise<string[]> {
  const ledgerByYear = new Map(decoratedLedgerByYear);
  const [earlierRecords, financialEntities, classificationTimeline] = await Promise.all([
    injector.get(LedgerProvider).getLedgerRecordsByDates({
      fromDate: timelessDateFromParts(1990, 1, 1),
      toDate: endOfTimelessYear(Math.min(...decoratedLedgerByYear.keys()) - 1),
      ownerId,
    }),
    injector.get(FinancialEntitiesProvider).getAllFinancialEntities(),
    injector.get(ClassificationHistoryProvider).getTimeline(),
  ]);
  const financialEntitiesById = new Map(financialEntities.map(entity => [entity.id, entity]));
  for (const [ledgerYear, records] of Map.groupBy(earlierRecords, record =>
    getTimelessDateYear(record.invoice_date),
  )) {
    ledgerByYear.set(
      ledgerYear,
      // with the sort codes the entities had in the records' tax year
      decorateLedgerRecords(
        records,
        classificationTimeline.entitiesByIdAt(financialEntitiesById, ledgerYear),
      ),
    );
  }

  const profitLossByYear: Parameters<typeof calculateYearTax>[3] = new Map();
  const carriedLosses = await loadCarriedLosses(injector, {
    adminContext,
    ledgerYears: new Set(
      [...ledgerByYear].filter(([, records]) => records.length > 0).map(([key]) => key),
    ),
    lastYear: year,
    taxOfYear: async taxYear =>
      taxYear === year
        ? { taxBaskets }
        : await calculateYearTax(injector, taxYear, ledgerByYear, profitLossByYear, adminContext),
  });
  const { taxSaved, usedFrom } = carriedLosses.get(year) ?? NO_CARRIED_LOSSES;
  const missing = Math.round(taxSaved - savedByAsset);
  if (missing < 1) {
    return [];
  }

  const { deferredTaxAssetTaxCategoryId } = adminContext.authorities;
  const hasAsset = (lossYear: number) =>
    !!deferredTaxAssetTaxCategoryId &&
    (ledgerByYear.get(lossYear) ?? []).some(
      ({ debit_entity1, debit_entity2 }) =>
        debit_entity1 === deferredTaxAssetTaxCategoryId ||
        debit_entity2 === deferredTaxAssetTaxCategoryId,
    );
  const unbookedYears = [
    ...new Set(
      usedFrom
        .filter(({ year: lossYear, rate }) => rate !== null && !hasAsset(lossYear))
        .map(({ year: lossYear }) => lossYear),
    ),
  ]
    .sort((a, b) => a - b)
    .join(', ');
  const warnings: string[] = [];
  if (unbookedYears) {
    warnings.push(
      `This charge does not use the tax losses of ${unbookedYears}, because no deferred tax asset is booked for them: the tax report of ${year} shows ${missing} less tax after losses of earlier years. To use them, generate the tax charges of those years in their order, and then this one again`,
    );
  } else if (usedFrom.some(({ rate }) => rate === null)) {
    warnings.push(
      `This charge does not use all the losses of earlier years typed on form 1344: it uses only the deferred tax asset booked in the ledger, and the tax report of ${year} shows ${missing} less tax after losses of earlier years. Ask the accountant how to book the deferred tax asset of those losses`,
    );
  }
  return warnings;
}
