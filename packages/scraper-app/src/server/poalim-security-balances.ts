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

/** `identity`: text, never null. */
type FieldKind = 'number' | 'integer' | 'string' | 'identity';

const KIND_NAMES: Record<FieldKind, string> = {
  number: 'a number',
  integer: 'an integer',
  string: 'text',
  identity: 'text',
};

/** Whether a field's value can be sent: of its type, or null where the field may be null. */
const isKind = (value: unknown, kind: FieldKind): boolean => {
  switch (kind) {
    case 'identity':
      return typeof value === 'string';
    case 'string':
      return value === null || typeof value === 'string';
    case 'integer':
      return value === null || (typeof value === 'number' && Number.isInteger(value));
    case 'number':
      return value === null || (typeof value === 'number' && Number.isFinite(value));
  }
};

const FORMAT_CHANGED =
  "The bank changed its holdings format; this account's holdings will not upload until the scraper app is updated.";

/**
 * The bank's holding fields stored on the server, apart from the key and the units, with the input
 * field each goes to. The server writes every one of them over the day's earlier scrape, so each
 * must be sent as the bank sent it: a value of its type, or an explicit null. `SubAccount` is
 * part of the holding's identity (with the key), so it must be text: a null would store the holding
 * a second time, as a different one, and zero the first.
 */
const STORED_FIELDS = [
  ['MorningNV', 'morningUnits', 'number'],
  ['LastRate', 'lastRate', 'number'],
  ['BaseRate', 'baseRate', 'number'],
  ['OnlineVL', 'value', 'number'],
  ['OnlineNisVL', 'valueIls', 'number'],
  ['AveragePrice', 'averagePrice', 'number'],
  ['AveragePriceVL', 'averagePriceValue', 'number'],
  ['CurrencyCode', 'currencyCode', 'string'],
  ['Source', 'source', 'string'],
  ['SubAccount', 'subAccount', 'identity'],
  ['DelayInMin', 'delayInMin', 'integer'],
] as const satisfies ReadonlyArray<readonly [string, keyof PoalimSecurityBalanceInput, FieldKind]>;

/**
 * Maps `getSecuritiesInfo`'s `View.Account` onto one `uploadPoalimSecurityBalances` item.
 *
 * - `View.Account` null (the holdings could not be read) or absent: no snapshot. An empty list
 *   would tell the server the account sold everything.
 * - An empty `Balance` list: an empty snapshot, the account holds nothing.
 * - A holding without readable units: no snapshot for the account. Leaving that one holding out
 *   would zero it.
 * - A stored field missing from a holding, or of another type (the bank renamed or changed it):
 *   no snapshot for the account. Sending null would overwrite the value of the day's earlier scrape,
 *   and leaving that one holding out would zero it. An explicit null is sent as null: the bank
 *   saying it has none. `SubAccount`, which identifies the holding with its key, must be text.
 *
 * The warnings name the field and the holding's place in the list, never its key or figures.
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
    if (typeof row.OnlineNV !== 'number' || !Number.isFinite(row.OnlineNV)) {
      return notUploaded(`holding ${index + 1} has no readable units (OnlineNV)`);
    }
    const balance: PoalimSecurityBalanceInput = {
      securityKey: row.EquityNumber,
      units: row.OnlineNV,
    };
    for (const [field, input, kind] of STORED_FIELDS) {
      if (!(field in fields)) {
        return notUploaded(`holding ${index + 1} has no ${field} field. ${FORMAT_CHANGED}`);
      }
      const value = fields[field];
      if (!isKind(value, kind)) {
        return notUploaded(
          `holding ${index + 1} has an unreadable ${field} (not ${KIND_NAMES[kind]}). ${FORMAT_CHANGED}`,
        );
      }
      (balance as Record<string, unknown>)[input] = value;
    }
    balances.push(balance);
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
