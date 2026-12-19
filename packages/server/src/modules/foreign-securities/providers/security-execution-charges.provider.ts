import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { SecurityPaymentType, SecurityTradeType } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import {
  CANCELLED_EXECUTION_FLAG,
  paymentTypeToRaw,
  tradeTypeToRaw,
} from '../helpers/security-execution-enums.helper.js';
import type {
  IGetChargeIdsByExecutionIdsQuery,
  IGetExecutionIdsByChargeIdsQuery,
  IGetUnlinkedDistributionsQuery,
  IInsertChargeSecurityExecutionQuery,
  IReplaceChargeSecurityExecutionsChargeIdQuery,
} from '../types.js';

/**
 * `accounter_schema.charges_securities_executions`: the executions a charge books directly,
 * because they have no cash leg for the usual transaction pairing to find (see the migration that
 * creates the table). The executions themselves are read through `ForeignSecuritiesProvider`,
 * which owns the execution column list; this provider owns the link.
 */

const getExecutionIdsByChargeIds = sql<IGetExecutionIdsByChargeIdsQuery>`
  SELECT execution_id, charge_id
  FROM accounter_schema.charges_securities_executions
  WHERE charge_id = ANY($chargeIds!);`;

const getChargeIdsByExecutionIds = sql<IGetChargeIdsByExecutionIdsQuery>`
  SELECT execution_id, charge_id
  FROM accounter_schema.charges_securities_executions
  WHERE execution_id = ANY($executionIds!);`;

const replaceChargeSecurityExecutionsChargeId = sql<IReplaceChargeSecurityExecutionsChargeIdQuery>`
  UPDATE accounter_schema.charges_securities_executions
  SET charge_id = $assertChargeID
  WHERE charge_id = $replaceChargeID
  RETURNING execution_id, charge_id;`;

/**
 * The owner's live distributions that have no row in the link table yet — neither linked to a
 * charge nor dismissed. `owner_id` is filtered explicitly: reads follow the request's whole
 * business scope, and the charges are created for one owner.
 *
 * Left alone:
 * - executions on or before the ledger lock, by the earlier of the trade date (the entry's invoice
 *   date) and the value date — a charge with no transactions is never considered locked, so a new
 *   one there would book into a closed period;
 * - distributions the bank later cancelled. A cancellation is a row of its own, paired with the
 *   latest same-size live distribution of the same security and account at or before it — the rule
 *   `findDistributionCancellation` in the ledger helper applies too.
 */
const getUnlinkedDistributions = sql<IGetUnlinkedDistributionsQuery>`
  SELECT t.id, t.symbol, t.eng_name, t.security, t.nv
  FROM accounter_schema.poalim_securities_transactions t
  LEFT JOIN accounter_schema.charges_securities_executions l
    ON l.execution_id = t.id
  WHERE l.execution_id IS NULL
    AND t.owner_id = $ownerId!
    AND t.trade_type = $tradeType!
    AND t.payment_type = $paymentType!
    AND t.is_cancel_transaction IS DISTINCT FROM $cancelledFlag!
    AND ($ledgerLock::DATE IS NULL OR LEAST(t.trade_date, COALESCE(t.value_date, t.trade_date)) > $ledgerLock::DATE)
    AND NOT EXISTS (
      SELECT 1
      FROM accounter_schema.poalim_securities_transactions c
      WHERE c.owner_id = t.owner_id
        AND c.bank_number = t.bank_number
        AND c.branch_number = t.branch_number
        AND c.account_number = t.account_number
        AND c.security = t.security
        AND c.trade_type = t.trade_type
        AND c.payment_type IS NOT DISTINCT FROM t.payment_type
        AND c.is_cancel_transaction = $cancelledFlag!
        AND abs(c.nv) = abs(t.nv)
        AND c.trade_date >= t.trade_date
        AND NOT EXISTS (
          SELECT 1
          FROM accounter_schema.poalim_securities_transactions o
          WHERE o.owner_id = t.owner_id
            AND o.bank_number = t.bank_number
            AND o.branch_number = t.branch_number
            AND o.account_number = t.account_number
            AND o.security = t.security
            AND o.trade_type = t.trade_type
            AND o.payment_type IS NOT DISTINCT FROM t.payment_type
            AND o.is_cancel_transaction IS DISTINCT FROM $cancelledFlag!
            AND abs(o.nv) = abs(t.nv)
            AND (o.trade_date, o.id) > (t.trade_date, t.id)
            AND o.trade_date <= c.trade_date
        )
    )
  ORDER BY t.trade_date, t.id;`;

const insertChargeSecurityExecution = sql<IInsertChargeSecurityExecutionQuery>`
  INSERT INTO accounter_schema.charges_securities_executions (execution_id, charge_id, owner_id)
  VALUES ($executionId!, $chargeId!, $ownerId!)
  ON CONFLICT (execution_id) DO NOTHING
  RETURNING execution_id;`;

/** Thrown to roll back a charge whose execution another run linked first */
class AlreadyLinkedError extends Error {}

function distributionChargeDescription(execution: {
  symbol: string | null;
  eng_name: string | null;
  security: string;
}): string {
  const name = execution.symbol?.trim() || execution.eng_name?.trim() || execution.security;
  return `Stock distribution: ${name}`;
}

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class SecurityExecutionChargesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private chargesProvider: ChargesProvider,
  ) {}

  private async batchExecutionIdsByChargeIds(chargeIds: readonly string[]): Promise<string[][]> {
    const rows = await getExecutionIdsByChargeIds.run(
      { chargeIds: [...new Set(chargeIds)] },
      this.db,
    );
    const byChargeId = new Map<string, string[]>();
    for (const { charge_id, execution_id } of rows) {
      if (!charge_id) {
        continue;
      }
      const executionIds = byChargeId.get(charge_id);
      if (executionIds) {
        executionIds.push(execution_id);
      } else {
        byChargeId.set(charge_id, [execution_id]);
      }
    }
    return chargeIds.map(chargeId => byChargeId.get(chargeId) ?? []);
  }

  /** The ids of the executions each charge books directly — empty for an ordinary charge */
  public linkedExecutionIdsByChargeIdLoader = new DataLoader((chargeIds: readonly string[]) =>
    this.batchExecutionIdsByChargeIds(chargeIds),
  );

  private async batchChargeIdsByExecutionIds(
    executionIds: readonly string[],
  ): Promise<(string | null)[]> {
    const rows = await getChargeIdsByExecutionIds.run(
      { executionIds: [...new Set(executionIds)] },
      this.db,
    );
    const chargeIdByExecutionId = new Map(rows.map(row => [row.execution_id, row.charge_id]));
    return executionIds.map(executionId => chargeIdByExecutionId.get(executionId) ?? null);
  }

  /** The charge that books each execution directly, or null when none does */
  public chargeIdByExecutionIdLoader = new DataLoader((executionIds: readonly string[]) =>
    this.batchChargeIdsByExecutionIds(executionIds),
  );

  /** Moves every link of one charge to another — the merge counterpart of the other content tables */
  public async replaceChargeId(
    params: { replaceChargeID: string; assertChargeID: string },
    client?: PoolClient,
  ) {
    const moved = await replaceChargeSecurityExecutionsChargeId.run(params, client ?? this.db);
    this.linkedExecutionIdsByChargeIdLoader.clear(params.replaceChargeID);
    this.linkedExecutionIdsByChargeIdLoader.clear(params.assertChargeID);
    for (const { execution_id } of moved) {
      this.chargeIdByExecutionIdLoader.clear(execution_id);
    }
    return moved;
  }

  /**
   * Creates a charge for each of the owner's stock distributions paid as a dividend in kind that
   * no charge books yet, and links the two. The charge is what the distribution's income entry is
   * generated in — it has no cash transaction to be found through.
   *
   * Only dividends in kind: they are income at the value of the shares received. A bonus issue or
   * a split of the same company is not, and moves the cost of the existing holding instead — none
   * has been seen yet, so they are deliberately left unlinked until one is.
   *
   * Owner-wide rather than per upload, so a distribution ingested before this existed is picked
   * up by the next upload too. Each charge and its link are written together: when another run
   * linked the execution first, the charge is rolled back rather than left empty (the scraper
   * cannot delete charges).
   *
   * A failure on one distribution is logged and the rest still get their charges; the next upload
   * retries it. Returns the ids of the charges created.
   */
  public async ensureDistributionCharges(
    ownerId: string,
    ledgerLock: TimelessDateString | null,
  ): Promise<string[]> {
    const distributions = await getUnlinkedDistributions.run(
      {
        ownerId,
        tradeType: tradeTypeToRaw[SecurityTradeType.StockDistribution],
        paymentType: paymentTypeToRaw[SecurityPaymentType.DividendInKind],
        cancelledFlag: CANCELLED_EXECUTION_FLAG,
        ledgerLock,
      },
      this.db,
    );

    const chargeIds: string[] = [];
    try {
      for (const distribution of distributions) {
        let createdChargeId: string | undefined;
        try {
          const chargeId = await this.db.transaction(async client => {
            const charge = await this.chargesProvider.generateCharge(
              {
                ownerId,
                type: 'FOREIGN_SECURITIES',
                userDescription: distributionChargeDescription(distribution),
              },
              client,
            );
            if (!charge?.id) {
              throw new Error(
                `Failed to create a charge for securities execution ${distribution.id}`,
              );
            }
            createdChargeId = charge.id;
            const [link] = await insertChargeSecurityExecution.run(
              { executionId: distribution.id, chargeId: charge.id, ownerId },
              client,
            );
            if (!link) {
              throw new AlreadyLinkedError();
            }
            return charge.id;
          });
          chargeIds.push(chargeId);
        } catch (e) {
          // the charge was rolled back, but `generateCharge` had already cached it
          if (createdChargeId) {
            await this.chargesProvider.invalidateCharge(createdChargeId);
          }
          // one failed distribution must not keep the others from their charges; the next upload
          // retries it
          if (!(e instanceof AlreadyLinkedError)) {
            console.error(
              `Failed to create a charge for stock distribution ${distribution.id}:`,
              e,
            );
          }
        }
      }
    } finally {
      this.linkedExecutionIdsByChargeIdLoader.clearAll();
      this.chargeIdByExecutionIdLoader.clearAll();
    }
    return chargeIds;
  }
}
