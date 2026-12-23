import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import {
  Currency,
  SecurityPaymentType,
  SecurityTradeType,
  SecurityTransactionType,
} from '../../../shared/enums.js';
import { utcDateToTimelessDate } from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { FinancialAccountsProvider } from '../../financial-accounts/providers/financial-accounts.provider.js';
import { TaxCategoriesProvider } from '../../financial-entities/providers/tax-categories.provider.js';
import { MiscExpensesProvider } from '../../misc-expenses/providers/misc-expenses.provider.js';
import {
  calculateFifoCostBasis,
  classifyUnitRemoval,
} from '../helpers/security-cost-basis.helper.js';
import { costBasisProblem } from '../helpers/security-disposal.helper.js';
import {
  CANCELLED_EXECUTION_FLAG,
  currencyOfSecurityLabel,
  paymentTypeToRaw,
  tradeTypeToRaw,
  transactionTypeToRaw,
} from '../helpers/security-execution-enums.helper.js';
import {
  providerSeriesExchangeSource,
  resolveSeriesExchanges,
} from '../helpers/security-series-exchange.helper.js';
import type {
  IGetChargeIdsByExecutionIdsQuery,
  IGetExecutionIdsByChargeIdsQuery,
  IGetUnlinkedCashlessRemovalsQuery,
  IGetUnlinkedDistributionsQuery,
  IInsertChargeSecurityExecutionQuery,
  IReplaceChargeSecurityExecutionsChargeIdQuery,
  SecurityExecutionRow,
} from '../types.js';
import { ForeignSecuritiesProvider } from './foreign-securities.provider.js';
import { SecurityBusinessesProvider } from './security-businesses.provider.js';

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

/**
 * The owner's live cash-less expirations that have no row in the link table yet: transfers out
 * filed under corporate actions with payment type expiration, whose net values are all zero or
 * missing (`isCashlessUnitExpiration`), after the ledger lock as for distributions. Whether the
 * units really left the owner is decided from the history (`classifyUnitRemoval`), not here.
 */
const getUnlinkedCashlessRemovals = sql<IGetUnlinkedCashlessRemovalsQuery>`
  SELECT t.id, t.symbol, t.eng_name, t.security
  FROM accounter_schema.poalim_securities_transactions t
  LEFT JOIN accounter_schema.charges_securities_executions l
    ON l.execution_id = t.id
  WHERE l.execution_id IS NULL
    AND t.owner_id = $ownerId!
    AND t.trade_type = $tradeType!
    AND t.transaction_type = $transactionType!
    AND t.payment_type = $paymentType!
    AND t.is_cancel_transaction IS DISTINCT FROM $cancelledFlag!
    AND COALESCE(t.net_value_trade_currency, 0) = 0
    AND COALESCE(t.net_value_settlement_currency, 0) = 0
    AND COALESCE(t.net_value_nis, 0) = 0
    AND ($ledgerLock::DATE IS NULL OR LEAST(t.trade_date, COALESCE(t.value_date, t.trade_date)) > $ledgerLock::DATE)
  ORDER BY t.trade_date, t.id;`;

const insertChargeSecurityExecution = sql<IInsertChargeSecurityExecutionQuery>`
  INSERT INTO accounter_schema.charges_securities_executions (execution_id, charge_id, owner_id)
  VALUES ($executionId!, $chargeId!, $ownerId!)
  ON CONFLICT (execution_id) DO NOTHING
  RETURNING execution_id;`;

/** Thrown to roll back a charge whose execution another run linked first */
class AlreadyLinkedError extends Error {}

type NamedExecution = {
  id: string;
  symbol: string | null;
  eng_name: string | null;
  security: string;
};

function securityNameOf(execution: NamedExecution): string {
  return execution.symbol?.trim() || execution.eng_name?.trim() || execution.security;
}

/** The misc expense a charge is created with, before it has an id */
type LinkedChargeMiscExpense = {
  creditorId: string;
  debtorId: string;
  amount: string;
  currency: Currency;
  description: string;
  invoiceDate: TimelessDateString;
  valueDate: TimelessDateString;
};

type LinkedChargeInput = {
  executionId: string;
  description: string;
  miscExpense?: LinkedChargeMiscExpense;
};

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class SecurityExecutionChargesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private chargesProvider: ChargesProvider,
    private foreignSecuritiesProvider: ForeignSecuritiesProvider,
    private securityBusinessesProvider: SecurityBusinessesProvider,
    private miscExpensesProvider: MiscExpensesProvider,
    private adminContextProvider: AdminContextProvider,
    private financialAccountsProvider: FinancialAccountsProvider,
    private taxCategoriesProvider: TaxCategoriesProvider,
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

    return this.createLinkedCharges(
      ownerId,
      distributions.map(distribution => ({
        executionId: distribution.id,
        description: `Stock distribution: ${securityNameOf(distribution)}`,
      })),
      'stock distribution',
    );
  }

  /**
   * Creates a charge for each of the owner's cash-less unit removals that no charge books yet, and
   * links the two: units the bank took out of a holding with no cash, such as a cancelled fraction
   * of a fund's units (`isCashlessUnitExpiration`). With no cash leg, no transaction would bring it
   * into a charge.
   *
   * The charge books the units' FIFO cost through a misc expense of its own
   * (`cashlessRemovalMiscExpense`): from the securities account they were held under to foreign
   * securities fees, in the trade currency, dated on the execution. A misc expense rather than an
   * entry the ledger builds, so the cost is a record of the charge that the accountant can see and
   * correct. When the cost or an account is not known, the charge is created without one, and its
   * ledger says why.
   *
   * Only a removal whose units left the owner gets one (`classifyUnitRemoval`): a cancelled one, a
   * reverse split or a move to another of the owner's accounts is not a removal at all. One that
   * a transfer in may still pair with is left for a later upload, once `asOf` is past the pairing
   * window. Idempotent, owner-wide and failure-tolerant like `ensureDistributionCharges`.
   */
  public async ensureCashlessRemovalCharges(
    ownerId: string,
    ledgerLock: TimelessDateString | null,
    asOf: TimelessDateString = utcDateToTimelessDate(new Date()),
  ): Promise<string[]> {
    const candidates = await getUnlinkedCashlessRemovals.run(
      {
        ownerId,
        tradeType: tradeTypeToRaw[SecurityTradeType.TransferOut],
        transactionType: transactionTypeToRaw[SecurityTransactionType.PaymentsAndCorporateActions],
        paymentType: paymentTypeToRaw[SecurityPaymentType.Expiration],
        cancelledFlag: CANCELLED_EXECUTION_FLAG,
        ledgerLock,
      },
      this.db,
    );

    const removals: LinkedChargeInput[] = [];
    for (const candidate of candidates) {
      try {
        const history = await this.foreignSecuritiesProvider.getSecurityOwnerHistory(
          candidate,
          ownerId,
        );
        const removal = history.find(execution => execution.id === candidate.id);
        // no security business for its key yet: the next upload retries it
        if (!removal || classifyUnitRemoval(history, removal, asOf) !== 'LEFT_OWNER') {
          continue;
        }
        const miscExpense = await this.cashlessRemovalMiscExpense(
          ownerId,
          removal,
          history,
          securityNameOf(candidate),
        );
        if (typeof miscExpense === 'string') {
          console.warn(
            `The unit removal ${candidate.id} gets a charge with no misc expense: ${miscExpense}`,
          );
        }
        removals.push({
          executionId: candidate.id,
          description: `Units removed without cash: ${securityNameOf(candidate)}`,
          miscExpense: typeof miscExpense === 'string' ? undefined : miscExpense,
        });
      } catch (e) {
        console.error(`Failed to classify the unit removal ${candidate.id}:`, e);
      }
    }

    return this.createLinkedCharges(ownerId, removals, 'cash-less unit removal');
  }

  /**
   * The misc expense that books a removal's FIFO cost: debit foreign securities fees, credit the
   * securities account's tax category in the trade currency (its non-tradable one for a security
   * marked so), at the cost in the trade currency, invoiced on the trade date and valued (and so
   * priced, by the misc-expense ledger) on the value date. Why not, when it cannot be worked out.
   */
  private async cashlessRemovalMiscExpense(
    ownerId: string,
    removal: SecurityExecutionRow,
    history: readonly SecurityExecutionRow[],
    securityName: string,
  ): Promise<LinkedChargeMiscExpense | string> {
    const currency = currencyOfSecurityLabel(removal.trade_currency);
    if (!currency) {
      return 'its execution reports no trade currency';
    }
    // units that came from a fund series exchange carry the old series' lots
    const seriesExchanges = await resolveSeriesExchanges(
      history,
      currency,
      providerSeriesExchangeSource(this.foreignSecuritiesProvider, ownerId),
    );
    const costBasis = calculateFifoCostBasis(history, removal, currency, seriesExchanges);
    const problem = costBasisProblem(removal, costBasis);
    if (problem) {
      return problem;
    }

    const {
      foreignSecurities: { taxCategories },
    } = await this.adminContextProvider.getVerifiedAdminContext();
    const feesTaxCategoryId = taxCategories.FOREIGN_SECURITIES_FEES;
    if (!feesTaxCategoryId) {
      return 'no foreign securities fees tax category is set up';
    }

    const securitiesAccount = (
      await this.financialAccountsProvider.getFinancialAccountsByOwnerIdLoader.load(ownerId)
    ).find(account => account.type === 'FOREIGN_SECURITIES');
    if (!securitiesAccount) {
      return 'the owner has no foreign securities account';
    }
    const [accountTaxCategory, security] = await Promise.all([
      this.taxCategoriesProvider.taxCategoryByFinancialAccountIdsAndCurrenciesLoader.load({
        financialAccountId: securitiesAccount.id,
        currency,
      }),
      this.securityBusinessesProvider.getSecurityBusinessOfExecution(ownerId, removal),
    ]);
    const nonTradable = security?.is_tradable === false;
    const securitiesTaxCategoryId = nonTradable
      ? accountTaxCategory?.non_tradable_tax_category_id
      : accountTaxCategory?.id;
    if (!securitiesTaxCategoryId) {
      return `the foreign securities account has no ${nonTradable ? 'non-tradable ' : ''}tax category for ${currency}`;
    }

    return {
      creditorId: securitiesTaxCategoryId,
      debtorId: feesTaxCategoryId,
      amount: costBasis.costForeign.toFixed(2),
      currency,
      description: `Units removed without cash: ${costBasis.redeemedUnits} × ${securityName}`,
      invoiceDate: removal.trade_date,
      valueDate: removal.value_date ?? removal.trade_date,
    };
  }

  /**
   * A foreign-securities charge for each execution, linked to it, with its misc expense if it has
   * one. Each charge and its link are
   * written together: when another run linked the execution first, the charge is rolled back
   * rather than left empty (the scraper cannot delete charges). A failure on one execution is
   * logged and the rest still get their charges; the next upload retries it. Returns the ids of
   * the charges created.
   */
  private async createLinkedCharges(
    ownerId: string,
    executions: readonly LinkedChargeInput[],
    kind: string,
  ): Promise<string[]> {
    const chargeIds: string[] = [];
    try {
      for (const { executionId, description, miscExpense } of executions) {
        let createdChargeId: string | undefined;
        try {
          const chargeId = await this.db.transaction(async client => {
            const charge = await this.chargesProvider.generateCharge(
              { ownerId, type: 'FOREIGN_SECURITIES', userDescription: description },
              client,
            );
            if (!charge?.id) {
              throw new Error(`Failed to create a charge for securities execution ${executionId}`);
            }
            createdChargeId = charge.id;
            const [link] = await insertChargeSecurityExecution.run(
              { executionId, chargeId: charge.id, ownerId },
              client,
            );
            if (!link) {
              throw new AlreadyLinkedError();
            }
            if (miscExpense) {
              await this.miscExpensesProvider.insertExpenses(
                { miscExpenses: [{ ...miscExpense, chargeId: charge.id, ownerId }] },
                client,
              );
            }
            return charge.id;
          });
          chargeIds.push(chargeId);
        } catch (e) {
          // the charge was rolled back, but `generateCharge` had already cached it
          if (createdChargeId) {
            await this.chargesProvider.invalidateCharge(createdChargeId);
          }
          // one failed execution must not keep the others from their charges; the next upload
          // retries it
          if (!(e instanceof AlreadyLinkedError)) {
            console.error(`Failed to create a charge for ${kind} ${executionId}:`, e);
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
