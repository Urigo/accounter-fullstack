import DataLoader from 'dataloader';
import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { filterByKeys, findByKeys } from '../../../shared/helpers/batch-results.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type { EmployeeExpenseStatus } from '../helpers/expense-rules.helper.js';
import type {
  IApproveEmployeeExpenseParams,
  IApproveEmployeeExpenseQuery,
  IApproveEmployeeExpensesAsManagerQuery,
  IDeleteEmployeeExpenseQuery,
  IGetBookedTripExpensesQuery,
  IGetEmployeeExpenseOfInvoiceQuery,
  IGetEmployeeExpenseOfInvoiceResult,
  IGetEmployeeExpensesQuery,
  IGetEmployeeExpensesResult,
  IInsertEmployeeExpenseParams,
  IInsertEmployeeExpenseQuery,
  ILockEmployeeExpensesQuery,
  IMarkEmployeeExpensesPaidQuery,
  IMoveEmployeeExpenseOfInvoiceQuery,
  IRejectEmployeeExpenseParams,
  IRejectEmployeeExpenseQuery,
  IReplaceChargeOfEmployeeExpensesQuery,
  IReplaceChargeOfEmployeeExpensesResult,
  IReturnEmployeeExpenseToSubmittedQuery,
  ISetTypeOfEmployeeExpenseParams,
  ISetTypeOfEmployeeExpenseQuery,
  ISubmitEmployeeExpensesQuery,
  IUpdateEmployeeExpenseParams,
  IUpdateEmployeeExpenseQuery,
} from '../types.js';

/**
 * Expenses with what the screens show about them. Every read names the owner, and an employee's own
 * read names the employee too: inside a business every member reads under the same tenant, so
 * row-level security does not separate one employee from another.
 *
 * An approved expense counts as paid, whether or not anyone marked it, when the bank transfers to the
 * employee on its charge cover all their expenses there, or when their salaries refunded what the
 * ledger of the charge owes them (within 1, as payslips are rounded); without that ledger nobody
 * knows what they are owed, so they are not paid yet. A transfer in a currency the charge owes
 * nothing in has no amount to compare: whoever put it there says what it paid. A mark that somebody
 * set can be taken off again, unlike a payment that NetSuite knows of.
 */
const getEmployeeExpenses = sql<IGetEmployeeExpensesQuery>`
  SELECT e.*,
    state.current_status AS "current_status!",
    COALESCE(e.paid_at, refund.paid_on) AS "paid_on?",
    (
      e.status = 'PAID'
      AND NOT EXISTS (
        SELECT 1
        FROM accounter_schema.netsuite_expense_documents document
        WHERE document.id = e.netsuite_document_id
          AND document.paid_at IS NOT NULL
      )
    ) AS "marked_paid!",
    fe.name AS employee_name,
    bt.name AS "trip_name?",
    m.manager_id AS "manager_id?",
    (
      EXISTS (
        SELECT 1
        FROM accounter_schema.employee_expenses same_receipt
        WHERE same_receipt.owner_id = e.owner_id
          AND same_receipt.receipt_hash = e.receipt_hash
          AND same_receipt.id <> e.id
          AND same_receipt.status <> 'REJECTED'
      )
      OR EXISTS (
        SELECT 1
        FROM accounter_schema.employee_expenses same_amount
        WHERE same_amount.employee_id = e.employee_id
          AND same_amount.date = e.date
          AND same_amount.amount = e.amount
          AND same_amount.currency = e.currency
          AND same_amount.id <> e.id
          AND same_amount.status <> 'REJECTED'
      )
    ) AS "possible_duplicate!"
  FROM accounter_schema.employee_expenses e
  JOIN accounter_schema.financial_entities fe
    ON fe.id = e.employee_id
  LEFT JOIN accounter_schema.business_trips bt
    ON bt.id = e.business_trip_id
  LEFT JOIN accounter_schema.expense_employees m
    ON m.employee_id = e.employee_id
  LEFT JOIN LATERAL (
    SELECT MIN(payment.paid_on) AS paid_on
    FROM (
      SELECT MAX(COALESCE(t.debit_date_override, t.debit_date, t.event_date)) AS paid_on
      FROM accounter_schema.transactions t
      CROSS JOIN LATERAL (
        SELECT SUM(booked.amount) AS amount
        FROM accounter_schema.employee_expenses booked
        WHERE booked.charge_id = t.charge_id
          AND booked.employee_id = t.business_id
          AND booked.currency = t.currency
          AND booked.status IN ('APPROVED', 'PAID')
      ) owed
      WHERE t.charge_id = e.charge_id
        AND t.business_id = e.employee_id
        AND (t.currency = e.currency OR owed.amount IS NULL)
      GROUP BY t.currency, owed.amount
      HAVING SUM(t.amount) < 0
        AND SUM(t.amount) + COALESCE(owed.amount, 0) <= 0.005
      UNION ALL
      SELECT MAX(sr.created_at)::DATE
      FROM accounter_schema.salary_reimbursements sr
      WHERE sr.reimbursed_charge_id = e.charge_id
        AND sr.employee_id = e.employee_id
      HAVING SUM(sr.amount) > (
        SELECT SUM(
          CASE WHEN lr.credit_entity1 = e.employee_id THEN COALESCE(lr.credit_local_amount1, 0) ELSE 0 END
          + CASE WHEN lr.credit_entity2 = e.employee_id THEN COALESCE(lr.credit_local_amount2, 0) ELSE 0 END
          - CASE WHEN lr.debit_entity1 = e.employee_id THEN COALESCE(lr.debit_local_amount1, 0) ELSE 0 END
          - CASE WHEN lr.debit_entity2 = e.employee_id THEN COALESCE(lr.debit_local_amount2, 0) ELSE 0 END
        )
        FROM accounter_schema.ledger_records lr
        WHERE lr.charge_id = e.charge_id
          AND e.employee_id IN
            (lr.credit_entity1, lr.credit_entity2, lr.debit_entity1, lr.debit_entity2)
      ) - 1
    ) payment
  ) refund ON e.status = 'APPROVED'
  CROSS JOIN LATERAL (
    SELECT CASE
        WHEN e.status = 'APPROVED' AND refund.paid_on IS NOT NULL THEN 'PAID'
        ELSE e.status
      END AS current_status
  ) state
  WHERE e.owner_id = $ownerId!
    AND ($ids::UUID[] IS NULL OR e.id = ANY ($ids::UUID[]))
    AND ($employeeIds::UUID[] IS NULL OR e.employee_id = ANY ($employeeIds::UUID[]))
    AND ($managerId::UUID IS NULL OR m.manager_id = $managerId::UUID)
    AND ($businessTripIds::UUID[] IS NULL OR e.business_trip_id = ANY ($businessTripIds::UUID[]))
    AND ($onTrip::BOOLEAN IS NULL OR (e.business_trip_id IS NOT NULL) = $onTrip::BOOLEAN)
    AND ($statuses::TEXT[] IS NULL OR state.current_status = ANY ($statuses::TEXT[]))
    AND ($fromDate::DATE IS NULL OR e.date >= $fromDate::DATE)
    AND ($toDate::DATE IS NULL OR e.date <= $toDate::DATE)
    AND ($netSuiteDocumentIds::UUID[] IS NULL
      OR e.netsuite_document_id = ANY ($netSuiteDocumentIds::UUID[]))
  ORDER BY e.date DESC, e.created_at DESC, e.id;`;

const lockEmployeeExpenses = sql<ILockEmployeeExpensesQuery>`
  SELECT id
  FROM accounter_schema.employee_expenses
  WHERE owner_id = $ownerId!
    AND id = ANY ($ids!::UUID[])
  ORDER BY id
  FOR UPDATE;`;

const insertEmployeeExpense = sql<IInsertEmployeeExpenseQuery>`
  INSERT INTO accounter_schema.employee_expenses (
    owner_id, employee_id, business_trip_id, type_id, date, amount, currency, vat_amount, merchant,
    description, nights, flight_class, business_class_price_usd, rental_days, is_fuel,
    receipt_file_id, receipt_file_url, receipt_image_url, receipt_hash, status, source, submitted_by,
    submitted_at, tax_code_id, netsuite_document_id
  )
  VALUES (
    $ownerId!, $employeeId!, $businessTripId, $typeId!, $date!, $amount!, $currency!, $vatAmount,
    $merchant, $description, $nights, $flightClass, $businessClassPriceUsd, $rentalDays, $isFuel!,
    $receiptFileId, $receiptFileUrl, $receiptImageUrl, $receiptHash, $status!, $source!, $submittedBy,
    $submittedAt, $taxCodeId, $netSuiteDocumentId
  )
  RETURNING id;`;

// A change is a new version of the expense: what was decided about the version before is dropped.
const updateEmployeeExpense = sql<IUpdateEmployeeExpenseQuery>`
  UPDATE accounter_schema.employee_expenses
  SET business_trip_id = $businessTripId,
    type_id = $typeId!,
    date = $date!,
    amount = $amount!,
    currency = $currency!,
    vat_amount = $vatAmount,
    merchant = $merchant,
    description = $description,
    nights = $nights,
    flight_class = $flightClass,
    business_class_price_usd = $businessClassPriceUsd,
    rental_days = $rentalDays,
    is_fuel = $isFuel!,
    receipt_file_id = COALESCE($receiptFileId::UUID, receipt_file_id),
    receipt_file_url = CASE
      WHEN $receiptFileId::UUID IS NULL THEN receipt_file_url
      ELSE $receiptFileUrl::TEXT
    END,
    receipt_image_url = CASE
      WHEN $receiptFileId::UUID IS NULL THEN receipt_image_url
      ELSE $receiptImageUrl::TEXT
    END,
    receipt_hash = COALESCE($receiptHash, receipt_hash),
    status = $status!,
    submitted_by = $submittedBy,
    submitted_at = $submittedAt,
    manager_decided_by = CASE WHEN $keepManagerApproval!::BOOLEAN THEN manager_decided_by END,
    manager_decided_at = CASE WHEN $keepManagerApproval!::BOOLEAN THEN manager_decided_at END,
    decided_by = NULL,
    decided_at = NULL,
    rejection_reason = NULL
  WHERE id = $id!
    AND owner_id = $ownerId!
  RETURNING id;`;

const deleteEmployeeExpense = sql<IDeleteEmployeeExpenseQuery>`
  DELETE FROM accounter_schema.employee_expenses
  WHERE id = $id!
    AND owner_id = $ownerId!
  RETURNING id;`;

const submitEmployeeExpenses = sql<ISubmitEmployeeExpensesQuery>`
  UPDATE accounter_schema.employee_expenses
  SET status = 'SUBMITTED',
    submitted_by = $userId,
    submitted_at = now(),
    manager_decided_by = NULL,
    manager_decided_at = NULL,
    decided_by = NULL,
    decided_at = NULL,
    rejection_reason = NULL
  WHERE id = ANY ($ids!::UUID[])
    AND owner_id = $ownerId!;`;

const approveEmployeeExpensesAsManager = sql<IApproveEmployeeExpensesAsManagerQuery>`
  UPDATE accounter_schema.employee_expenses
  SET manager_decided_by = $userId,
    manager_decided_at = now()
  WHERE id = ANY ($ids!::UUID[])
    AND owner_id = $ownerId!;`;

const rejectEmployeeExpense = sql<IRejectEmployeeExpenseQuery>`
  UPDATE accounter_schema.employee_expenses
  SET status = 'REJECTED',
    rejection_reason = $reason!,
    manager_decided_by = NULL,
    manager_decided_at = NULL,
    decided_by = $userId,
    decided_at = now()
  WHERE id = $id!
    AND owner_id = $ownerId!;`;

const approveEmployeeExpense = sql<IApproveEmployeeExpenseQuery>`
  UPDATE accounter_schema.employee_expenses
  SET status = 'APPROVED',
    charge_id = $chargeId!,
    invoice_id = $invoiceId!,
    trip_expense_id = $tripExpenseId,
    decided_by = $userId,
    decided_at = now(),
    rejection_reason = NULL
  WHERE id = $id!
    AND owner_id = $ownerId!;`;

const returnEmployeeExpenseToSubmitted = sql<IReturnEmployeeExpenseToSubmittedQuery>`
  UPDATE accounter_schema.employee_expenses
  SET status = 'SUBMITTED',
    charge_id = NULL,
    invoice_id = NULL,
    trip_expense_id = NULL,
    decided_by = NULL,
    decided_at = NULL
  WHERE id = $id!
    AND owner_id = $ownerId!;`;

const markEmployeeExpensesPaid = sql<IMarkEmployeeExpensesPaidQuery>`
  UPDATE accounter_schema.employee_expenses
  SET status = CASE WHEN $paidAt::DATE IS NULL THEN 'APPROVED' ELSE 'PAID' END,
    paid_at = $paidAt::DATE
  WHERE id = ANY ($ids!::UUID[])
    AND owner_id = $ownerId!;`;

const getEmployeeExpenseOfInvoice = sql<IGetEmployeeExpenseOfInvoiceQuery>`
  SELECT id, owner_id, employee_id, charge_id AS "charge_id!", trip_expense_id
  FROM accounter_schema.employee_expenses
  WHERE invoice_id = $invoiceId!;`;

const moveEmployeeExpenseOfInvoice = sql<IMoveEmployeeExpenseOfInvoiceQuery>`
  UPDATE accounter_schema.employee_expenses
  SET charge_id = $chargeId!
  WHERE invoice_id = $invoiceId!
  RETURNING id;`;

const getBookedTripExpenses = sql<IGetBookedTripExpensesQuery>`
  SELECT id, owner_id, source, trip_expense_id
  FROM accounter_schema.employee_expenses
  WHERE trip_expense_id IN $$tripExpenseIds;`;

const setTypeOfEmployeeExpense = sql<ISetTypeOfEmployeeExpenseQuery>`
  UPDATE accounter_schema.employee_expenses
  SET type_id = $typeId!
  WHERE id = $id!
    AND owner_id = $ownerId!;`;

const replaceChargeOfEmployeeExpenses = sql<IReplaceChargeOfEmployeeExpensesQuery>`
  UPDATE accounter_schema.employee_expenses
  SET charge_id = $assertChargeID!
  WHERE charge_id = $replaceChargeID!
  RETURNING owner_id, employee_id;`;

type Row = IGetEmployeeExpensesResult;

/** An expense, with the statuses and sources its table allows in place of plain text. */
export type EmployeeExpenseRow = Omit<Row, 'status' | 'current_status' | 'source'> & {
  /** as stored: an expense somebody paid without marking it is still `APPROVED` here */
  status: EmployeeExpenseStatus;
  current_status: EmployeeExpenseStatus;
  source: 'ACCOUNTER' | 'NETSUITE';
};

/** Every status but a draft: that one is still between the employee and their phone. */
export const SENT_STATUSES = ['SUBMITTED', 'REJECTED', 'APPROVED', 'PAID'] as const;

export type EmployeeExpenseFilters = {
  ids?: readonly string[] | null;
  employeeIds?: readonly string[] | null;
  /** employees whose manager this is */
  managerId?: string | null;
  businessTripIds?: readonly string[] | null;
  onTrip?: boolean | null;
  statuses?: readonly EmployeeExpenseStatus[] | null;
  fromDate?: TimelessDateString | null;
  toDate?: TimelessDateString | null;
  netSuiteDocumentIds?: readonly string[] | null;
};

const listOrNull = (list: readonly string[] | null | undefined) => (list ? [...list] : null);

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class EmployeeExpensesProvider {
  constructor(private db: TenantAwareDBClient) {}

  public async getExpenses(
    ownerId: string,
    filters: EmployeeExpenseFilters,
    client?: PoolClient,
  ): Promise<EmployeeExpenseRow[]> {
    const rows = await getEmployeeExpenses.run(
      {
        ownerId,
        ids: listOrNull(filters.ids),
        employeeIds: listOrNull(filters.employeeIds),
        managerId: filters.managerId ?? null,
        businessTripIds: listOrNull(filters.businessTripIds),
        onTrip: filters.onTrip ?? null,
        statuses: listOrNull(filters.statuses),
        fromDate: filters.fromDate ?? null,
        toDate: filters.toDate ?? null,
        netSuiteDocumentIds: listOrNull(filters.netSuiteDocumentIds),
      },
      client ?? this.db,
    );
    return rows as EmployeeExpenseRow[];
  }

  /** The expenses, in the order asked for; fails when one is not an expense of this business. */
  public async requireExpenses(
    ownerId: string,
    ids: readonly string[],
    client?: PoolClient,
  ): Promise<EmployeeExpenseRow[]> {
    const wanted = [...new Set(ids)];
    if (wanted.length === 0) {
      return [];
    }
    const byId = new Map(
      (await this.getExpenses(ownerId, { ids: wanted }, client)).map(row => [row.id, row]),
    );
    return wanted.map(id => {
      const expense = byId.get(id);
      if (!expense) {
        throw new GraphQLError('This expense was not found', {
          extensions: { code: 'NOT_FOUND', expenseId: id },
        });
      }
      return expense;
    });
  }

  public async requireExpense(ownerId: string, id: string, client?: PoolClient) {
    const [expense] = await this.requireExpenses(ownerId, [id], client);
    return expense!;
  }

  /**
   * The expenses as they are once nobody else can change them, until the scope of `client` ends.
   * Whatever is decided about an expense is decided on what this returns.
   */
  public async lockExpenses(
    ownerId: string,
    ids: readonly string[],
    client: PoolClient,
  ): Promise<EmployeeExpenseRow[]> {
    await lockEmployeeExpenses.run({ ownerId, ids: [...new Set(ids)] }, client);
    return this.requireExpenses(ownerId, ids, client);
  }

  /** The expenses of trips that their travellers sent, by trip. */
  public expensesByTripLoader = new DataLoader<
    { ownerId: string; businessTripId: string },
    EmployeeExpenseRow[],
    string
  >(
    async keys => {
      const byOwner = Map.groupBy(keys, key => key.ownerId);
      const rows = (
        await Promise.all(
          [...byOwner].map(([ownerId, ownKeys]) =>
            this.getExpenses(ownerId, {
              businessTripIds: ownKeys.map(key => key.businessTripId),
              statuses: SENT_STATUSES,
            }),
          ),
        )
      ).flat();
      return filterByKeys(
        keys.map(key => key.businessTripId),
        rows,
        row => row.business_trip_id,
      );
    },
    { cacheKeyFn: key => key.businessTripId },
  );

  /** The expenses in documents of NetSuite, by document. */
  public expensesByNetSuiteDocumentLoader = new DataLoader<
    { ownerId: string; documentId: string },
    EmployeeExpenseRow[],
    string
  >(
    async keys => {
      const byOwner = Map.groupBy(keys, key => key.ownerId);
      const rows = (
        await Promise.all(
          [...byOwner].map(([ownerId, ownKeys]) =>
            this.getExpenses(ownerId, { netSuiteDocumentIds: ownKeys.map(key => key.documentId) }),
          ),
        )
      ).flat();
      return filterByKeys(
        keys.map(key => key.documentId),
        rows,
        row => row.netsuite_document_id,
      );
    },
    { cacheKeyFn: key => key.documentId },
  );

  /** The expense of an employee that a trip expense, by its id, was booked from. */
  public bookedExpenseLoader = new DataLoader(async (tripExpenseIds: readonly string[]) => {
    const rows = await getBookedTripExpenses.run({ tripExpenseIds }, this.db);
    return findByKeys(tripExpenseIds, rows, row => row.trip_expense_id);
  });

  public async insertExpense(
    params: IInsertEmployeeExpenseParams,
    client?: PoolClient,
  ): Promise<string> {
    const [row] = await insertEmployeeExpense.run(params, client ?? this.db);
    if (!row) {
      throw new Error('Failed to insert an employee expense');
    }
    this.clearCache();
    return row.id;
  }

  public async setType(
    params: ISetTypeOfEmployeeExpenseParams,
    client?: PoolClient,
  ): Promise<void> {
    await setTypeOfEmployeeExpense.run(params, client ?? this.db);
    this.clearCache();
  }

  public async updateExpense(
    params: IUpdateEmployeeExpenseParams,
    client?: PoolClient,
  ): Promise<void> {
    await updateEmployeeExpense.run(params, client ?? this.db);
    this.clearCache();
  }

  public async deleteExpense(ownerId: string, id: string, client?: PoolClient): Promise<void> {
    await deleteEmployeeExpense.run({ ownerId, id }, client ?? this.db);
    this.clearCache();
  }

  public async submit(
    params: { ownerId: string; ids: readonly string[]; userId: string | null },
    client?: PoolClient,
  ): Promise<void> {
    await submitEmployeeExpenses.run({ ...params, ids: [...params.ids] }, client ?? this.db);
    this.clearCache();
  }

  public async approveAsManager(
    params: { ownerId: string; ids: readonly string[]; userId: string | null },
    client?: PoolClient,
  ): Promise<void> {
    await approveEmployeeExpensesAsManager.run(
      { ...params, ids: [...params.ids] },
      client ?? this.db,
    );
    this.clearCache();
  }

  public async reject(params: IRejectEmployeeExpenseParams, client?: PoolClient): Promise<void> {
    await rejectEmployeeExpense.run(params, client ?? this.db);
    this.clearCache();
  }

  /** Records that an expense was approved, and where it was booked. */
  public async approve(params: IApproveEmployeeExpenseParams, client?: PoolClient): Promise<void> {
    await approveEmployeeExpense.run(params, client ?? this.db);
    this.clearCache();
  }

  /** The opposite of `approve`. What was booked is for the caller to delete. */
  public async returnToSubmitted(ownerId: string, id: string, client?: PoolClient): Promise<void> {
    await returnEmployeeExpenseToSubmitted.run({ ownerId, id }, client ?? this.db);
    this.clearCache();
  }

  /** Marks expenses paid on a day; with null they are approved and unpaid again. */
  public async markPaid(
    params: { ownerId: string; ids: readonly string[]; paidAt: TimelessDateString | null },
    client?: PoolClient,
  ): Promise<void> {
    await markEmployeeExpensesPaid.run({ ...params, ids: [...params.ids] }, client ?? this.db);
    this.clearCache();
  }

  /** The expense that was booked with an invoice; undefined for any other document. */
  public async getExpenseOfInvoice(
    invoiceId: string,
    client?: PoolClient,
  ): Promise<IGetEmployeeExpenseOfInvoiceResult | undefined> {
    const [expense] = await getEmployeeExpenseOfInvoice.run({ invoiceId }, client ?? this.db);
    return expense;
  }

  /** Follows the invoice of an expense that was moved to another charge. */
  public async followInvoice(
    params: { invoiceId: string; chargeId: string },
    client: PoolClient,
  ): Promise<void> {
    await moveEmployeeExpenseOfInvoice.run(params, client);
    this.clearCache();
  }

  /** Follows a charge that was merged into another. Returns whose expenses moved. */
  public async replaceCharge(
    params: { assertChargeID: string; replaceChargeID: string },
    client?: PoolClient,
  ): Promise<IReplaceChargeOfEmployeeExpensesResult[]> {
    const moved = await replaceChargeOfEmployeeExpenses.run(params, client ?? this.db);
    this.clearCache();
    return moved;
  }

  public clearCache() {
    this.expensesByTripLoader.clearAll();
    this.expensesByNetSuiteDocumentLoader.clearAll();
    this.bookedExpenseLoader.clearAll();
  }
}
