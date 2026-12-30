import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { filterByKeys, findByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteFinancialAccountParams,
  IDeleteFinancialAccountQuery,
  IGetAccountBalancesAtDatesQuery,
  IGetAllFinancialAccountsQuery,
  IGetAllFinancialAccountsResult,
  IGetFinancialAccountsByAccountIDsQuery,
  IGetFinancialAccountsByAccountNumbersQuery,
  IGetFinancialAccountsByOwnerIdsQuery,
  IGetLastImportedAtByAccountIdsQuery,
  IInsertFinancialAccountsParams,
  IInsertFinancialAccountsQuery,
  IUpdateFinancialAccountParams,
  IUpdateFinancialAccountQuery,
} from '../types.js';

const getFinancialAccountsByOwnerIds = sql<IGetFinancialAccountsByOwnerIdsQuery>`
    SELECT id, account_number, account_name, private_business, owner, type
    FROM accounter_schema.financial_accounts
    WHERE owner IN $$ownerIds;`;

const getFinancialAccountsByAccountNumbers = sql<IGetFinancialAccountsByAccountNumbersQuery>`
SELECT id, account_number, account_name, private_business, owner, type
FROM accounter_schema.financial_accounts
WHERE account_number IN $$accountNumbers;`;

const getFinancialAccountsByAccountIDs = sql<IGetFinancialAccountsByAccountIDsQuery>`
SELECT id, account_number, account_name, private_business, owner, type
FROM accounter_schema.financial_accounts
WHERE id IN $$accountIDs;`;

const getAllFinancialAccounts = sql<IGetAllFinancialAccountsQuery>`
    SELECT id, account_number, account_name, private_business, owner, type
    FROM accounter_schema.financial_accounts;`;

/**
 * The newest insertion time of each account's transactions. Read through RLS like every other
 * transactions query, so an account outside the request's scope gets nothing.
 */
const getLastImportedAtByAccountIds = sql<IGetLastImportedAtByAccountIdsQuery>`
    SELECT account_id AS "account_id!", MAX(created_at) AS "last_imported_at!"
    FROM accounter_schema.transactions
    WHERE account_id IN $$accountIds
    GROUP BY account_id;`;

const updateFinancialAccount = sql<IUpdateFinancialAccountQuery>`
      UPDATE accounter_schema.financial_accounts
      SET
      account_number = COALESCE(
        $accountNumber,
        account_number
      ),
      account_name = COALESCE(
        $name,
        account_name
      ),
      private_business = COALESCE(
        $privateBusiness,
        private_business
      ),
      owner = COALESCE(
        $ownerId,
        owner
      ),
      type = COALESCE(
        $type,
        type
      )
      WHERE
        id = $financialAccountId
      RETURNING *;
    `;

const insertFinancialAccounts = sql<IInsertFinancialAccountsQuery>`
      INSERT INTO accounter_schema.financial_accounts (
        account_number, account_name, private_business, owner, type, owner_id
      )
      VALUES $$bankAccounts(
        accountNumber!, name, privateBusiness, ownerId!, type!, ownerId
      )
      RETURNING *;`;

const deleteFinancialAccount = sql<IDeleteFinancialAccountQuery>`
        DELETE FROM accounter_schema.financial_accounts
        WHERE id = $financialAccountId
        RETURNING id;
      `;

/**
 * The newest balance each bank reported on or before each of the given days, per (account,
 * currency). A day before an account's first reported balance has no row for it.
 *
 * `transactions.current_balance` cannot be read on its own: the column is NOT
 * NULL, so every ingestion trigger that has no balance to store writes `0`
 * (Poalim SWIFT fees and deposits, Otsar Hahayal foreign-currency rows the bank
 * left blank, every card source). A real zero and "the bank said nothing" look
 * the same there.
 *
 * So this is an allowlist. `observations` has one branch per source that does
 * report a balance, reading it from that source's own raw table with that
 * source's own rule for which rows carry one and how they are ordered within a
 * day. A transaction no branch covers is never a balance.
 *
 * - Poalim ILS: every row; `serial_number` orders the day.
 * - Poalim foreign currency: every row; `event_number` orders the day.
 * - Discount: rows with `balance_after_operation`; `operation_order` orders the
 *   day. It is the position the bank's API gives the row in the day's list and
 *   the balance moves with it. `operation_number` is the bank's reference for
 *   the movement, is 0/NULL for many rows and does not follow posting order.
 * - Otsar Hahayal ILS: only the row the bank marks `last_transaction_of_day`,
 *   whose `closing_balance` is the day's closing balance. A day scraped before
 *   the bank marked its last row contributes nothing, so the previous day's
 *   closing balance is reported, dated as such.
 * - Otsar Hahayal foreign currency: only rows whose `balance` the bank filled
 *   in. The statement carries no ordering, so two such rows on one day fall
 *   through to insertion time.
 * - Payoneer: rows with `balance`, which Payoneer states after its fee; the time of the activity
 *   orders the day. The fee transaction shares the raw row, so either one carries that balance.
 *
 * `spans` then says from which day until which day each day's closing balance stood, so many days
 * are answered by one pass over the balances.
 *
 * The join back to `transactions` supplies the account, the owner and RLS.
 * The raw tables are under RLS themselves and read through the request's
 * scope, as `transactions` does, so every business in scope keeps its balances.
 *
 * A new source that reports balances is a new branch here.
 */
const getAccountBalancesAtDates = sql<IGetAccountBalancesAtDatesQuery>`
  WITH observations AS (
    SELECT rl.id AS source_id, 'POALIM_ILS' AS source, src.current_balance::NUMERIC AS balance, src.serial_number::BIGINT AS day_sequence
    FROM accounter_schema.poalim_ils_account_transactions src
    JOIN accounter_schema.transactions_raw_list rl ON rl.poalim_ils_id = src.id
    UNION ALL
    SELECT rl.id, 'POALIM_FOREIGN', src.current_balance::NUMERIC, src.event_number::BIGINT
    FROM accounter_schema.poalim_foreign_account_transactions src
    JOIN accounter_schema.transactions_raw_list rl ON rl.poalim_foreign_id = src.id
    UNION ALL
    SELECT rl.id, 'BANK_DISCOUNT', src.balance_after_operation::NUMERIC, src.operation_order::BIGINT
    FROM accounter_schema.bank_discount_transactions src
    JOIN accounter_schema.transactions_raw_list rl ON rl.bank_discount_id = src.id
    WHERE src.balance_after_operation IS NOT NULL
    UNION ALL
    SELECT rl.id, 'OTSAR_HAHAYAL_ILS', src.closing_balance::NUMERIC, NULL::BIGINT
    FROM accounter_schema.otsar_hahayal_ils_account_transactions src
    JOIN accounter_schema.transactions_raw_list rl ON rl.otsar_hahayal_ils_id = src.id
    WHERE src.last_transaction_of_day
    UNION ALL
    SELECT rl.id, 'OTSAR_HAHAYAL_FOREIGN', src.balance::NUMERIC, NULL::BIGINT
    FROM accounter_schema.otsar_hahayal_foreign_account_transactions src
    JOIN accounter_schema.transactions_raw_list rl ON rl.otsar_hahayal_foreign_id = src.id
    WHERE src.balance IS NOT NULL
    UNION ALL
    SELECT rl.id, 'PAYONEER', src.balance::NUMERIC, (EXTRACT(EPOCH FROM src.activity_date) * 1000)::BIGINT
    FROM accounter_schema.payoneer_transactions src
    JOIN accounter_schema.transactions_raw_list rl ON rl.payoneer_id = src.id
    WHERE src.balance IS NOT NULL
  ),
  closings AS (
    SELECT DISTINCT ON (t.account_id, t.currency, t.event_date)
      t.id AS transaction_id,
      t.account_id,
      t.owner_id,
      t.currency,
      o.balance,
      o.source,
      t.event_date,
      t.debit_date
    FROM observations o
    JOIN accounter_schema.transactions t ON t.source_id = o.source_id
    JOIN accounter_schema.financial_accounts fa ON fa.id = t.account_id
    WHERE fa.type = 'BANK_ACCOUNT'
      AND ($accountIds::UUID[] IS NULL OR t.account_id = ANY($accountIds::UUID[]))
      AND ($ownerIds::UUID[] IS NULL OR t.owner_id = ANY($ownerIds::UUID[]))
    ORDER BY
      t.account_id,
      t.currency,
      t.event_date,
      o.day_sequence DESC NULLS LAST,
      t.created_at DESC,
      t.id DESC
  ),
  spans AS (
    SELECT
      closings.*,
      LEAD(event_date) OVER (PARTITION BY account_id, currency ORDER BY event_date) AS next_event_date
    FROM closings
  )
  SELECT
    days.as_of::TEXT AS "as_of!",
    s.transaction_id,
    s.account_id,
    s.owner_id,
    s.currency::TEXT AS currency,
    s.balance AS "balance!",
    s.source AS "source!",
    s.event_date,
    s.debit_date
  FROM unnest($asOfDates!::TEXT[]::DATE[]) AS days (as_of)
  JOIN spans s
    ON s.event_date <= days.as_of
    AND (s.next_event_date IS NULL OR s.next_event_date > days.as_of)
  ORDER BY days.as_of, s.account_id, s.currency;`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class FinancialAccountsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchFinancialAccountsByOwnerIds(ownerIds: readonly string[]) {
    const accounts = await getFinancialAccountsByOwnerIds.run(
      {
        ownerIds,
      },
      this.db,
    );
    return filterByKeys(ownerIds, accounts, charge => charge.owner);
  }

  public getFinancialAccountsByOwnerIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchFinancialAccountsByOwnerIds(keys),
  );

  private async batchFinancialAccountsByAccountNumbers(accountNumbers: readonly string[]) {
    const accounts = await getFinancialAccountsByAccountNumbers.run(
      {
        accountNumbers,
      },
      this.db,
    );
    return findByKeys(accountNumbers, accounts, charge => charge.account_number);
  }

  public getFinancialAccountByAccountNumberLoader = new DataLoader((keys: readonly string[]) =>
    this.batchFinancialAccountsByAccountNumbers(keys),
  );

  private async batchFinancialAccountsByAccountIDs(accountIDs: readonly string[]) {
    const accounts = await getFinancialAccountsByAccountIDs.run(
      {
        accountIDs,
      },
      this.db,
    );
    return findByKeys(accountIDs, accounts, account => account.id);
  }

  public getFinancialAccountByAccountIDLoader = new DataLoader((keys: readonly string[]) =>
    this.batchFinancialAccountsByAccountIDs(keys),
  );

  private async batchLastImportedAtByAccountIds(accountIds: readonly string[]) {
    const rows = await getLastImportedAtByAccountIds.run({ accountIds }, this.db);
    const byAccount = new Map(rows.map(row => [row.account_id, row.last_imported_at]));
    return accountIds.map(id => byAccount.get(id) ?? null);
  }

  /** When the newest transaction of an account was imported; null for an account with none. */
  public getLastImportedAtByAccountIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchLastImportedAtByAccountIds(keys),
  );

  private allFinancialAccountsCache: Promise<IGetAllFinancialAccountsResult[]> | null = null;
  public getAllFinancialAccounts() {
    if (this.allFinancialAccountsCache) {
      return this.allFinancialAccountsCache;
    }
    const result = getAllFinancialAccounts.run(undefined, this.db).then(accounts => {
      accounts.map(account => {
        this.getFinancialAccountByAccountIDLoader.prime(account.id, account);
        this.getFinancialAccountByAccountNumberLoader.prime(account.account_number, account);
      });
      return accounts;
    });
    this.allFinancialAccountsCache = result;
    return result;
  }

  /** The balances that stood at the end of each day of `asOfDates`; `as_of` names the day. */
  public async getAccountBalancesAtDates(params: {
    accountIds?: readonly string[] | null;
    /** Owning businesses to restrict to; defense in depth on top of RLS. */
    ownerIds?: readonly string[] | null;
    asOfDates: readonly string[];
  }) {
    return getAccountBalancesAtDates.run(
      {
        // An empty list means no filter, as a missing one does.
        accountIds: params.accountIds?.length ? [...params.accountIds] : null,
        ownerIds: params.ownerIds?.length ? [...params.ownerIds] : null,
        asOfDates: [...params.asOfDates],
      },
      this.db,
    );
  }

  /** The newest balances, or the ones that stood at the end of `asOfDate`. */
  public async getLatestAccountBalances({
    asOfDate,
    ...params
  }: {
    accountIds?: readonly string[] | null;
    ownerIds?: readonly string[] | null;
    asOfDate?: string | null;
  }) {
    return this.getAccountBalancesAtDates({ ...params, asOfDates: [asOfDate ?? 'infinity'] });
  }

  public async updateFinancialAccount(params: IUpdateFinancialAccountParams) {
    const updatedAccounts = await updateFinancialAccount.run(params, this.db);
    const updatedAccount = updatedAccounts[0];
    if (updatedAccount) {
      this.invalidateById(updatedAccount.id);
    }
    return updatedAccount;
  }

  public async deleteFinancialAccount(params: IDeleteFinancialAccountParams) {
    if (params.financialAccountId) {
      this.invalidateById(params.financialAccountId);
    }
    return deleteFinancialAccount.run(params, this.db);
  }

  public async insertFinancialAccounts(
    params: IInsertFinancialAccountsParams,
    client?: PoolClient,
  ) {
    this.allFinancialAccountsCache = null;
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const bankAccountsWithOwnerId = params.bankAccounts.map(account =>
      reassureOwnerIdExists(account, ownerId),
    );
    return insertFinancialAccounts.run(
      { bankAccounts: bankAccountsWithOwnerId },
      client ?? this.db,
    );
  }

  public invalidateById(financialAccountId: string) {
    this.getFinancialAccountByAccountIDLoader.clear(financialAccountId);
    this.getFinancialAccountsByOwnerIdLoader.clearAll();
    this.getFinancialAccountByAccountNumberLoader.clearAll();
    this.allFinancialAccountsCache = null;
  }

  public clearCache() {
    this.getFinancialAccountsByOwnerIdLoader.clearAll();
    this.getFinancialAccountByAccountNumberLoader.clearAll();
    this.getFinancialAccountByAccountIDLoader.clearAll();
    this.allFinancialAccountsCache = null;
  }
}
