import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type { IGetSwiftStatusesByTransactionIdsQuery } from '../__generated__/poalim-swift-status.types.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';

/**
 * The bank's status of the SWIFT transfer a transaction came from. Bank Hapoalim's SWIFT trigger
 * books a transfer's fee as a transaction of the transfer's charge, so that transaction leads to
 * the transfer and its status.
 */
const getSwiftStatusesByTransactionIds = sql<IGetSwiftStatusesByTransactionIdsQuery>`
  SELECT t.id AS "transaction_id!", s.swift_status_code, s.swift_status_desc
  FROM accounter_schema.transactions t
  JOIN accounter_schema.transactions_raw_list rl ON rl.id = t.source_id
  JOIN accounter_schema.poalim_swift_account_transactions s ON s.id = rl.poalim_swift_id
  WHERE t.id = ANY($transactionIds!::UUID[]);`;

export type SwiftTransferState =
  'PENDING' | 'AWAITING_FOREIGN_BANK' | 'DONE' | 'CANCELLED' | 'UNKNOWN';

const STATES: Record<string, SwiftTransferState> = {
  '0W': 'PENDING',
  '0B': 'AWAITING_FOREIGN_BANK',
  '0Y': 'DONE',
  '1C': 'CANCELLED',
};

/** The state a bank status code stands for. */
export function swiftTransferState(code: string | null): SwiftTransferState {
  return (code && STATES[code]) || 'UNKNOWN';
}

export type SwiftTransferStatus = {
  state: SwiftTransferState;
  code: string | null;
  description: string | null;
};

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class PoalimSwiftStatusProvider {
  constructor(private db: TenantAwareDBClient) {}

  private async batchByTransactionIds(
    transactionIds: readonly string[],
  ): Promise<(SwiftTransferStatus | null)[]> {
    const rows = await getSwiftStatusesByTransactionIds.run(
      { transactionIds: [...new Set(transactionIds)] },
      this.db,
    );
    const byId = new Map(rows.map(row => [row.transaction_id, row]));
    return transactionIds.map(id => {
      const row = byId.get(id);
      if (!row) return null;
      return {
        state: swiftTransferState(row.swift_status_code),
        code: row.swift_status_code,
        description: row.swift_status_desc,
      };
    });
  }

  /** The SWIFT status of the transfer a transaction came from; null when it came from none. */
  public getByTransactionIdLoader = new DataLoader((transactionIds: readonly string[]) =>
    this.batchByTransactionIds(transactionIds),
  );
}
