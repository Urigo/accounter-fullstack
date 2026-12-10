import type { HapoalimSecuritiesInfo } from '@accounter/modern-poalim-scraper';
import type {
  PoalimSecurityBalanceInput,
  PoalimSecurityBalancesAccountInput,
} from './gql/index.js';

type BankAccount = { bankNumber: number; branchNumber: number; accountNumber: number };

/**
 * The account's holdings snapshot to upload, or why there is none. `snapshot` null means nothing
 * is sent for the account, and `warning` says why: the server reads an account's list as complete,
 * so a missing or partial list would zero holdings the account still has.
 */
export type SecurityBalancesSnapshot =
  | { snapshot: PoalimSecurityBalancesAccountInput; warning?: undefined }
  | { snapshot: null; warning: string };

const numberOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const integerOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) ? value : null;

const stringOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/**
 * Maps `getSecuritiesInfo`'s `View.Account` onto one `uploadPoalimSecurityBalances` item.
 *
 * - `View.Account` null (the holdings could not be read) or absent: no snapshot. An empty list
 *   would tell the server the account sold everything.
 * - An empty `Balance` list: an empty snapshot, the account holds nothing.
 * - A holding without readable units: no snapshot for the account. Leaving that one holding out
 *   would zero it.
 *
 * The fields other than the key and the units are read as sent when they have the type the server
 * takes, and are null otherwise: the scraper's core schema checks only some of them.
 */
export function poalimSecurityBalancesSnapshot(
  data: HapoalimSecuritiesInfo | null | undefined,
  bankAccount: BankAccount,
  scrapedAt: Date,
): SecurityBalancesSnapshot {
  const notUploaded = (why: string): SecurityBalancesSnapshot => ({
    snapshot: null,
    warning: `Holdings snapshot NOT uploaded for account ${bankAccount.branchNumber}-${bankAccount.accountNumber}: ${why}`,
  });

  if (!data) {
    return notUploaded('the securities info could not be read');
  }
  const account = data.View.Account;
  if (account === undefined) {
    return notUploaded('the bank sent no holdings (View.Account is missing)');
  }
  if (account === null) {
    return notUploaded('the holdings could not be read (see the Securities warning)');
  }

  const balances: PoalimSecurityBalanceInput[] = [];
  for (const [index, row] of account.AccountPosition.Balance.entries()) {
    const fields = row as Record<string, unknown>;
    const units = numberOrNull(row.OnlineNV);
    if (units === null) {
      return notUploaded(`holding ${index + 1} has no readable units (OnlineNV)`);
    }
    balances.push({
      securityKey: row.EquityNumber,
      units,
      morningUnits: numberOrNull(fields['MorningNV']),
      lastRate: numberOrNull(fields['LastRate']),
      baseRate: numberOrNull(fields['BaseRate']),
      value: numberOrNull(row.OnlineVL),
      valueIls: numberOrNull(row.OnlineNisVL),
      averagePrice: numberOrNull(fields['AveragePrice']),
      averagePriceValue: numberOrNull(fields['AveragePriceVL']),
      currencyCode: stringOrNull(row.CurrencyCode),
      source: stringOrNull(fields['Source']),
      subAccount: stringOrNull(fields['SubAccount']),
      delayInMin: integerOrNull(fields['DelayInMin']),
    });
  }

  return {
    snapshot: {
      bankNumber: bankAccount.bankNumber,
      branchNumber: bankAccount.branchNumber,
      accountNumber: bankAccount.accountNumber,
      scrapedAt: scrapedAt.toISOString(),
      balances,
    },
  };
}
