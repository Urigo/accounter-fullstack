import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IGetBankFeedAccountsQuery,
  IGetBankFeedTransactionsParams,
  IGetBankFeedTransactionsQuery,
} from '../types.js';

/** Each bank account of the business, once per currency it has transactions in */
const getBankFeedAccounts = sql<IGetBankFeedAccountsQuery>`
  SELECT
    fa.id AS "financial_account_id!",
    fa.account_number AS "account_number!",
    fa.account_name,
    ba.bank_number,
    ba.branch_number,
    t.currency::TEXT AS "currency!",
    MAX(t.created_at) AS "last_imported_at!"
  FROM accounter_schema.financial_accounts fa
  JOIN accounter_schema.transactions t ON t.account_id = fa.id
  LEFT JOIN accounter_schema.financial_bank_accounts ba ON ba.id = fa.id
  WHERE fa.owner = $ownerId
    AND fa.type = 'BANK_ACCOUNT'
  GROUP BY fa.id, fa.account_number, fa.account_name, ba.bank_number, ba.branch_number, t.currency
  ORDER BY fa.account_number, t.currency;`;

/** One account's transactions in one currency, by the date they happened, oldest first */
const getBankFeedTransactions = sql<IGetBankFeedTransactionsQuery>`
  SELECT
    t.id,
    t.event_date,
    t.amount,
    t.is_fee,
    t.source_description,
    t.source_reference,
    fe.name AS counterparty_name
  FROM accounter_schema.transactions t
  LEFT JOIN accounter_schema.financial_entities fe ON fe.id = t.business_id
  WHERE t.owner_id = $ownerId
    AND t.account_id = $accountId
    AND t.currency = $currency
    AND t.event_date >= $fromDate ::DATE
    AND t.event_date <= $toDate ::DATE
  ORDER BY t.event_date, t.id;`;

/** Reads for the NetSuite bank feed plug-in. Read-only, through RLS like every other read */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class NetSuiteBankFeedProvider {
  constructor(private db: TenantAwareDBClient) {}

  public getAccounts(ownerId: string) {
    return getBankFeedAccounts.run({ ownerId }, this.db);
  }

  public getTransactions(params: IGetBankFeedTransactionsParams) {
    return getBankFeedTransactions.run(params, this.db);
  }
}
