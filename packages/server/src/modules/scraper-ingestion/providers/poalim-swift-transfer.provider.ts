import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type {
  IGetSwiftTransfersByTransactionIdsQuery,
  IGetSwiftTransfersByTransactionIdsResult,
} from '../__generated__/poalim-swift-transfer.types.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';

/**
 * The SWIFT message of the transfer a transaction came from, as the scraper stored it. Reached
 * through the transaction, so only a caller who can read the transaction gets it.
 */
const getSwiftTransfersByTransactionIds = sql<IGetSwiftTransfersByTransactionIdsQuery>`
  SELECT
    t.id AS "transaction_id!",
    s.charge_party_name,
    s.order_customer_name,
    s.swift_senders_reference_20,
    s.swift_bank_operation_code_23b,
    s.swift_instruction_code_23e,
    s.swift_value_date_currency_amount_32a,
    s.swift_currency_instructed_amount_33b,
    s.swift_exchange_rate_36,
    s.swift_ordering_customer_50k,
    s.swift_ordering_institution_52a,
    s.swift_ordering_institution_52d,
    s.swift_senders_correspondent_53a,
    s.swift_receivers_correspondent_54a,
    s.swift_account_with_institution_57,
    s.swift_beneficiary_customer_59,
    s.swift_remittance_information_70,
    s.swift_details_of_charges_71a,
    s.swift_senders_charges_71f,
    s.swift_senders_to_receiver_information_72,
    s.swift_regulatory_reporting_77b
  FROM accounter_schema.transactions t
  JOIN accounter_schema.transactions_raw_list rl ON rl.id = t.source_id
  JOIN accounter_schema.poalim_swift_account_transactions s ON s.id = rl.poalim_swift_id
  WHERE t.id = ANY($transactionIds!::UUID[]);`;

export type SwiftTransfer = {
  partyName: string | null;
  orderingCustomerName: string | null;
  sendersReference: string | null;
  bankOperationCode: string | null;
  instructionCode: string | null;
  valueDateAndAmount: string | null;
  instructedAmount: string | null;
  exchangeRate: string | null;
  orderingCustomer: string | null;
  orderingInstitution: string | null;
  sendersCorrespondent: string | null;
  receiversCorrespondent: string | null;
  accountWithInstitution: string | null;
  beneficiaryCustomer: string | null;
  remittanceInformation: string | null;
  detailsOfCharges: string | null;
  sendersCharges: string | null;
  senderToReceiverInformation: string | null;
  regulatoryReporting: string | null;
};

/** The scraper stores a blank for a field the message does not have; older rows hold null. */
function text(value: string | null): string | null {
  return value?.trim() || null;
}

function toSwiftTransfer(row: IGetSwiftTransfersByTransactionIdsResult): SwiftTransfer {
  return {
    partyName: text(row.charge_party_name),
    orderingCustomerName: text(row.order_customer_name),
    sendersReference: text(row.swift_senders_reference_20),
    bankOperationCode: text(row.swift_bank_operation_code_23b),
    instructionCode: text(row.swift_instruction_code_23e),
    valueDateAndAmount: text(row.swift_value_date_currency_amount_32a),
    instructedAmount: text(row.swift_currency_instructed_amount_33b),
    exchangeRate: text(row.swift_exchange_rate_36),
    orderingCustomer: text(row.swift_ordering_customer_50k),
    // A message has one of the two: 52A names the bank by its code, 52D by name and address.
    orderingInstitution:
      text(row.swift_ordering_institution_52a) ?? text(row.swift_ordering_institution_52d),
    sendersCorrespondent: text(row.swift_senders_correspondent_53a),
    receiversCorrespondent: text(row.swift_receivers_correspondent_54a),
    accountWithInstitution: text(row.swift_account_with_institution_57),
    beneficiaryCustomer: text(row.swift_beneficiary_customer_59),
    remittanceInformation: text(row.swift_remittance_information_70),
    detailsOfCharges: text(row.swift_details_of_charges_71a),
    sendersCharges: text(row.swift_senders_charges_71f),
    senderToReceiverInformation: text(row.swift_senders_to_receiver_information_72),
    regulatoryReporting: text(row.swift_regulatory_reporting_77b),
  };
}

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class PoalimSwiftTransferProvider {
  constructor(private db: TenantAwareDBClient) {}

  private async batchByTransactionIds(
    transactionIds: readonly string[],
  ): Promise<(SwiftTransfer | null)[]> {
    const rows = await getSwiftTransfersByTransactionIds.run(
      { transactionIds: [...new Set(transactionIds)] },
      this.db,
    );
    const byId = new Map(rows.map(row => [row.transaction_id, row]));
    return transactionIds.map(id => {
      const row = byId.get(id);
      return row ? toSwiftTransfer(row) : null;
    });
  }

  /** The SWIFT message of the transfer a transaction came from; null when it came from none. */
  public getByTransactionIdLoader = new DataLoader((transactionIds: readonly string[]) =>
    this.batchByTransactionIds(transactionIds),
  );
}
