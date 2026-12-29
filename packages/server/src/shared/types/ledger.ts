import type {
  AdminContextTaxCategoryRole,
  FinancialAmount,
  SecuritiesTaxCategoryKey,
} from '../../__generated__/types.js';
import type { IGetChargesByIdsResult } from '../../modules/charges/types.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../modules/ledger/types.js';
import type { Currency } from '../../shared/enums.js';
import type { TimelessDateString } from './index.js';

export interface EntryForFinancialAccount {
  creditAccount: string | null;
  debitAccount: string | null;
  creditAmount: number;
  debitAmount: number;
  creditAmountILS: number | null;
  debitAmountILS: number | null;
  reference: string | null;
  description: string | null;
}

export interface EntryForAccounting {
  movementType: string | null;
  creditAccount: string | null;
  debitAccount: string | null;
  creditAmount: number | null;
  debitAmount: number | null;
  creditAmountILS: number;
  debitAmountILS: number;
  secondAccountCreditAmount?: number;
  secondAccountCreditAmountILS?: number;
  secondAccountDebitAmount?: number;
  secondAccountDebitAmountILS?: number;
  reference: string | null;
  description: string | null;
}

export interface LedgerProto {
  id: string;
  creditAccountID1?: string;
  creditAccountID2?: string;
  debitAccountID1?: string;
  debitAccountID2?: string;
  creditAmount1?: number;
  creditAmount2?: number;
  debitAmount1?: number;
  debitAmount2?: number;
  localCurrencyCreditAmount1: number;
  localCurrencyCreditAmount2?: number;
  localCurrencyDebitAmount1: number;
  localCurrencyDebitAmount2?: number;
  description?: string;
  invoiceDate: TimelessDateString;
  reference?: string;
  valueDate: TimelessDateString;
  /**
   * What the local amounts were priced at, when that is finer than `valueDate`: crypto rows are
   * priced at their exact debit time. Never stored; it tells apart same-day entries that may carry
   * different exchange rates (see `exchangeRatePointKey`).
   */
  exchangeRateDate?: TimelessDateString | Date;
  currency: Currency;
  isCreditorCounterparty: boolean;
  isCreditInvoice?: boolean;
  ownerId: string;
  currencyRate?: number;
  chargeId: string;
}

/**
 * A charge's ledger as generating it answers: the records, and the balance the charge type's
 * generator worked out for them (`getLedgerBalanceInfo`, with the businesses that generator allows
 * to stay unbalanced).
 */
export interface LedgerRecordsProto {
  records: IGetLedgerRecordsByChargesIdsResult[];
  charge: IGetChargesByIdsResult;
  balance: LedgerBalanceInfoType;
  errors: string[];
  /**
   * What a person should know about the generated ledger although nothing is wrong with it. Unlike
   * an error, a warning does not make the charge's ledger invalid or stop locking it.
   */
  warnings?: string[];
  /** Securities tax categories the tenant has yet to configure for this charge's ledger */
  missingSecuritiesTaxCategories?: SecuritiesTaxCategoryKey[];
  /** Admin context tax categories the tenant has yet to configure, or must change, for this ledger */
  missingAdminContextTaxCategories?: AdminContextTaxCategoryRole[];
  /**
   * Marketable securities held at the end of `year` that have no year-end price, which the
   * securities fair value charge needs to measure them
   */
  missingSecurityPrices?: { year: number; count: number };
}

/**
 * A charge's ledger as stored, which `Charge.ledger` loads without generating anything. Its
 * balance is not known: `Ledger.balance` generates the charge's ledger to get one.
 */
export type StoredLedgerRecordsProto = Omit<LedgerRecordsProto, 'balance'> & { balance?: never };

/** The parent of the GraphQL `Ledger` type: a generated ledger, or a stored one. */
export type LedgerParentProto = LedgerRecordsProto | StoredLedgerRecordsProto;

export type StrictLedgerProto = Omit<LedgerProto, 'debitAccountID1' | 'creditAccountID1'> & {
  debitAccountID1: string;
  creditAccountID1: string;
};

export type LedgerBalanceUnbalancedEntityProto = {
  entityId: string;
  balance: FinancialAmount;
};

export type LedgerBalanceInfoType = {
  isBalanced: boolean;
  unbalancedEntities: Array<{ entityId: string; balance: FinancialAmount }>;
  balanceSum: number;
};

export type LedgerRecordDiffsProto = Partial<IGetLedgerRecordsByChargesIdsResult>;
