import type { Injector } from 'graphql-modules';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import { payrollMonthOfTransactions } from './charge-payroll.helper.js';
import { nextMonth, type YearMonth } from './month.helper.js';

/** The last day of `month`, as YYYY-MM-DD. */
function lastDayOf(month: YearMonth): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const day = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, '0')}`;
}

/**
 * The salary charges that pay `month`: the charges its salary records are on, or, while it has
 * none, the salary charges whose payments date them to it (paid in the month after, as
 * `payrollMonthOfTransactions` reads them).
 */
export async function salaryChargesOfMonth(
  injector: Injector,
  ownerId: string,
  month: YearMonth,
): Promise<IGetChargesByIdsResult[]> {
  const charges = injector.get(ChargesProvider);
  const records = await injector
    .get(SalariesProvider)
    .getSalaryRecordsByMonthLoader.load({ ownerId, month });
  let chargeIds = [
    ...new Set(records.map(record => record.charge_id).filter((id): id is string => !!id)),
  ];

  if (!chargeIds.length) {
    const candidates = await charges.getChargesByFilters({
      ownerIds: [ownerId],
      type: 'PAYROLL',
      fromAnyDate: `${month}-01`,
      toAnyDate: lastDayOf(nextMonth(month)),
    });
    const transactions = injector.get(TransactionsProvider);
    const months = await Promise.all(
      candidates.map(async candidate =>
        payrollMonthOfTransactions(
          await transactions.transactionsByChargeIDLoader.load(candidate.id),
        ),
      ),
    );
    chargeIds = candidates.filter((_, index) => months[index] === month).map(({ id }) => id);
  }

  const rows = await Promise.all(chargeIds.map(id => charges.getChargeByIdLoader.load(id)));
  return rows.filter((row): row is IGetChargesByIdsResult => !!row && row.owner_id === ownerId);
}
