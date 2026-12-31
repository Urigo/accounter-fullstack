import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  ownTransferCounterparty,
  ownTransferMatches,
  resolveOwnTransfers,
  type ChargeTransferMatch,
  type OwnTransfer,
} from '../helpers/own-transfer.helper.js';
import type { IGetOwnTransferCandidatesQuery } from '../types.js';

/**
 * Payoneer withdrawals, each with the bank deposits that could be the same money arriving:
 *
 * - in the same currency, on another account of the owner, from a day before the withdrawal (time
 *   zones) to a week after it
 * - of the withdrawn amount, or up to 50 less: the banks on the way take their fee out of it
 * - naming the owner as the sender. Banks cut the name short, so its first 10 letters are enough.
 *   A customer who happens to pay a similar amount that week is told apart by this.
 *
 * The counts say how many transactions, fees aside, each side's charge holds. `deposit_charge_fees`
 * is what the fees on the deposit's charge add up to, in the deposit's currency.
 */
const getOwnTransferCandidates = sql<IGetOwnTransferCandidatesQuery>`
  SELECT
    w.owner_id,
    w.id AS withdrawal_id,
    w.charge_id AS withdrawal_charge_id,
    w.business_id AS withdrawal_business_id,
    w.source_origin AS withdrawal_origin,
    w.source_reference AS withdrawal_reference,
    w.source_description AS withdrawal_description,
    w.event_date AS withdrawal_date,
    w.amount AS withdrawal_amount,
    w.currency,
    (
      SELECT COUNT(*)::INT
      FROM accounter_schema.transactions m
      WHERE m.charge_id = w.charge_id
        AND m.is_fee IS FALSE
    ) AS "withdrawal_charge_main_transactions!",
    EXISTS (
      SELECT 1
      FROM accounter_schema.documents doc
      WHERE doc.charge_id IN (w.charge_id, d.charge_id)
    ) AS "has_documents!",
    d.id AS deposit_id,
    d.charge_id AS deposit_charge_id,
    d.business_id AS deposit_business_id,
    d.source_origin AS deposit_origin,
    d.source_description AS deposit_description,
    d.event_date AS deposit_date,
    d.amount AS deposit_amount,
    (
      SELECT COALESCE(- SUM(m.amount), 0)
      FROM accounter_schema.transactions m
      WHERE m.charge_id = d.charge_id
        AND m.is_fee IS TRUE
        AND m.currency = d.currency
    ) AS "deposit_charge_fees!",
    (
      SELECT COUNT(*)::INT
      FROM accounter_schema.transactions m
      WHERE m.charge_id = d.charge_id
        AND m.is_fee IS FALSE
    ) AS "deposit_charge_main_transactions!"
  FROM accounter_schema.transactions w
  JOIN accounter_schema.financial_entities o ON o.id = w.owner_id
  JOIN accounter_schema.transactions d
    ON d.owner_id = w.owner_id
    AND d.account_id <> w.account_id
    AND d.currency = w.currency
    AND d.is_fee IS FALSE
    AND d.amount > 0
    AND d.amount BETWEEN - w.amount - 50 AND - w.amount
    AND d.event_date BETWEEN w.event_date - 1 AND w.event_date + 7
    AND LENGTH(TRIM(o.name)) >= 3
    AND POSITION(LOWER(LEFT(TRIM(o.name), 10)) IN LOWER(COALESCE(d.source_description, ''))) > 0
  WHERE w.owner_id = ANY ($ownerIds!)
    AND w.source_origin = 'PAYONEER'
    AND w.is_fee IS FALSE
    AND w.amount < 0
  ORDER BY w.event_date, w.id, d.id;
`;

/**
 * Transfers between two accounts of the owner, such as a Payoneer balance withdrawn to the bank.
 * Each side comes in from its own source, as a charge of its own.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class OwnTransfersProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchTransfersByOwnerIds(ownerIds: readonly string[]) {
    const [candidates, { financialAccounts }] = await Promise.all([
      getOwnTransferCandidates.run({ ownerIds: [...ownerIds] }, this.db),
      this.adminContextProvider.getVerifiedAdminContext(),
    ]);
    const businessIdByOrigin = {
      PAYONEER: financialAccounts.payoneerBusinessId,
      POALIM: financialAccounts.poalimBusinessId,
      BANK_DISCOUNT: financialAccounts.discountBusinessId,
      OTSAR_HAHAYAL: financialAccounts.otsarHahayalBusinessId,
    };
    return filterByKeys(ownerIds, candidates, candidate => candidate.owner_id).map(
      ownerCandidates => resolveOwnTransfers(ownerCandidates, businessIdByOrigin),
    );
  }

  // Not cached: a mutation that merges the two sides and reads them back must see them merged.
  private transfersByOwnerIdLoader = new DataLoader(
    (ownerIds: readonly string[]) => this.batchTransfersByOwnerIds(ownerIds),
    { cache: false },
  );

  /** The counterparty of a transaction that is one side of a transfer, or null. */
  public async suggestCounterparty(transaction: {
    id: string;
    owner_id: string;
    amount: string;
    source_origin: string;
  }): Promise<string | null> {
    // Withdrawals leave Payoneer and deposits reach a bank: nothing else can be a side
    const isWithdrawal = Number(transaction.amount) < 0;
    if (isWithdrawal !== (transaction.source_origin === 'PAYONEER')) {
      return null;
    }
    return ownTransferCounterparty(
      transaction.id,
      await this.transfersByOwnerIdLoader.load(transaction.owner_id),
    );
  }

  /** Every pair of an owner's transactions that could be a transfer between two accounts. */
  public async getTransfers(ownerId: string): Promise<OwnTransfer[]> {
    return this.transfersByOwnerIdLoader.load(ownerId);
  }

  /** For each charge, the charges that could hold the other side of its transfer. */
  public async getMatchesByChargeIds(
    ownerId: string,
    chargeIds: readonly string[],
  ): Promise<Map<string, ChargeTransferMatch[]>> {
    const transfers = await this.transfersByOwnerIdLoader.load(ownerId);
    return new Map(chargeIds.map(chargeId => [chargeId, ownTransferMatches(chargeId, transfers)]));
  }
}
