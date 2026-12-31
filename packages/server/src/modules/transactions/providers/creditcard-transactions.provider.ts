import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { filterByKeys, findByKeys } from '../../../shared/helpers/batch-results.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IGetCreditCardTransactionsByChargeIdsQuery,
  IValidateCreditCardTransactionsAmountByChargeIdsQuery,
} from '../types.js';

const getCreditCardTransactionsByChargeIds = sql<IGetCreditCardTransactionsByChargeIdsQuery>`
  SELECT t.*
  FROM accounter_schema.transactions origin_transaction
    left join lateral (SELECT t.*,
        origin_transaction.id        as origin_transaction_id,
        origin_transaction.charge_id as origin_charge_id,
        a.type,
        a.account_number,
        a.account_name
      FROM accounter_schema.transactions t
      left join accounter_schema.financial_accounts a
        on a.id = t.account_id) t
      on (t.account_number = origin_transaction.source_reference
         OR (t.account_name IS NOT NULL AND t.account_name <> '' AND origin_transaction.source_description LIKE '%' || t.account_name || '%'))
         and t.type = 'CREDIT_CARD'
        and t.currency = origin_transaction.currency
        and COALESCE(t.debit_date_override, t.debit_date) = COALESCE(origin_transaction.debit_date_override, origin_transaction.debit_date)
  WHERE origin_transaction.charge_id in $$chargeIds;`;

const validateCreditCardTransactionsAmountByChargeIds = sql<IValidateCreditCardTransactionsAmountByChargeIdsQuery>`
  SELECT origin_transaction.charge_id           as origin_charge_id,
    (sum(t.amount) = origin_transaction.amount) as is_amount_match
  FROM accounter_schema.transactions origin_transaction
    left join lateral (SELECT t.*,
        a.type,
        a.account_number,
        a.account_name
      FROM accounter_schema.transactions t
      left join accounter_schema.financial_accounts a
        on a.id = t.account_id
    ) t
      on (t.account_number = origin_transaction.source_reference
         OR (t.account_name IS NOT NULL AND t.account_name <> '' AND origin_transaction.source_description LIKE '%' || t.account_name || '%'))
        and t.type = 'CREDIT_CARD'
        and t.currency = origin_transaction.currency
        and COALESCE(t.debit_date_override, t.debit_date) = COALESCE(origin_transaction.debit_date_override, origin_transaction.debit_date)
WHERE origin_transaction.charge_id in $$chargeIds
group by (origin_transaction.charge_id, origin_transaction.amount)`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class CreditCardTransactionsProvider {
  constructor(private db: TenantAwareDBClient) {}

  private async batchCreditCardTransactionsByChargeIds(ids: readonly string[]) {
    const transactions = await getCreditCardTransactionsByChargeIds.run(
      {
        chargeIds: ids,
      },
      this.db,
    );
    return filterByKeys(ids, transactions, transaction => transaction.origin_charge_id);
  }

  public getCreditCardTransactionsByChargeIdLoader = new DataLoader(
    (keys: readonly string[]) => this.batchCreditCardTransactionsByChargeIds(keys),
    { cache: false },
  );

  private async batchValidateCreditCardTransactionsAmountByChargeIds(ids: readonly string[]) {
    const validations = await validateCreditCardTransactionsAmountByChargeIds.run(
      {
        chargeIds: ids,
      },
      this.db,
    );
    return findByKeys(ids, validations, validation => validation.origin_charge_id).map(
      validation => validation?.is_amount_match,
    );
  }

  public validateCreditCardTransactionsAmountByChargeIdLoader = new DataLoader(
    (keys: readonly string[]) => this.batchValidateCreditCardTransactionsAmountByChargeIds(keys),
    { cache: false },
  );
}
