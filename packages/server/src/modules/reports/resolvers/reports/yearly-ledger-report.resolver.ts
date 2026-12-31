import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type {
  FinancialAmount,
  QueryYearlyLedgerReportArgs,
  RequireFields,
  ResolverFn,
  ResolversParentTypes,
  ResolversTypes,
  SingleSidedLedgerRecord,
} from '../../../../__generated__/types.js';
import { formatFinancialAmount } from '../../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { resolveLedgerReportOwners } from '../../../auth/helpers/ledger-report-owners.helper.js';
import {
  closeProfitLossBalances,
  isProfitLossSortCode,
} from '../../../financial-entities/helpers/business-transactions.helper.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import type { IGetAllFinancialEntitiesResult } from '../../../financial-entities/types.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByDatesResult } from '../../../ledger/types.js';
import { sortEntityRecordsAndAddBalance } from '../../helpers/yearly-ledger-report.helper.js';

/** A ledger record whose sides differ by more than this (half an agora) is not balanced. */
const IMBALANCE_TOLERANCE = 0.005;

/**
 * An opening balance smaller than one agora is a rounding remainder, not a balance: an account
 * with no movement in the year and such an opening gets no card. Its opening would show as
 * 0.00 or -0.01 on a card of its own.
 */
const MIN_OPENING_BALANCE = 0.01;

type CardRecord = Omit<SingleSidedLedgerRecord, 'counterParty' | 'balance'> & {
  counterParty?: IGetAllFinancialEntitiesResult;
  /** The ledger record the movement is one side of, and which of its slots; not in the schema */
  ledgerRecord: IGetLedgerRecordsByDatesResult;
  slot: LedgerSlot;
};

interface Card {
  entity: IGetAllFinancialEntitiesResult;
  openingBalance: FinancialAmount;
  records: CardRecord[];
}

export type LedgerSlot = 'debit1' | 'debit2' | 'credit1' | 'credit2';

export type YearlyLedger = Awaited<ReturnType<typeof getYearlyLedger>>;

export const yearlyLedgerReport: ResolverFn<
  ResolversTypes['YearlyLedgerReport'],
  ResolversParentTypes['Query'],
  GraphQLModules.Context,
  RequireFields<QueryYearlyLedgerReportArgs, 'year'>
> = async (_, { year }, { injector }) => getYearlyLedger(injector, year);

/** The ledger cards of a year, behind both the report on screen and its Excel file. */
export async function getYearlyLedger(injector: Injector, year: number) {
  const adminContext = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const { defaultLocalCurrency } = adminContext;
  // no business can be named, so this is always the active one, as on the trial balance
  const [ownerId] = await resolveLedgerReportOwners(injector);
  const firstDayOfYear = `${year}-01-01` as TimelessDateString;

  const [financialEntities, ledgerRecords, openingBalances] = await Promise.all([
    injector.get(FinancialEntitiesProvider).getAllFinancialEntities(),
    injector.get(LedgerProvider).getLedgerRecordsByDates({
      fromDate: firstDayOfYear,
      toDate: `${year}-12-31` as TimelessDateString,
      ownerId,
    }),
    // Everything dated before 1 January, so 31 December of the year before is in the opening:
    // that is the day year-end revaluations and accruals are booked.
    injector.get(LedgerProvider).getLedgerBalancesBeforeDate({
      beforeDate: firstDayOfYear,
      ownerId,
    }),
  ]);

  // the accounts as they were classified in the report year
  const classificationTimeline = await injector.get(ClassificationHistoryProvider).getTimeline();
  const financialEntitiesMap = new Map(
    classificationTimeline.entitiesAt(financialEntities, year).map(entity => [entity.id, entity]),
  );
  const getEntity = (id: string): IGetAllFinancialEntitiesResult => {
    const entity = financialEntitiesMap.get(id);
    if (!entity) {
      throw new Error(`Financial entity ${id} not found`);
    }
    return entity;
  };

  const balancesBeforeYear: [entityId: string, balance: number][] = [];
  for (const { entity_id, sum } of openingBalances) {
    if (entity_id) {
      balancesBeforeYear.push([entity_id, Number(sum ?? '0')]);
    }
  }

  // The same rule as the trial balance: a profit and loss account (by sort code) opens the year at
  // zero, and what those accounts accumulated in the earlier years is one figure, the prior years'
  // result. An account with no sort code is carried forward as a balance-sheet account.
  const { openingBalances: openingByEntity, priorYearsResult } = closeProfitLossBalances(
    balancesBeforeYear,
    entityId => isProfitLossSortCode(financialEntitiesMap.get(entityId)?.sort_code),
  );

  // The prior years' result opens on the card of the retained earnings account, when the business
  // has one set and it is a balance sheet account. Without one it stays a figure of its own, and
  // nothing fails.
  const configuredRetainedEarningsId =
    adminContext.general.taxCategories.retainedEarningsTaxCategoryId;
  const retainedEarningsAccount =
    configuredRetainedEarningsId &&
    !isProfitLossSortCode(financialEntitiesMap.get(configuredRetainedEarningsId)?.sort_code)
      ? (financialEntitiesMap.get(configuredRetainedEarningsId) ?? null)
      : null;
  if (retainedEarningsAccount) {
    openingByEntity.set(
      retainedEarningsAccount.id,
      (openingByEntity.get(retainedEarningsAccount.id) ?? 0) + priorYearsResult,
    );
  }

  // A card always opens at the account's exact opening balance, a remainder under one agora
  // included, so that its running and closing balances agree with the trial balance: the full
  // balance before the year for a balance-sheet account, zero for a profit and loss account.
  const cards = new Map<string, Card>();
  const cardOf = (entity: IGetAllFinancialEntitiesResult): Card => {
    let card = cards.get(entity.id);
    if (!card) {
      card = {
        entity,
        openingBalance: formatFinancialAmount(
          openingByEntity.get(entity.id) ?? 0,
          defaultLocalCurrency,
        ),
        records: [],
      };
      cards.set(entity.id, card);
    }
    return card;
  };

  // Every account with an opening balance gets a card, with or without movements in the year,
  // so that the openings of all the cards and the prior years' result add up to zero.
  for (const [entityId, balance] of openingByEntity) {
    if (Math.abs(balance) >= MIN_OPENING_BALANCE) {
      cardOf(getEntity(entityId));
    }
  }

  for (const record of ledgerRecords) {
    assertRecordShape(record);

    const debit1 = record.debit_entity1 ? getEntity(record.debit_entity1) : undefined;
    const credit1 = record.credit_entity1 ? getEntity(record.credit_entity1) : undefined;

    const addMovement = (
      entityId: string | null,
      slot: LedgerSlot,
      amount: number,
      counterParty: IGetAllFinancialEntitiesResult | undefined,
    ) => {
      if (!entityId) {
        return;
      }
      cardOf(getEntity(entityId)).records.push({
        id: `${record.id}-${slot}`,
        invoiceDate: record.invoice_date,
        valueDate: record.value_date,
        description: record.description,
        reference: record.reference1,
        amount: formatFinancialAmount(amount, defaultLocalCurrency),
        counterParty,
        ledgerRecord: record,
        slot,
      });
    };

    addMovement(
      record.debit_entity1,
      'debit1',
      -Number(record.debit_local_amount1 ?? '0'),
      credit1,
    );
    addMovement(
      record.debit_entity2,
      'debit2',
      -Number(record.debit_local_amount2 ?? '0'),
      credit1,
    );
    addMovement(
      record.credit_entity1,
      'credit1',
      Number(record.credit_local_amount1 ?? '0'),
      debit1,
    );
    addMovement(
      record.credit_entity2,
      'credit2',
      Number(record.credit_local_amount2 ?? '0'),
      debit1,
    );
  }

  return {
    id: `${year}-ledger-report`,
    year,
    priorYearsResult: formatFinancialAmount(priorYearsResult, defaultLocalCurrency),
    retainedEarningsAccount,
    financialEntitiesInfo: Array.from(cards.values())
      .map(({ entity, openingBalance, records: unsortedRecords }) => {
        const records = sortEntityRecordsAndAddBalance(openingBalance.raw, unsortedRecords);
        let totalCreditAmount = 0;
        let totalDebitAmount = 0;
        for (const r of records) {
          if (r.amount.raw > 0) {
            totalCreditAmount += r.amount.raw;
          } else {
            totalDebitAmount -= r.amount.raw;
          }
        }
        // An account with no movement in the year closes where it opened.
        const closingBalance = records.length
          ? records[records.length - 1].balance
          : openingBalance.raw;
        return {
          entity,
          openingBalance,
          totalCredit: formatFinancialAmount(totalCreditAmount, defaultLocalCurrency),
          totalDebit: formatFinancialAmount(totalDebitAmount, defaultLocalCurrency),
          closingBalance: formatFinancialAmount(closingBalance, defaultLocalCurrency),
          records,
        };
      })
      .sort((a, b) => {
        const diff = (a.entity.sort_code ?? 0) - (b.entity.sort_code ?? 0);
        if (diff === 0) {
          return a.entity.name.localeCompare(b.entity.name);
        }
        return diff;
      }),
  };
}

function assertRecordShape(record: IGetLedgerRecordsByDatesResult): void {
  const imbalance = Math.abs(
    Number(record.credit_local_amount1 ?? '0') +
      Number(record.credit_local_amount2 ?? '0') -
      Number(record.debit_local_amount1 ?? '0') -
      Number(record.debit_local_amount2 ?? '0'),
  );
  if (imbalance > IMBALANCE_TOLERANCE) {
    throw new GraphQLError(`Ledger record is not balanced (ID: ${record.id})`);
  }
  if (
    record.debit_entity1 &&
    record.debit_entity2 &&
    record.credit_entity1 &&
    record.credit_entity2
  ) {
    throw new GraphQLError(`Ledger record has more than 3 entities (ID: ${record.id})`);
  }
}
