import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { MissingChargeInfo } from '../../../shared/enums.js';
import { todayTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import { addMonthsToTimelessDate, minTimelessDate } from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  detectRecurringSchedule,
  RECURRING_HISTORY_MONTHS,
  type RecurringChargeInput,
  type RecurringSchedule,
} from '../helpers/recurring-charges.helper.js';
import type {
  IGetCounterpartyExpenseHistoryQuery,
  IGetCounterpartyExpenseHistoryResult,
  MissingRecurringChargeProto,
} from '../types.js';
import { ChargesProvider } from './charges.provider.js';

/**
 * What each business paid or was billed since a day: one row per charge and counterparty, ordered
 * by owner, counterparty and day.
 *
 * - `paid`: the charges with money out to the counterparty, fees aside. The day is that of the
 *   first such transaction, and the amount is what they add up to in the currency most was paid in.
 * - `billed`: the charges that have no transaction yet and an invoice or receipt the counterparty
 *   issued to the owner, by the day of the document. These are the `unpaid` rows.
 * - `imported`: the day of the newest import into each account. `imported_until` is that day for
 *   the account the charge was last paid from, and NULL for an unpaid row.
 *
 * Only common charges are read (stored as such, or with no stored type), and never a counterparty
 * the admin context names: the banks, card companies, exchanges, tax authorities and payroll
 * batches of the owner are not vendors. Row level security limits it to the businesses the request
 * reads, like every other query.
 */
const getCounterpartyExpenseHistory = sql<IGetCounterpartyExpenseHistoryQuery>`
  WITH
  paid AS (
    SELECT DISTINCT ON (g.charge_id, g.business_id) g.*
    FROM (
      SELECT
        t.charge_id,
        t.business_id,
        t.currency::TEXT AS currency,
        min(t.event_date) AS charge_date,
        -sum(t.amount) AS amount,
        (array_agg(t.account_id ORDER BY t.event_date DESC, t.id))[1] AS account_id
      FROM accounter_schema.transactions t
      WHERE t.is_fee IS NOT TRUE
        AND t.business_id IS NOT NULL
        AND t.event_date >= $fromDate!
      GROUP BY t.charge_id, t.business_id, t.currency
      HAVING sum(t.amount) < 0
    ) g
    ORDER BY g.charge_id, g.business_id, g.amount DESC
  ),
  billed AS (
    SELECT DISTINCT ON (g.charge_id, g.business_id) g.*
    FROM (
      SELECT
        d.charge_id,
        d.creditor_id AS business_id,
        d.currency_code::TEXT AS currency,
        min(d.date) AS charge_date,
        sum(abs(d.total_amount::NUMERIC)) AS amount
      FROM accounter_schema.documents d
      JOIN accounter_schema.charges c ON c.id = d.charge_id AND c.owner_id = d.debtor_id
      WHERE d.type IN ('INVOICE', 'INVOICE_RECEIPT', 'RECEIPT')
        AND d.creditor_id IS NOT NULL
        AND d.currency_code IS NOT NULL
        AND d.total_amount IS NOT NULL
        AND d.date >= $fromDate!
        AND d.charge_id NOT IN (SELECT charge_id FROM accounter_schema.transactions)
      GROUP BY d.charge_id, d.creditor_id, d.currency_code
    ) g
    ORDER BY g.charge_id, g.business_id, g.amount DESC
  ),
  imported AS (
    SELECT account_id, max(created_at)::DATE AS imported_until
    FROM accounter_schema.transactions
    GROUP BY account_id
  )
  SELECT
    r.charge_id AS "charge_id!",
    c.owner_id AS "owner_id!",
    r.business_id AS "business_id!",
    r.currency AS "currency!",
    r.charge_date AS "charge_date!",
    r.amount::DOUBLE PRECISION AS "amount!",
    r.unpaid AS "unpaid!",
    i.imported_until,
    r.charge_id IN (
      SELECT charge_id FROM accounter_schema.documents
      WHERE charge_id IS NOT NULL
        AND type IN ('INVOICE', 'INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_INVOICE')
    ) AS "has_document!"
  FROM (
    SELECT charge_id, business_id, currency, charge_date, amount, account_id, FALSE AS unpaid
    FROM paid
    UNION ALL
    SELECT charge_id, business_id, currency, charge_date, amount, NULL::UUID, TRUE
    FROM billed
  ) r
  JOIN accounter_schema.charges c ON c.id = r.charge_id
  LEFT JOIN accounter_schema.businesses_admin ac ON ac.id = c.owner_id
  LEFT JOIN imported i ON i.account_id = r.account_id
  WHERE (c.type IS NULL OR c.type = 'COMMON')
    AND r.business_id <> c.owner_id
    AND r.business_id <> ALL (array_remove(ARRAY[
      ac.vat_business_id,
      ac.tax_business_id,
      ac.social_security_business_id,
      ac.tax_deductions_business_id,
      ac.dividend_withholding_tax_business_id,
      ac.batched_employees_business_id,
      ac.batched_funds_business_id,
      ac.bank_deposit_business_id,
      ac.poalim_business_id,
      ac.discount_business_id,
      ac.otsar_hahayal_business_id,
      ac.isracard_business_id,
      ac.amex_business_id,
      ac.cal_business_id,
      ac.otsar_hahayal_credit_card_business_id,
      ac.swift_business_id,
      ac.payoneer_business_id,
      ac.etana_business_id,
      ac.kraken_business_id,
      ac.etherscan_business_id
    ], NULL))
  ORDER BY c.owner_id, r.business_id, r.charge_date, r.charge_id;`;

type HistoryCharge = RecurringChargeInput & { hasDocument: boolean };

type Counterparty = {
  ownerId: string;
  counterpartyId: string;
  charges: HistoryCharge[];
  /** The day the account this counterparty was last paid from has been imported up to */
  importedUntil: TimelessDateString | null;
};

function groupByCounterparty(rows: IGetCounterpartyExpenseHistoryResult[]): Counterparty[] {
  const counterparties = new Map<string, Counterparty>();
  for (const row of rows) {
    const counterparty = counterparties.getOrInsertComputed(
      `${row.owner_id}:${row.business_id}`,
      () => ({
        ownerId: row.owner_id,
        counterpartyId: row.business_id,
        charges: [],
        importedUntil: null,
      }),
    );
    counterparty.charges.push({
      id: row.charge_id,
      date: row.charge_date as TimelessDateString,
      amount: row.amount,
      currency: row.currency,
      // until the charge validation is asked, a charge with no document counts as missing one
      missingDocument: !row.has_document,
      unpaid: row.unpaid,
      hasDocument: row.has_document,
    });
    // rows come ordered by day, so the last paid row of a counterparty is its latest payment
    if (!row.unpaid) {
      counterparty.importedUntil = row.imported_until as TimelessDateString | null;
    }
  }
  return [...counterparties.values()];
}

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class RecurringChargesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private chargesProvider: ChargesProvider,
  ) {}

  /**
   * The expense history the recurring rule reads: every charge and counterparty with money out, or
   * with an invoice that waits for its payment, as far back as the rule can look from `today`.
   */
  public getCounterpartyExpenseHistory(today: TimelessDateString) {
    return getCounterpartyExpenseHistory.run(
      { fromDate: addMonthsToTimelessDate(today, -RECURRING_HISTORY_MONTHS) },
      this.db,
    );
  }

  /**
   * The expected periods of recurring counterparties that have no charge, or whose charge has no
   * document, by the rule of `detectRecurringSchedule`. Ordered by expected date, latest first.
   *
   * Two queries: the expense history, then the charge validation
   * (`accounter_schema.charges_missing_info`) for the few charges that decide a `NO_DOCUMENT`. The
   * history tells that a charge has no document, and only the validation knows whether it needs
   * one: a counterparty that requires no invoices, or a charge marked as needing no documents,
   * is not missing anything.
   *
   * Each counterparty is judged as of the day its account was last imported, or today when that is
   * earlier: a payment cannot be missing on days the account has no data for.
   */
  public async getMissingRecurringCharges(
    today: TimelessDateString = todayTimelessDate(),
  ): Promise<MissingRecurringChargeProto[]> {
    const counterparties = groupByCounterparty(await this.getCounterpartyExpenseHistory(today));

    // Whether a counterparty is recurring does not depend on documents, so this first pass settles
    // it, and leaves only the periods it reports as NO_DOCUMENT to confirm.
    const recurring: Array<
      Counterparty & { asOf: TimelessDateString; schedule: RecurringSchedule }
    > = [];
    for (const counterparty of counterparties) {
      const asOf = minTimelessDate(today, counterparty.importedUntil) ?? today;
      const schedule = detectRecurringSchedule(counterparty.charges, asOf);
      if (schedule) {
        recurring.push({ ...counterparty, asOf, schedule });
      }
    }

    const toConfirm = recurring
      .filter(({ schedule }) => schedule.missing.some(({ kind }) => kind === 'NO_DOCUMENT'))
      .flatMap(({ charges }) => charges.filter(charge => !charge.hasDocument));
    const missingInfo = await this.chargesProvider.getMissingInfoByChargeIdLoader.loadMany(
      toConfirm.map(charge => charge.id),
    );
    for (const [index, charge] of toConfirm.entries()) {
      const info = missingInfo[index];
      charge.missingDocument =
        !(info instanceof Error) && info.includes(MissingChargeInfo.Documents);
    }

    return recurring
      .flatMap(({ ownerId, counterpartyId, charges, asOf, schedule }) => {
        const confirmed = schedule.missing.some(({ kind }) => kind === 'NO_DOCUMENT')
          ? detectRecurringSchedule(charges, asOf)
          : schedule;
        return (confirmed?.missing ?? []).map(({ kind, expectedDate, lastCharge }) => ({
          id: `${ownerId}:${counterpartyId}:${expectedDate}`,
          ownerId,
          counterpartyId,
          cadence: schedule.cadence,
          kind,
          expectedDate,
          usualAmount: schedule.usualAmount,
          currency: schedule.currency,
          lastChargeId: lastCharge.id,
        }));
      })
      .sort(
        (a, b) =>
          b.expectedDate.localeCompare(a.expectedDate) ||
          a.counterpartyId.localeCompare(b.counterpartyId),
      );
  }
}
