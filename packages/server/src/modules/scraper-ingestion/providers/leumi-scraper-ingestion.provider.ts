import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type {
  InsertedTransactionSummary,
  LeumiCreditCardTransactionInput,
  LeumiForeignTransactionInput,
  LeumiIlsTransactionInput,
  ScraperUploadResult,
} from '../../../__generated__/types.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import {
  accountNotSetUpError,
  type MissingAccountType,
} from '../helpers/account-not-set-up.helper.js';
import { toCalendarDate } from '../helpers/utils.helper.js';
import type {
  IGetLeumiFinancialAccountsQuery,
  IUploadLeumiCreditCardTransactionsQuery,
  IUploadLeumiForeignTransactionsQuery,
  IUploadLeumiIlsTransactionsQuery,
} from '../types.js';

/** The business's accounts among the given numbers, as the insert triggers look them up. */
const getLeumiFinancialAccounts = sql<IGetLeumiFinancialAccountsQuery>`
  SELECT account_number, type
  FROM accounter_schema.financial_accounts
  WHERE owner_id = $ownerId AND account_number IN $$accountNumbers;`;

const uploadLeumiIlsTransactions = sql<IUploadLeumiIlsTransactionsQuery>`
  INSERT INTO accounter_schema.leumi_ils_account_transactions (
    account_number,
    date,
    effective_date,
    amount,
    credit,
    debit,
    description,
    additional_data,
    running_balance,
    reference_number,
    check_number,
    fitid,
    type_code,
    additional_activity_type,
    extension_type_code,
    segmentation_flag,
    credit_card_index,
    if_link,
    owner_id
  )
  VALUES $$transactions(
    accountNumber,
    date,
    effectiveDate,
    amount,
    credit,
    debit,
    description,
    additionalData,
    runningBalance,
    referenceNumber,
    checkNumber,
    fitid,
    typeCode,
    additionalActivityType,
    extensionTypeCode,
    segmentationFlag,
    creditCardIndex,
    ifLink,
    ownerId
  )
  ON CONFLICT (owner_id, account_number, fitid, amount, running_balance) DO NOTHING
  RETURNING id, account_number, date, description, amount;
`;

const uploadLeumiForeignTransactions = sql<IUploadLeumiForeignTransactionsQuery>`
  INSERT INTO accounter_schema.leumi_foreign_account_transactions (
    account_number,
    currency,
    date,
    description,
    reference,
    debit,
    credit,
    balance,
    owner_id
  )
  VALUES $$transactions(
    accountNumber,
    currency,
    date,
    description,
    reference,
    debit,
    credit,
    balance,
    ownerId
  )
  ON CONFLICT (owner_id, account_number, date, reference, description, debit, credit, balance) DO NOTHING
  RETURNING id, account_number, date, description, debit, credit;
`;

const uploadLeumiCreditCardTransactions = sql<IUploadLeumiCreditCardTransactionsQuery>`
  INSERT INTO accounter_schema.leumi_creditcard_transactions (
    card_last4,
    related_account_number,
    card_transaction_id,
    deal_date,
    debit_date,
    merchant_name,
    deal_description,
    deal_amount,
    deal_currency_code,
    charge_amount,
    charge_currency,
    transaction_type,
    table_id,
    owner_id
  )
  VALUES $$transactions(
    cardLast4,
    relatedAccountNumber,
    cardTransactionId,
    dealDate,
    debitDate,
    merchantName,
    dealDescription,
    dealAmount,
    dealCurrencyCode,
    chargeAmount,
    chargeCurrency,
    transactionType,
    tableId,
    ownerId
  )
  ON CONFLICT (owner_id, card_last4, card_transaction_id, debit_date) DO NOTHING
  RETURNING id, card_last4, deal_date, merchant_name, charge_amount;
`;

const EMPTY_RESULT: ScraperUploadResult = {
  inserted: 0,
  skipped: 0,
  insertedIds: [],
  insertedTransactions: [],
  changedTransactions: [],
};

/**
 * Bank Leumi uploads. A row that is already stored is skipped (`ON CONFLICT DO NOTHING`).
 *
 * Unlike the Poalim and Otsar Hahayal providers this one does not report rows whose other
 * fields changed since they were stored: `changedTransactions` is always empty.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class LeumiScraperIngestionProvider {
  private businessIdCache: string | null = null;

  constructor(
    private db: TenantAwareDBClient,
    private authContextProvider: AuthContextProvider,
  ) {}

  private async getBusinessId() {
    if (this.businessIdCache !== null) {
      return this.businessIdCache;
    }
    const authContext = await this.authContextProvider.getAuthContext();
    this.businessIdCache = authContext?.tenant.businessId ?? null;
    return this.businessIdCache;
  }

  private toResult(
    received: number,
    insertedTransactions: InsertedTransactionSummary[],
  ): ScraperUploadResult {
    const insertedIds = insertedTransactions.map(t => t.id);
    return {
      inserted: insertedIds.length,
      skipped: received - insertedIds.length,
      insertedIds,
      insertedTransactions,
      changedTransactions: [],
    };
  }

  /**
   * Each insert trigger needs the account (or card) to be set up for the business and
   * raises when it is not. That message cannot reach the scraper, since a trigger's
   * message may quote uploaded data, so the scraper would only learn that "a trigger
   * rejected the data". Checked here first instead, naming the missing accounts, which
   * belong to the business that is uploading them.
   */
  private async assertAccountsSetUp(
    ownerId: string | null,
    numbers: readonly string[],
    type: MissingAccountType,
  ): Promise<void> {
    // Without a business the insert is refused by row-level security anyway.
    if (!ownerId) return;
    const accountNumbers = [...new Set(numbers)];
    const found = await getLeumiFinancialAccounts.run({ ownerId, accountNumbers }, this.db);
    const missing = accountNumbers.filter(
      number => !found.some(a => a.account_number === number && a.type === type),
    );
    if (missing.length === 0) return;

    const list = missing.join(', ');
    const message =
      type === 'CREDIT_CARD'
        ? `Leumi card${missing.length > 1 ? 's' : ''} ending ${list} ${missing.length > 1 ? 'are' : 'is'} not set up in Accounter for this business. Add ${missing.length > 1 ? 'them' : 'it'} as a credit card, then run the scrape again.`
        : `Leumi account${missing.length > 1 ? 's' : ''} ${list} ${missing.length > 1 ? 'are' : 'is'} not set up in Accounter for this business. Add ${missing.length > 1 ? 'them' : 'it'} as a bank account, then run the scrape again.`;
    throw accountNotSetUpError(message, {
      accountNumbers: missing,
      accountType: type,
      businessId: ownerId,
    });
  }

  async uploadLeumiIlsTransactions(
    transactions: readonly LeumiIlsTransactionInput[],
  ): Promise<ScraperUploadResult> {
    if (transactions.length === 0) return EMPTY_RESULT;
    const ownerId = await this.getBusinessId();
    await this.assertAccountsSetUp(
      ownerId,
      transactions.map(t => t.accountNumber),
      'BANK_ACCOUNT',
    );

    const result = await uploadLeumiIlsTransactions.run(
      {
        transactions: transactions.map(t => ({
          accountNumber: t.accountNumber,
          date: toCalendarDate(t.date),
          effectiveDate: toCalendarDate(t.effectiveDate),
          amount: t.amount,
          credit: t.credit,
          debit: t.debit,
          description: t.description,
          additionalData: t.additionalData ?? null,
          runningBalance: t.runningBalance,
          referenceNumber: t.referenceNumber,
          checkNumber: t.checkNumber,
          fitid: t.fitid,
          typeCode: t.typeCode,
          additionalActivityType: t.additionalActivityType,
          extensionTypeCode: t.extensionTypeCode,
          segmentationFlag: t.segmentationFlag,
          creditCardIndex: t.creditCardIndex,
          ifLink: t.ifLink,
          ownerId,
        })),
      },
      this.db,
    );

    return this.toResult(
      transactions.length,
      result.map(r => ({
        id: r.id,
        date: r.date,
        description: r.description,
        amount: String(r.amount),
        account: r.account_number,
      })),
    );
  }

  async uploadLeumiForeignTransactions(
    transactions: readonly LeumiForeignTransactionInput[],
  ): Promise<ScraperUploadResult> {
    if (transactions.length === 0) return EMPTY_RESULT;
    const ownerId = await this.getBusinessId();
    await this.assertAccountsSetUp(
      ownerId,
      transactions.map(t => t.accountNumber),
      'BANK_ACCOUNT',
    );

    const result = await uploadLeumiForeignTransactions.run(
      {
        transactions: transactions.map(t => ({
          accountNumber: t.accountNumber,
          currency: t.currency,
          date: toCalendarDate(t.date),
          description: t.description,
          reference: t.reference,
          debit: t.debit,
          credit: t.credit,
          balance: t.balance,
          ownerId,
        })),
      },
      this.db,
    );

    return this.toResult(
      transactions.length,
      result.map(r => ({
        id: r.id,
        date: r.date,
        description: r.description,
        amount: Number(r.debit) === 0 ? String(r.credit) : String(-Number(r.debit)),
        account: r.account_number,
      })),
    );
  }

  async uploadLeumiCreditCardTransactions(
    transactions: readonly LeumiCreditCardTransactionInput[],
  ): Promise<ScraperUploadResult> {
    if (transactions.length === 0) return EMPTY_RESULT;
    const ownerId = await this.getBusinessId();
    await this.assertAccountsSetUp(
      ownerId,
      transactions.map(t => t.cardLast4),
      'CREDIT_CARD',
    );

    const result = await uploadLeumiCreditCardTransactions.run(
      {
        transactions: transactions.map(t => ({
          cardLast4: t.cardLast4,
          relatedAccountNumber: t.relatedAccountNumber,
          cardTransactionId: t.cardTransactionId,
          dealDate: toCalendarDate(t.dealDate),
          debitDate: toCalendarDate(t.debitDate),
          merchantName: t.merchantName,
          dealDescription: t.dealDescription ?? '',
          dealAmount: t.dealAmount,
          dealCurrencyCode: t.dealCurrencyCode,
          chargeAmount: t.chargeAmount,
          chargeCurrency: t.chargeCurrency,
          transactionType: t.transactionType,
          tableId: t.tableId,
          ownerId,
        })),
      },
      this.db,
    );

    return this.toResult(
      transactions.length,
      result.map(r => ({
        id: r.id,
        date: r.deal_date,
        description: r.merchant_name,
        amount: String(-Number(r.charge_amount)),
        account: r.card_last4,
      })),
    );
  }
}
