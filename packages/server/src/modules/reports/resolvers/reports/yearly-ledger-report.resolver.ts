import { GraphQLError } from 'graphql';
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
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import type { IGetAllFinancialEntitiesResult } from '../../../financial-entities/types.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByDatesResult } from '../../../ledger/types.js';
import { sortEntityRecordsAndAddBalance } from '../../helpers/yearly-ledger-report.helper.js';

/** A balance smaller than this (half an agora) is a rounding remainder, not a balance. */
const ZERO_BALANCE_TOLERANCE = 0.005;

type CardRecord = Omit<SingleSidedLedgerRecord, 'counterParty' | 'balance'> & {
  counterParty?: IGetAllFinancialEntitiesResult;
};

interface Card {
  entity: IGetAllFinancialEntitiesResult;
  openingBalance: FinancialAmount;
  records: CardRecord[];
}

type Slot = 'debit1' | 'debit2' | 'credit1' | 'credit2';

export const yearlyLedgerReport: ResolverFn<
  ResolversTypes['YearlyLedgerReport'],
  ResolversParentTypes['Query'],
  GraphQLModules.Context,
  RequireFields<QueryYearlyLedgerReportArgs, 'year'>
> = async (_, { year }, { injector }) => {
  const { ownerId, defaultLocalCurrency } = await injector
    .get(AdminContextProvider)
    .getVerifiedAdminContext();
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

  const financialEntitiesMap = new Map(financialEntities.map(entity => [entity.id, entity]));
  const getEntity = (id: string): IGetAllFinancialEntitiesResult => {
    const entity = financialEntitiesMap.get(id);
    if (!entity) {
      throw new Error(`Financial entity ${id} not found`);
    }
    return entity;
  };

  const cards = new Map<string, Card>();
  const cardOf = (entity: IGetAllFinancialEntitiesResult, openingBalance = 0): Card => {
    let card = cards.get(entity.id);
    if (!card) {
      card = {
        entity,
        openingBalance: formatFinancialAmount(openingBalance, defaultLocalCurrency),
        records: [],
      };
      cards.set(entity.id, card);
    }
    return card;
  };

  // Every account with an opening balance gets a card, with or without movements in the year,
  // so that the openings of all the cards add up to zero.
  for (const { entity_id, sum } of openingBalances) {
    const balance = Number(sum ?? '0');
    if (entity_id && Math.abs(balance) >= ZERO_BALANCE_TOLERANCE) {
      cardOf(getEntity(entity_id), balance);
    }
  }

  for (const record of ledgerRecords) {
    assertRecordShape(record);

    const debit1 = record.debit_entity1 ? getEntity(record.debit_entity1) : undefined;
    const credit1 = record.credit_entity1 ? getEntity(record.credit_entity1) : undefined;

    const addMovement = (
      entityId: string | null,
      slot: Slot,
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
};

function assertRecordShape(record: IGetLedgerRecordsByDatesResult): void {
  const imbalance = Math.abs(
    Number(record.credit_local_amount1 ?? '0') +
      Number(record.credit_local_amount2 ?? '0') -
      Number(record.debit_local_amount1 ?? '0') -
      Number(record.debit_local_amount2 ?? '0'),
  );
  if (imbalance > ZERO_BALANCE_TOLERANCE) {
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
