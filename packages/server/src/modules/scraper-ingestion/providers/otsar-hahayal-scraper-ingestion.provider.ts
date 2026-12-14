import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// eslint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import type {
  ChangedField,
  ChangedTransaction,
  InsertedTransactionSummary,
  OtsarHahayalCreditCardRestatementInput,
  OtsarHahayalCreditCardTransactionInput,
  OtsarHahayalForeignTransactionInput,
  OtsarHahayalIlsTransactionInput,
  PendingRestatement,
  ScraperUploadResult,
} from '../../../__generated__/types.js';
import { instantToTimelessDate } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { BANK_CODES } from '../helpers/account-setup.helper.js';
import {
  creditCardDealKey,
  pairCreditCardRestatements,
  type CreditCardDeal,
} from '../helpers/otsar-hahayal-restatement.helper.js';
import { formatValue, toCalendarDate } from '../helpers/utils.helper.js';
import type {
  IFetchOtsarHahayalCreditCardByIdsQuery,
  IFetchOtsarHahayalCreditCardByStatementsQuery,
  IFetchOtsarHahayalCreditCardByStatementsResult,
  IFetchOtsarHahayalForeignByKeysQuery,
  IFetchOtsarHahayalForeignByKeysResult,
  IFetchOtsarHahayalIlsByKeysQuery,
  IFetchOtsarHahayalIlsByKeysResult,
  IGetChargeIdsByOtsarHahayalCreditCardIdsQuery,
  ILockOtsarHahayalIlsAccountQuery,
  ISetOtsarHahayalIlsOriginReferenceQuery,
  IUpdateOtsarHahayalCreditCardRestatementQuery,
  IUploadOtsarHahayalCreditCardTransactionsQuery,
  IUploadOtsarHahayalCreditCardTransactionsResult,
  IUploadOtsarHahayalForeignTransactionsQuery,
  IUploadOtsarHahayalForeignTransactionsResult,
  IUploadOtsarHahayalIlsTransactionsQuery,
  IUploadOtsarHahayalIlsTransactionsResult,
} from '../types.js';
import { ScraperAccountSetupProvider } from './account-setup.provider.js';

// The three dedup lookups below filter on `owner_id`, the uploading business. RLS reads these
// tables through the request's scope, so without it a multi-business scope would also return
// other businesses' rows, and one with the same key would be reported as an existing row of
// this upload.
const fetchOtsarHahayalIlsByKeys = sql<IFetchOtsarHahayalIlsByKeysQuery>`
  SELECT
    id,
    owner_id,
    account_number,
    branch_number,
    date_of_registration,
    action_code,
    bfb_source,
    closing_balance,
    correspondent_account,
    correspondent_account_type,
    correspondent_bank,
    correspondent_branch,
    credit_amount,
    customer_name,
    date_of_business_day,
    debit_amount,
    depositor_id,
    description,
    drill_down_url,
    drill_down_data,
    first_transaction_of_day,
    last_transaction_of_day,
    name,
    opening_balance,
    operation_source,
    reference,
    salary_ind,
    transaction_source,
    transaction_reason,
    origin_reference
  FROM accounter_schema.otsar_hahayal_ils_account_transactions
  WHERE account_number = ANY($accountNumbers!)
    AND branch_number = ANY($branchNumbers!)
    AND date_of_registration = ANY($dateOfRegistrations!)
    AND owner_id = $ownerId
`;

const uploadOtsarHahayalIlsTransactions = sql<IUploadOtsarHahayalIlsTransactionsQuery>`
  INSERT INTO accounter_schema.otsar_hahayal_ils_account_transactions (
    account_number,
    account_type,
    branch_number,
    action_code,
    bfb_source,
    closing_balance,
    correspondent_account,
    correspondent_account_type,
    correspondent_bank,
    correspondent_branch,
    credit_amount,
    customer_name,
    date_of_business_day,
    date_of_registration,
    debit_amount,
    depositor_id,
    description,
    drill_down_url,
    drill_down_data,
    first_transaction_of_day,
    last_transaction_of_day,
    name,
    opening_balance,
    operation_source,
    reference,
    salary_ind,
    transaction_source,
    transaction_reason,
    origin_reference,
    owner_id
  )
  VALUES $$transactions(
    accountNumber,
    accountType,
    branchNumber,
    actionCode,
    bfbSource,
    closingBalance,
    correspondentAccount,
    correspondentAccountType,
    correspondentBank,
    correspondentBranch,
    creditAmount,
    customerName,
    dateOfBusinessDay,
    dateOfRegistration,
    debitAmount,
    depositorId,
    description,
    drillDownUrl,
    drillDownData,
    firstTransactionOfDay,
    lastTransactionOfDay,
    name,
    openingBalance,
    operationSource,
    reference,
    salaryInd,
    transactionSource,
    transactionReason,
    originReference,
    ownerId
  )
  ON CONFLICT (account_number, branch_number, date_of_registration, date_of_business_day, reference, origin_reference, credit_amount, debit_amount) DO NOTHING
  RETURNING id, account_number, branch_number, date_of_registration, description, credit_amount, debit_amount;
`;

/**
 * Gives a row stored without a card hint the hint a later scrape found (see
 * `uploadOtsarHahayalIlsTransactions`). Only the hint columns change, and the table has no UPDATE
 * trigger, so no transaction or charge is created.
 */
const setOtsarHahayalIlsOriginReference = sql<ISetOtsarHahayalIlsOriginReferenceQuery>`
  UPDATE accounter_schema.otsar_hahayal_ils_account_transactions
  SET origin_reference = $originReference!,
    drill_down_data = COALESCE(drill_down_data, $drillDownData)
  WHERE id = $id!
    AND owner_id = $ownerId!
    AND origin_reference = ''
  RETURNING id;
`;

/** Serializes ILS uploads of one owner's account, until the end of the transaction */
const lockOtsarHahayalIlsAccount = sql<ILockOtsarHahayalIlsAccountQuery>`
  SELECT pg_advisory_xact_lock(hashtextextended($lockKey!, 0)) AS locked;
`;

const fetchOtsarHahayalForeignByKeys = sql<IFetchOtsarHahayalForeignByKeysQuery>`
  SELECT
    id,
    account,
    branch,
    account_type,
    currency,
    opening_balance,
    balance,
    value_date,
    credit,
    debit,
    description,
    sp,
    reference,
    date,
    sub_transactions
  FROM accounter_schema.otsar_hahayal_foreign_account_transactions
  WHERE account = ANY($accounts!)
    AND branch = ANY($branches!)
    AND date = ANY($dates!)
    AND reference = ANY($references!)
    AND owner_id = $ownerId
`;

const uploadOtsarHahayalForeignTransactions = sql<IUploadOtsarHahayalForeignTransactionsQuery>`
  INSERT INTO accounter_schema.otsar_hahayal_foreign_account_transactions (
    account,
    branch,
    account_type,
    currency,
    opening_balance,
    balance,
    value_date,
    credit,
    debit,
    description,
    sp,
    reference,
    date,
    sub_transactions,
    owner_id
  )
  VALUES $$transactions(
    account,
    branch,
    accountType,
    currency,
    openingBalance,
    balance,
    valueDate,
    credit,
    debit,
    description,
    sp,
    reference,
    date,
    subTransactions,
    ownerId
  )
  ON CONFLICT (account, branch, date, value_date, reference, description) DO NOTHING
  RETURNING id, account, branch, currency, date, description, credit, debit;
`;

// Whole statements (card + charge date), not exact dates: a restated deal's date has moved, and its
// stored row must still be found so it can be updated instead of duplicated.
const fetchOtsarHahayalCreditCardByStatements = sql<IFetchOtsarHahayalCreditCardByStatementsQuery>`
  SELECT
    id,
    resource_id,
    masked_pan,
    card_type,
    billing_period,
    date,
    charge_date,
    name,
    deal_amount,
    charge_amount,
    notes,
    wallet_type,
    charge_currency,
    deal_currency,
    counter
  FROM accounter_schema.otsar_hahayal_creditcard_transactions
  WHERE resource_id = ANY($resourceIds!)
    AND card_type = ANY($cardTypes!)
    AND charge_date = ANY($chargeDates!)
    AND owner_id = $ownerId
`;

// The rows a restatement approval names, locked until the approval commits.
const fetchOtsarHahayalCreditCardByIds = sql<IFetchOtsarHahayalCreditCardByIdsQuery>`
  SELECT
    id,
    resource_id,
    masked_pan,
    card_type,
    billing_period,
    date,
    charge_date,
    name,
    deal_amount,
    charge_amount,
    notes,
    wallet_type,
    charge_currency,
    deal_currency,
    counter
  FROM accounter_schema.otsar_hahayal_creditcard_transactions
  WHERE id = ANY($ids!)
    AND owner_id = $ownerId
  FOR UPDATE
`;

// The update trigger carries date/name/notes over to the row's transaction.
const updateOtsarHahayalCreditCardRestatement = sql<IUpdateOtsarHahayalCreditCardRestatementQuery>`
  UPDATE accounter_schema.otsar_hahayal_creditcard_transactions
  SET
    date = $date!,
    name = $name!,
    notes = $notes!,
    counter = $counter!,
    masked_pan = $maskedPan!,
    billing_period = $billingPeriod!,
    wallet_type = $walletType!
  WHERE id = $id!
  RETURNING id;
`;

const getChargeIdsByOtsarHahayalCreditCardIds = sql<IGetChargeIdsByOtsarHahayalCreditCardIdsQuery>`
  SELECT DISTINCT charge_id
  FROM accounter_schema.transactions
  WHERE origin_key = ANY($sourceIds!)
    AND source_origin = 'OTSAR_HAHAYAL_CREDIT_CARD';
`;

const uploadOtsarHahayalCreditCardTransactions = sql<IUploadOtsarHahayalCreditCardTransactionsQuery>`
  INSERT INTO accounter_schema.otsar_hahayal_creditcard_transactions (
    resource_id,
    masked_pan,
    card_type,
    billing_period,
    date,
    charge_date,
    name,
    deal_amount,
    charge_amount,
    notes,
    wallet_type,
    charge_currency,
    deal_currency,
    counter,
    owner_id
  )
  VALUES $$transactions(
    resourceId,
    maskedPan,
    cardType,
    dealGroup,
    date,
    chargeDate,
    name,
    dealAmount,
    chargeAmount,
    notes,
    walletType,
    chargeCurrency,
    dealCurrency,
    counter,
    ownerId
  )
  ON CONFLICT (resource_id, card_type, date, charge_date, deal_amount, deal_currency, name, notes, counter) DO NOTHING
  RETURNING id, resource_id, date, name, charge_amount, charge_currency;
`;

type OtsarHahayalCreditCardDiffField = {
  key: string & keyof IFetchOtsarHahayalCreditCardByStatementsResult;
  incoming: (t: OtsarHahayalCreditCardTransactionInput) => string | number | boolean | null;
};

const OTSAR_HAHAYAL_CREDITCARD_DIFF_FIELDS: OtsarHahayalCreditCardDiffField[] = [
  { key: 'masked_pan', incoming: t => t.maskedPan },
  { key: 'billing_period', incoming: t => t.dealGroup },
  { key: 'charge_date', incoming: t => toCalendarDate(t.chargeDate) },
  { key: 'charge_amount', incoming: t => t.chargeAmount },
  { key: 'wallet_type', incoming: t => t.walletType },
  { key: 'charge_currency', incoming: t => t.chargeCurrency },
];

/** The key fields a restatement rewrites on the stored row, reported alongside the diff fields. */
const OTSAR_HAHAYAL_CREDITCARD_RESTATED_FIELDS: OtsarHahayalCreditCardDiffField[] = [
  { key: 'date', incoming: t => toCalendarDate(t.date) },
  { key: 'name', incoming: t => t.name },
  { key: 'notes', incoming: t => t.notes },
  { key: 'counter', incoming: t => t.counter },
];

const OTSAR_HAHAYAL_CREDITCARD_NUMERIC_FIELDS: (keyof IFetchOtsarHahayalCreditCardByStatementsResult)[] =
  ['deal_amount', 'charge_amount', 'counter'] as const;

function diffOtsarHahayalCreditCardRow(
  existing: IFetchOtsarHahayalCreditCardByStatementsResult,
  incoming: OtsarHahayalCreditCardTransactionInput,
  fields: OtsarHahayalCreditCardDiffField[] = OTSAR_HAHAYAL_CREDITCARD_DIFF_FIELDS,
): ChangedField[] {
  const changed: ChangedField[] = [];
  for (const { key, incoming: getIncoming } of fields) {
    const isNumberField = OTSAR_HAHAYAL_CREDITCARD_NUMERIC_FIELDS.includes(key);
    const oldValue = formatValue(existing[key], isNumberField);
    const newValue = formatValue(getIncoming(incoming), isNumberField);
    if (oldValue !== newValue) {
      changed.push({ field: key, oldValue, newValue });
    }
  }
  return changed;
}

const OTSAR_HAHAYAL_ILS_DIFF_FIELDS: Array<{
  key: string & keyof IFetchOtsarHahayalIlsByKeysResult;
  incoming: (t: OtsarHahayalIlsTransactionInput) => string | number | boolean | null;
}> = [
  { key: 'action_code', incoming: t => t.actionCode },
  { key: 'bfb_source', incoming: t => t.bfbSource },
  { key: 'closing_balance', incoming: t => t.closingBalance },
  { key: 'correspondent_account', incoming: t => t.correspondentAccount },
  { key: 'correspondent_account_type', incoming: t => t.correspondentAccountType },
  { key: 'correspondent_bank', incoming: t => t.correspondentBank },
  { key: 'correspondent_branch', incoming: t => t.correspondentBranch },
  { key: 'credit_amount', incoming: t => t.creditAmount },
  { key: 'customer_name', incoming: t => t.customerName },
  { key: 'debit_amount', incoming: t => t.debitAmount },
  { key: 'description', incoming: t => t.description },
  { key: 'drill_down_url', incoming: t => t.drillDownUrl },
  { key: 'first_transaction_of_day', incoming: t => t.firstTransactionOfDay },
  { key: 'last_transaction_of_day', incoming: t => t.lastTransactionOfDay },
  { key: 'name', incoming: t => t.name },
  { key: 'opening_balance', incoming: t => t.openingBalance },
  { key: 'operation_source', incoming: t => t.operationSource },
  { key: 'salary_ind', incoming: t => t.salaryInd },
  { key: 'transaction_source', incoming: t => t.transactionSource },
  { key: 'transaction_reason', incoming: t => t.transactionReason },
];

const OTSAR_HAHAYAL_ILS_NUMERIC_FIELDS: (keyof IFetchOtsarHahayalIlsByKeysResult)[] = [
  'closing_balance',
  'credit_amount',
  'debit_amount',
  'opening_balance',
] as const;

function diffOtsarHahayalIlsRow(
  existing: IFetchOtsarHahayalIlsByKeysResult,
  incoming: OtsarHahayalIlsTransactionInput,
): ChangedField[] {
  const changed: ChangedField[] = [];
  for (const { key, incoming: getIncoming } of OTSAR_HAHAYAL_ILS_DIFF_FIELDS) {
    const isNumberField = OTSAR_HAHAYAL_ILS_NUMERIC_FIELDS.includes(key);
    const oldValue = formatValue(existing[key], isNumberField);
    const newValue = formatValue(getIncoming(incoming), isNumberField);
    if (oldValue !== newValue) {
      changed.push({ field: key, oldValue, newValue });
    }
  }
  return changed;
}

/** Postgres `unique_violation` */
const UNIQUE_VIOLATION = '23505';

/** An ILS row's conflict key without its card hint (`origin_reference`) */
function ilsRowKey(parts: ReadonlyArray<string | number | null | undefined>): string {
  return parts.join('_');
}

/** The full conflict key of an ILS row: its row key plus its card hint */
function ilsConflictKey(rowKey: string, originReference: string): string {
  return `${rowKey}|${originReference}`;
}

const OTSAR_HAHAYAL_FOREIGN_DIFF_FIELDS: Array<{
  key: string & keyof IFetchOtsarHahayalForeignByKeysResult;
  incoming: (t: OtsarHahayalForeignTransactionInput) => string | number | boolean | null;
}> = [
  { key: 'account_type', incoming: t => t.accountType },
  { key: 'currency', incoming: t => t.currency },
  { key: 'opening_balance', incoming: t => t.openingBalance },
  { key: 'balance', incoming: t => t.balance ?? null },
  { key: 'credit', incoming: t => t.credit },
  { key: 'debit', incoming: t => t.debit },
  { key: 'description', incoming: t => t.description },
  { key: 'sp', incoming: t => t.sp ?? null },
];

const OTSAR_HAHAYAL_FOREIGN_NUMERIC_FIELDS: (keyof IFetchOtsarHahayalForeignByKeysResult)[] = [
  'opening_balance',
  'balance',
  'credit',
  'debit',
] as const;

function diffOtsarHahayalForeignRow(
  existing: IFetchOtsarHahayalForeignByKeysResult,
  incoming: OtsarHahayalForeignTransactionInput,
): ChangedField[] {
  const changed: ChangedField[] = [];
  for (const { key, incoming: getIncoming } of OTSAR_HAHAYAL_FOREIGN_DIFF_FIELDS) {
    const isNumberField = OTSAR_HAHAYAL_FOREIGN_NUMERIC_FIELDS.includes(key);
    const oldValue = formatValue(existing[key], isNumberField);
    const newValue = formatValue(getIncoming(incoming), isNumberField);
    if (oldValue !== newValue) {
      changed.push({ field: key, oldValue, newValue });
    }
  }
  return changed;
}

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class OtsarHahayalScraperIngestionProvider {
  private businessIdCache: string | null = null;

  constructor(
    private db: TenantAwareDBClient,
    private authContextProvider: AuthContextProvider,
    private accountSetup: ScraperAccountSetupProvider,
  ) {}

  private async getBusinessId() {
    if (this.businessIdCache !== null) {
      return this.businessIdCache;
    }
    const authContext = await this.authContextProvider.getAuthContext();
    this.businessIdCache = authContext?.tenant.businessId ?? null;
    return this.businessIdCache;
  }

  async uploadOtsarHahayalIlsTransactions(
    transactions: readonly OtsarHahayalIlsTransactionInput[],
  ): Promise<ScraperUploadResult> {
    if (transactions.length === 0)
      return {
        inserted: 0,
        skipped: 0,
        insertedIds: [],
        insertedTransactions: [],
        changedTransactions: [],
      };

    // The scraper's raw `yyyy-mm-ddT00:00:00` strings, as inserted: Postgres reads them into the
    // `timestamptz` columns the same way both times, whatever the server's timezone.
    const dateOfRegistrations = transactions
      .map(t => t.dateOfRegistration ?? null)
      .filter((d): d is string => d !== null);
    const accountNumbers = transactions
      .map(t => t.accountNumber ?? null)
      .filter((n): n is number => n !== null);
    const branchNumbers = transactions
      .map(t => t.branchNumber ?? null)
      .filter((n): n is number => n !== null);

    // The trigger looks the account up by `account_number::TEXT` among bank accounts, and needs
    // it to have an owner.
    await this.accountSetup.assertAccountsSetUp(
      { source: 'Otsar HaHayal', kind: 'bank', type: 'BANK_ACCOUNT', legacyOwner: 'not-null' },
      transactions.map(t => ({
        number: String(t.accountNumber),
        bankNumber: BANK_CODES.OTSAR_HAHAYAL,
        branchNumber: t.branchNumber,
      })),
    );

    const businessId = await this.getBusinessId();

    // Read, claim and insert in one transaction, holding a lock per account of the batch, so
    // another upload of the same owner's account waits until this one commits: it then reads the
    // rows this one claimed or inserted. The lookup reads only this owner's rows: it filters by
    // owner_id, as main's dedup lookups do, on top of RLS. A claim that collides with another
    // owner's row it cannot see is caught below.
    return this.db.transaction(async () => {
      const lockedAccounts = Array.from(new Set(accountNumbers)).sort((a, b) => a - b);
      for (const accountNumber of lockedAccounts) {
        await lockOtsarHahayalIlsAccount.run(
          { lockKey: `otsar_ils:${businessId ?? ''}:${accountNumber}` },
          this.db,
        );
      }

      const existing = await fetchOtsarHahayalIlsByKeys.run(
        { accountNumbers, branchNumbers, dateOfRegistrations, ownerId: businessId },
        this.db,
      );

      const existingByKey = new Map<string, IFetchOtsarHahayalIlsByKeysResult>();
      const existingByRowKey = new Map<string, IFetchOtsarHahayalIlsByKeysResult[]>();
      for (const row of existing) {
        const rowKey = ilsRowKey([
          row.account_number,
          row.branch_number,
          row.date_of_registration ? instantToTimelessDate(row.date_of_registration) : '',
          row.date_of_business_day ? instantToTimelessDate(row.date_of_business_day) : '',
          row.reference,
          formatValue(row.credit_amount, true),
          formatValue(row.debit_amount, true),
        ]);
        existingByKey.set(ilsConflictKey(rowKey, row.origin_reference), row);
        const sameRow = existingByRowKey.get(rowKey) ?? [];
        sameRow.push(row);
        existingByRowKey.set(rowKey, sameRow);
      }

      /**
       * The card hint (`origin_reference`) is part of the conflict key, but the scraper only finds
       * it when it can fetch the row's card breakdown. So the same bank row can arrive with or
       * without it:
       * - stored without it, arriving with it: the stored row is given the hint instead of
       *   inserting a second copy (which would create a duplicate transaction and charge). Each
       *   stored row is claimed once.
       * - stored with it, arriving without it: the stored row is kept and nothing is inserted.
       */
      const claims: Array<{
        storedRow: IFetchOtsarHahayalIlsByKeysResult;
        incoming: OtsarHahayalIlsTransactionInput;
      }> = [];
      const claimedIds = new Set<string>();
      const toInsert: OtsarHahayalIlsTransactionInput[] = [];
      const changedTransactions: ChangedTransaction[] = [];

      for (const t of transactions) {
        const rowKey = ilsRowKey([
          t.accountNumber,
          t.branchNumber,
          t.dateOfRegistration ? toCalendarDate(t.dateOfRegistration) : '',
          t.dateOfBusinessDay ? toCalendarDate(t.dateOfBusinessDay) : '',
          t.reference,
          formatValue(t.creditAmount, true),
          formatValue(t.debitAmount, true),
        ]);
        const originReference = t.originReference ?? '';
        const exactRow = existingByKey.get(ilsConflictKey(rowKey, originReference));
        if (exactRow) {
          // already stored as is: the insert is a no-op
          const changedFields = diffOtsarHahayalIlsRow(exactRow, t);
          if (changedFields.length > 0) {
            changedTransactions.push({ id: exactRow.id, changedFields });
          }
          continue;
        }

        // already this owner's rows (the lookup filters by owner_id); kept as a second guard
        const ownStoredRows = businessId
          ? (existingByRowKey.get(rowKey) ?? []).filter(row => row.owner_id === businessId)
          : [];
        if (originReference === '') {
          const hinted = ownStoredRows.filter(row => row.origin_reference !== '');
          if (hinted.length > 0) {
            if (hinted.length === 1) {
              const changedFields = diffOtsarHahayalIlsRow(hinted[0], t);
              if (changedFields.length > 0) {
                changedTransactions.push({ id: hinted[0].id, changedFields });
              }
            }
            continue;
          }
        } else {
          const hintless = ownStoredRows.find(
            row => row.origin_reference === '' && !claimedIds.has(row.id),
          );
          if (hintless) {
            claimedIds.add(hintless.id);
            claims.push({ storedRow: hintless, incoming: t });
            continue;
          }
        }
        toInsert.push(t);
      }

      for (const { storedRow, incoming } of claims) {
        let updated: { id: string } | undefined;
        try {
          // in a savepoint, so a failed claim doesn't abort the upload's transaction
          [updated] = await this.db.transaction(() =>
            setOtsarHahayalIlsOriginReference.run(
              {
                id: storedRow.id,
                ownerId: storedRow.owner_id ?? '',
                originReference: incoming.originReference ?? '',
                drillDownData: incoming.drillDownData ?? null,
              },
              this.db,
            ),
          );
        } catch (error) {
          // a row with the same conflict key that RLS hides from this upload
          if ((error as { code?: string } | null)?.code !== UNIQUE_VIOLATION) {
            throw error;
          }
          updated = undefined;
        }
        if (!updated) {
          // no longer hintless, or the hint collides: insert it, the conflict key settles it
          toInsert.push(incoming);
          continue;
        }
        changedTransactions.push({
          id: storedRow.id,
          changedFields: [
            ...diffOtsarHahayalIlsRow(storedRow, incoming),
            { field: 'origin_reference', oldValue: '', newValue: incoming.originReference ?? '' },
          ],
        });
      }

      const params = toInsert.map(t => ({
        accountNumber: t.accountNumber,
        accountType: t.accountType,
        branchNumber: t.branchNumber,
        actionCode: t.actionCode,
        bfbSource: t.bfbSource,
        closingBalance: t.closingBalance,
        correspondentAccount: t.correspondentAccount,
        correspondentAccountType: t.correspondentAccountType,
        correspondentBank: t.correspondentBank,
        correspondentBranch: t.correspondentBranch,
        creditAmount: t.creditAmount,
        customerName: t.customerName,
        dateOfBusinessDay: t.dateOfBusinessDay,
        dateOfRegistration: t.dateOfRegistration,
        debitAmount: t.debitAmount,
        depositorId: t.depositorId,
        description: t.description,
        drillDownUrl: t.drillDownUrl,
        drillDownData: t.drillDownData ?? null,
        firstTransactionOfDay: t.firstTransactionOfDay,
        lastTransactionOfDay: t.lastTransactionOfDay,
        name: t.name,
        openingBalance: t.openingBalance,
        operationSource: t.operationSource,
        reference: t.reference,
        salaryInd: t.salaryInd,
        transactionSource: t.transactionSource,
        transactionReason: t.transactionReason,
        originReference: t.originReference ?? '',
        ownerId: businessId,
      }));

      const result: IUploadOtsarHahayalIlsTransactionsResult[] =
        params.length > 0
          ? await uploadOtsarHahayalIlsTransactions.run({ transactions: params }, this.db)
          : [];
      const insertedIds = result
        .map(r => r.id)
        .filter((id): id is string => typeof id === 'string');

      const insertedTransactions: InsertedTransactionSummary[] = result.map(r => ({
        id: r.id,
        date: r.date_of_registration ? instantToTimelessDate(r.date_of_registration) : null,
        description: r.description ?? null,
        amount:
          Number(r.debit_amount) === 0 ? String(r.credit_amount) : String(-Number(r.debit_amount)),
        account: String(r.account_number),
      }));

      return {
        inserted: insertedIds.length,
        skipped: transactions.length - insertedIds.length,
        insertedIds,
        insertedTransactions,
        changedTransactions,
      };
    });
  }

  async uploadOtsarHahayalForeignTransactions(
    transactions: readonly OtsarHahayalForeignTransactionInput[],
  ): Promise<ScraperUploadResult> {
    if (transactions.length === 0)
      return {
        inserted: 0,
        skipped: 0,
        insertedIds: [],
        insertedTransactions: [],
        changedTransactions: [],
      };

    const accounts = transactions
      .map(t => t.account ?? null)
      .filter((n): n is number => n !== null);
    const branches = transactions.map(t => t.branch ?? null).filter((n): n is number => n !== null);
    const dates = transactions
      .map(t => (t.date ? toCalendarDate(t.date) : null))
      .filter((d): d is TimelessDateString => d !== null);
    const references = transactions
      .map(t => t.reference ?? null)
      .filter((r): r is string => r !== null);

    // The trigger looks the account up by `account::TEXT` among bank accounts, and needs it to have
    // an owner.
    await this.accountSetup.assertAccountsSetUp(
      { source: 'Otsar HaHayal', kind: 'bank', type: 'BANK_ACCOUNT', legacyOwner: 'not-null' },
      transactions.map(t => ({
        number: String(t.account),
        bankNumber: BANK_CODES.OTSAR_HAHAYAL,
        branchNumber: t.branch,
      })),
    );

    const businessId = await this.getBusinessId();

    const existing = await fetchOtsarHahayalForeignByKeys.run(
      { accounts, branches, dates, references, ownerId: businessId },
      this.db,
    );

    const existingByKey = new Map<string, IFetchOtsarHahayalForeignByKeysResult>();
    for (const row of existing) {
      const key = [
        row.account,
        row.branch,
        row.date,
        row.value_date,
        row.reference,
        row.description,
      ].join('_');
      existingByKey.set(key, row);
    }

    const params = transactions.map(t => ({
      account: t.account,
      branch: t.branch,
      accountType: t.accountType,
      currency: t.currency,
      openingBalance: t.openingBalance,
      balance: t.balance ?? null,
      valueDate: toCalendarDate(t.valueDate),
      credit: t.credit,
      debit: t.debit,
      description: t.description,
      sp: t.sp ?? null,
      reference: t.reference,
      date: toCalendarDate(t.date),
      subTransactions: t.subTransactions,
      ownerId: businessId,
    }));

    const result: IUploadOtsarHahayalForeignTransactionsResult[] =
      await uploadOtsarHahayalForeignTransactions.run({ transactions: params }, this.db);
    const insertedIds = result.map(r => r.id).filter((id): id is string => typeof id === 'string');
    const insertedIdSet = new Set(insertedIds);

    const insertedTransactions: InsertedTransactionSummary[] = result.map(r => ({
      id: r.id,
      date: r.date,
      description: r.description ?? null,
      amount: Number(r.debit) === 0 ? String(r.credit) : String(-Number(r.debit)),
      account: String(r.account),
    }));

    const changedTransactions: ChangedTransaction[] = [];
    for (const t of transactions) {
      const key = [
        t.account,
        t.branch,
        t.date ? toCalendarDate(t.date) : '',
        t.valueDate ? toCalendarDate(t.valueDate) : '',
        t.reference,
        t.description,
      ].join('_');
      const existingRow = existingByKey.get(key);
      if (existingRow && !insertedIdSet.has(existingRow.id)) {
        const changedFields = diffOtsarHahayalForeignRow(existingRow, t);
        if (changedFields.length > 0) {
          changedTransactions.push({ id: existingRow.id, changedFields });
        }
      }
    }

    return {
      inserted: insertedIds.length,
      skipped: transactions.length - insertedIds.length,
      insertedIds,
      insertedTransactions,
      changedTransactions,
    };
  }

  /**
   * Uploads Otsar Hahayal credit-card deals.
   *
   * Deals that match a stored row exactly are skipped (with their non-key changes reported).
   * Deals that restate a stored row — the bank's post-charge rewrite of a provisional Visa deal,
   * see `pairCreditCardRestatements` — are neither inserted nor applied: they come back in
   * `pendingRestatements` for the user to approve or skip, and an approval goes through
   * `applyOtsarHahayalCreditCardRestatements`. Everything else is inserted.
   */
  async uploadOtsarHahayalCreditCardTransactions(
    transactions: readonly OtsarHahayalCreditCardTransactionInput[],
  ): Promise<ScraperUploadResult> {
    if (transactions.length === 0)
      return {
        inserted: 0,
        skipped: 0,
        insertedIds: [],
        insertedTransactions: [],
        changedTransactions: [],
        pendingRestatements: [],
      };

    const resourceIds = [...new Set(transactions.map(t => t.resourceId))];
    const cardTypes = [...new Set(transactions.map(t => t.cardType))];
    const chargeDates = [...new Set(transactions.map(t => toCalendarDate(t.chargeDate)))];

    // The trigger looks the card up by `masked_pan` among credit cards, and needs it to have an
    // owner.
    await this.accountSetup.assertAccountsSetUp(
      { source: 'Otsar HaHayal', kind: 'card', type: 'CREDIT_CARD', legacyOwner: 'not-null' },
      transactions.map(t => ({ number: t.maskedPan })),
    );

    const businessId = await this.getBusinessId();

    const existing = await fetchOtsarHahayalCreditCardByStatements.run(
      { resourceIds, cardTypes, chargeDates, ownerId: businessId },
      this.db,
    );

    const storedDeals = existing.map(row => ({ row, ...storedCreditCardDeal(row) }));
    const incomingDeals = transactions.map((input, index) => ({
      input,
      index,
      ...incomingCreditCardDeal(input),
    }));

    const existingByKey = new Map(storedDeals.map(deal => [creditCardDealKey(deal), deal.row]));

    const { pairs: restatements, vanished } = pairCreditCardRestatements(
      storedDeals,
      incomingDeals,
    );

    const changedTransactions: ChangedTransaction[] = [];

    const pendingRestatements: PendingRestatement[] = restatements.map(({ stored, incoming }) => ({
      id: stored.row.id,
      incomingIndex: incoming.index,
      changedFields: restatementChangedFields(stored.row, incoming.input),
    }));

    if (vanished.length > 0) {
      console.warn(
        `[otsar-hahayal] ${vanished.length} stored credit-card deal(s) are missing from the latest ` +
          `scrape of their statement and match no incoming deal; left unchanged: ` +
          vanished.map(deal => deal.row.id).join(', '),
      );
    }

    const restatedIndexes = new Set(restatements.map(({ incoming }) => incoming.index));
    const toInsert = transactions.filter((_, index) => !restatedIndexes.has(index));

    const params = toInsert.map(t => ({
      resourceId: t.resourceId,
      maskedPan: t.maskedPan,
      cardType: t.cardType,
      dealGroup: t.dealGroup,
      date: toCalendarDate(t.date),
      chargeDate: toCalendarDate(t.chargeDate),
      name: t.name,
      dealAmount: t.dealAmount,
      chargeAmount: t.chargeAmount,
      notes: t.notes,
      walletType: t.walletType,
      chargeCurrency: t.chargeCurrency,
      dealCurrency: t.dealCurrency,
      counter: t.counter,
      ownerId: businessId,
    }));

    const result: IUploadOtsarHahayalCreditCardTransactionsResult[] =
      params.length > 0
        ? await uploadOtsarHahayalCreditCardTransactions.run({ transactions: params }, this.db)
        : [];
    const insertedIds = result.map(r => r.id).filter((id): id is string => typeof id === 'string');
    const insertedIdSet = new Set(insertedIds);

    const insertedTransactions: InsertedTransactionSummary[] = result.map(r => ({
      id: r.id,
      date: r.date,
      description: r.name ?? null,
      amount: r.charge_amount == null ? null : String(-Number(r.charge_amount)),
      account: r.resource_id ?? null,
    }));

    for (const deal of incomingDeals) {
      if (restatedIndexes.has(deal.index)) continue;
      const existingRow = existingByKey.get(creditCardDealKey(deal));
      if (existingRow && !insertedIdSet.has(existingRow.id)) {
        const changedFields = diffOtsarHahayalCreditCardRow(existingRow, deal.input);
        if (changedFields.length > 0) {
          changedTransactions.push({ id: existingRow.id, changedFields });
        }
      }
    }

    return {
      inserted: insertedIds.length,
      skipped: transactions.length - insertedIds.length,
      insertedIds,
      insertedTransactions,
      changedTransactions,
      pendingRestatements,
    };
  }

  /**
   * Applies the restatements the user approved from an upload's `pendingRestatements`: each stored
   * row is rewritten from its restated deal, and the update trigger carries the change over to the
   * row's transaction, which keeps its charge, business and edits.
   *
   * Every pair is checked again (`pairCreditCardRestatements`) before anything is written; if one
   * no longer qualifies, nothing is applied. Run it inside a transaction scope and pass its client.
   *
   * `restatedChargeIds` (not part of the GraphQL result) lists the charges whose transaction was
   * rewritten, for the caller to re-flag for accountant review.
   */
  async applyOtsarHahayalCreditCardRestatements(
    restatements: readonly OtsarHahayalCreditCardRestatementInput[],
    client?: PoolClient,
  ): Promise<ScraperUploadResult & { restatedChargeIds: string[] }> {
    const db = client ?? this.db;
    if (restatements.length === 0) {
      return {
        inserted: 0,
        skipped: 0,
        insertedIds: [],
        insertedTransactions: [],
        changedTransactions: [],
        restatedChargeIds: [],
      };
    }

    const storedIds = restatements.map(r => r.storedId);
    if (new Set(storedIds).size !== storedIds.length) {
      throw notApplicable('the same stored deal is listed more than once');
    }

    // A restated deal can carry another card number, which moves its transaction to that account.
    await this.accountSetup.assertAccountsSetUp(
      { source: 'Otsar HaHayal', kind: 'card', type: 'CREDIT_CARD', legacyOwner: 'not-null' },
      restatements.map(r => ({ number: r.transaction.maskedPan })),
    );

    const businessId = await this.getBusinessId();
    const rows = await fetchOtsarHahayalCreditCardByIds.run(
      { ids: storedIds, ownerId: businessId },
      db,
    );
    const rowsById = new Map(rows.map(row => [row.id, row]));

    const approved = restatements.map(({ storedId, transaction }) => {
      const row = rowsById.get(storedId);
      if (!row) {
        throw notApplicable(`stored deal ${storedId} was not found`);
      }
      const { pairs } = pairCreditCardRestatements(
        [{ row, ...storedCreditCardDeal(row) }],
        [{ input: transaction, ...incomingCreditCardDeal(transaction) }],
      );
      if (pairs.length !== 1) {
        throw notApplicable(`deal ${storedId} is not restated by the given transaction`);
      }
      return { row, transaction };
    });

    const changedTransactions: ChangedTransaction[] = [];
    for (const { row, transaction: t } of approved) {
      await updateOtsarHahayalCreditCardRestatement.run(
        {
          id: row.id,
          date: toCalendarDate(t.date),
          name: t.name,
          notes: t.notes,
          counter: t.counter,
          maskedPan: t.maskedPan,
          billingPeriod: t.dealGroup,
          walletType: t.walletType,
        },
        db,
      );
      changedTransactions.push({ id: row.id, changedFields: restatementChangedFields(row, t) });
    }

    const restatedChargeIds = (
      await getChargeIdsByOtsarHahayalCreditCardIds.run({ sourceIds: storedIds }, db)
    )
      .map(r => r.charge_id)
      .filter((id): id is string => typeof id === 'string');

    return {
      inserted: 0,
      skipped: 0,
      insertedIds: [],
      insertedTransactions: [],
      changedTransactions,
      restatedChargeIds,
    };
  }
}

/** What a restatement changes on its stored row: the restated fields, then any other difference. */
function restatementChangedFields(
  row: IFetchOtsarHahayalCreditCardByStatementsResult,
  t: OtsarHahayalCreditCardTransactionInput,
): ChangedField[] {
  return [
    ...diffOtsarHahayalCreditCardRow(row, t, OTSAR_HAHAYAL_CREDITCARD_RESTATED_FIELDS),
    ...diffOtsarHahayalCreditCardRow(row, t),
  ];
}

function notApplicable(reason: string): GraphQLError {
  return new GraphQLError(`Restatement can't be applied: ${reason}. Run the scrape again.`, {
    extensions: { code: 'RESTATEMENT_NOT_APPLICABLE' },
  });
}

function storedCreditCardDeal(row: IFetchOtsarHahayalCreditCardByStatementsResult): CreditCardDeal {
  return {
    resourceId: row.resource_id,
    cardType: row.card_type,
    date: row.date,
    chargeDate: row.charge_date,
    name: row.name,
    dealAmount: Number(row.deal_amount),
    dealCurrency: row.deal_currency,
    chargeAmount: Number(row.charge_amount),
    chargeCurrency: row.charge_currency,
    notes: row.notes,
    counter: row.counter,
  };
}

function incomingCreditCardDeal(t: OtsarHahayalCreditCardTransactionInput): CreditCardDeal {
  return {
    resourceId: t.resourceId,
    cardType: t.cardType,
    date: toCalendarDate(t.date),
    chargeDate: toCalendarDate(t.chargeDate),
    name: t.name,
    dealAmount: t.dealAmount,
    dealCurrency: t.dealCurrency,
    chargeAmount: t.chargeAmount,
    chargeCurrency: t.chargeCurrency,
    notes: t.notes,
    counter: t.counter,
  };
}
