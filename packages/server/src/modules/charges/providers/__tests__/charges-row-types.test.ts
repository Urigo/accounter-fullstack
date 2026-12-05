import { describe, expectTypeOf, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type {
  accountant_status,
  charge_type,
  currency,
  IGetChargesByFiltersResult,
  IGetChargesByIdsResult,
  IGetChargesByTransactionIdsResult,
} from '../../types.js';
import type { ChargeRequiredWrapper } from '../charges.provider.js';

/**
 * The row types are inferred from the MikroORM entities and the Kysely queries now. These pin them
 * to the shapes pgtyped generated from the same SQL, which the rest of the server is written
 * against, so a change to a query that changes a row type fails `typecheck` here first.
 */

type PgtypedChargeRow = {
  accountant_status: accountant_status;
  created_at: Date;
  documents_optional_flag: boolean;
  id: string;
  invoice_payment_currency_diff: boolean | null;
  is_property: boolean;
  optional_vat: boolean;
  owner_id: string;
  tax_category_id: string | null;
  type: charge_type | null;
  updated_at: Date;
  user_description: string | null;
};

type PgtypedChargesByFiltersRow = {
  abs_event_amount: string | null;
  account_array: string[] | null;
  accountant_status: accountant_status;
  business_array: string[] | null;
  business_id: string;
  business_trip_id: string | null;
  can_settle_with_receipt: boolean | null;
  created_at: Date;
  documents_accountancy_currencies: string[] | null;
  documents_count: string | null;
  documents_currency: currency | null;
  documents_event_amount: number | null;
  documents_invoice_amount: number | null;
  documents_invoice_vat_amount: number | null;
  documents_max_date: TimelessDateString | null;
  documents_min_date: TimelessDateString | null;
  documents_optional_flag: boolean;
  documents_proforma_amount: number | null;
  documents_proforma_currencies: string[] | null;
  documents_receipt_amount: number | null;
  documents_receipt_vat_amount: number | null;
  documents_vat_amount: number | null;
  event_amount: string | null;
  id: string;
  invalid_documents: boolean | null;
  invalid_transactions: boolean | null;
  invoice_payment_currency_diff: boolean | null;
  invoices_count: string | null;
  is_property: boolean;
  ledger_count: string | null;
  ledger_financial_entities: string[] | null;
  ledger_max_invoice_date: TimelessDateString | null;
  ledger_max_value_date: TimelessDateString | null;
  ledger_min_invoice_date: TimelessDateString | null;
  ledger_min_value_date: TimelessDateString | null;
  main_business_array: string[] | null;
  missing_counterparty_documents: boolean | null;
  missing_counterparty_transactions: boolean | null;
  missing_info: string[] | null;
  no_invoices_required: boolean | null;
  open_docs_flag: boolean | null;
  optional_vat: boolean;
  owner_id: string;
  receipts_count: string | null;
  securities_executions_max_date: TimelessDateString | null;
  securities_executions_min_date: TimelessDateString | null;
  tags: string[] | null;
  tax_category_id: string | null;
  total_count: string | null;
  transactions_count: string | null;
  transactions_currency: currency | null;
  transactions_event_amount: string | null;
  transactions_fee_excluded_amount: string | null;
  transactions_fee_excluded_currencies: string[] | null;
  transactions_max_debit_date: TimelessDateString | null;
  transactions_max_debit_timestamp: Date | null;
  transactions_max_event_date: TimelessDateString | null;
  transactions_min_debit_date: TimelessDateString | null;
  transactions_min_debit_timestamp: Date | null;
  transactions_min_event_date: TimelessDateString | null;
  type: charge_type | null;
  updated_at: Date;
  user_description: string | null;
  years_of_relevance: TimelessDateString[] | null;
};

describe('charges row types', () => {
  it('a charge row is the shape pgtyped generated', () => {
    expectTypeOf<IGetChargesByIdsResult>().toEqualTypeOf<PgtypedChargeRow>();
    expectTypeOf<IGetChargesByTransactionIdsResult>().toEqualTypeOf<
      PgtypedChargeRow & { transaction_id: string }
    >();
  });

  it('a charges-list row is the shape pgtyped generated', () => {
    expectTypeOf<IGetChargesByFiltersResult>().toEqualTypeOf<
      ChargeRequiredWrapper<PgtypedChargesByFiltersRow>
    >();
  });
});
