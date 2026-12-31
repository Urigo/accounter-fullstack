import type { TimelessDateString } from '../../../shared/types/index.js';
import type { SuiteQlRow } from '../../app-providers/netsuite/schemas.js';
import {
  date,
  flag,
  numeric,
  optionalDate,
  requiredNumber,
  requiredText,
  STILL_OWED,
  suiteQlDate,
  suiteQlIds,
  text,
} from './suiteql.helper.js';

export type NetSuitePayableType = 'BILL' | 'EXPENSE_REPORT' | 'JOURNAL_ENTRY';

/** Something the business still owes in NetSuite: a bill, an expense report or a journal line */
export type NetSuitePayable = {
  /** the transaction's internal id and the line id */
  id: string;
  type: NetSuitePayableType;
  transactionId: string;
  line: number;
  number: string | null;
  date: TimelessDateString;
  dueDate: TimelessDateString | null;
  entityId: string;
  entityName: string;
  payableAccountId: string;
  payableAccountNumber: string | null;
  subsidiaryId: string | null;
  currency: string;
  total: number;
  open: number;
  /** true: somebody stopped its payment in NetSuite, which then refuses one */
  isOnHold: boolean;
  memo: string | null;
};

const PAYABLE_TYPES: Record<string, NetSuitePayableType> = {
  VendBill: 'BILL',
  ExpRept: 'EXPENSE_REPORT',
  Journal: 'JOURNAL_ENTRY',
};

/**
 * What is posted and not paid in full: either all that is not on payment hold, or that part of it
 * that is due by a day, or what is left of the given transactions, on hold or not
 */
export function openPayablesQuery(
  wanted: { dueBy: string | null } | { transactionIds: readonly string[] },
): string {
  const which =
    'transactionIds' in wanted
      ? [`t.id IN (${suiteQlIds(wanted.transactionIds)})`]
      : [
          `COALESCE(t.paymenthold, 'F') = 'F'`,
          ...(wanted.dueBy
            ? [`COALESCE(t.duedate, t.trandate) <= ${suiteQlDate(wanted.dueBy)}`]
            : []),
        ];
  return `
  SELECT t.id, tl.id AS line, t.type, t.tranid, TO_CHAR(t.trandate, 'YYYY-MM-DD') AS trandate,
    TO_CHAR(t.duedate, 'YYYY-MM-DD') AS duedate, tl.entity, BUILTIN.DF(tl.entity) AS entityname,
    a.id AS account, a.acctnumber, tl.subsidiary, c.symbol AS currency,
    ABS(tl.foreignamount) AS total, ${STILL_OWED} AS unpaid,
    COALESCE(t.paymenthold, 'F') AS onhold, t.memo
  FROM transactionline tl
  JOIN transaction t ON t.id = tl.transaction
  JOIN account a ON a.id = tl.expenseaccount
  LEFT JOIN currency c ON c.id = t.currency
  WHERE a.accttype = 'AcctPay'
    AND t.type IN ('VendBill', 'ExpRept', 'Journal')
    AND t.posting = 'T'
    AND t.voided = 'F'
    AND tl.entity IS NOT NULL
    AND tl.foreignamount < 0
    AND ${STILL_OWED} > 0
    AND ${which.join('\n    AND ')}
  ORDER BY COALESCE(t.duedate, t.trandate), t.id, tl.id`;
}

export function toPayable(row: SuiteQlRow): NetSuitePayable {
  const transactionId = requiredText(row, 'id');
  const line = numeric(row, 'line') ?? 0;
  const type = PAYABLE_TYPES[requiredText(row, 'type')];
  if (!type) {
    throw new Error(`NetSuite transaction ${transactionId} is not something to pay`);
  }
  return {
    id: `${transactionId}:${line}`,
    type,
    transactionId,
    line,
    number: text(row, 'tranid'),
    date: date(row, 'trandate'),
    dueDate: optionalDate(row, 'duedate'),
    entityId: requiredText(row, 'entity'),
    entityName: text(row, 'entityname') ?? requiredText(row, 'entity'),
    payableAccountId: requiredText(row, 'account'),
    payableAccountNumber: text(row, 'acctnumber'),
    subsidiaryId: text(row, 'subsidiary'),
    currency: requiredText(row, 'currency'),
    total: numeric(row, 'total') ?? 0,
    open: numeric(row, 'unpaid') ?? 0,
    isOnHold: flag(row, 'onhold'),
    memo: text(row, 'memo'),
  };
}

/** Money that a payee owes back in one currency, and that nobody set off against a bill yet */
export type NetSuiteUnusedCredit = {
  entityId: string;
  subsidiaryId: string | null;
  currency: string;
  amount: number;
};

/**
 * Bill credits, advances and payments, less what was applied of them. NetSuite keeps the unused part
 * of a credit; for an advance it has only the documents that applied it. What the integration role
 * may not see is not in the result.
 */
export function unusedCreditsQuery(entityIds: readonly string[]): string {
  return `
  SELECT t.entity, tl.subsidiary, c.symbol AS currency,
    SUM(CASE WHEN t.type = 'VPrep' THEN ABS(t.foreigntotal) - COALESCE(applied.amount, 0)
      ELSE t.foreignpaymentamountunused END) AS unused
  FROM transaction t
  JOIN transactionline tl ON tl.transaction = t.id AND tl.mainline = 'T'
  JOIN currency c ON c.id = t.currency
  LEFT JOIN (
    SELECT l.previousdoc AS id, SUM(ABS(a.foreigntotal)) AS amount
    FROM nexttransactionlinelink l
    JOIN transaction a ON a.id = l.nextdoc
    WHERE l.linktype = 'PrepAppl'
      AND a.voided = 'F'
    GROUP BY l.previousdoc
  ) applied ON applied.id = t.id
  WHERE t.type IN ('VendCred', 'VendPymt', 'VPrep')
    AND t.posting = 'T'
    AND t.voided = 'F'
    AND t.entity IN (${suiteQlIds(entityIds)})
  GROUP BY t.entity, tl.subsidiary, c.symbol`;
}

export function toUnusedCredit(row: SuiteQlRow): NetSuiteUnusedCredit {
  return {
    entityId: requiredText(row, 'entity'),
    subsidiaryId: text(row, 'subsidiary'),
    currency: requiredText(row, 'currency'),
    amount: numeric(row, 'unused') ?? 0,
  };
}

/** What the tax authority says to withhold from a vendor, and for how long */
export type NetSuiteWithholdingCertificate = {
  vendorId: string;
  /** null when it has no first or no last day */
  fromDate: TimelessDateString | null;
  toDate: TimelessDateString | null;
  /** percent */
  rate: number;
};

/** Where a vendor or an employee is paid, as the Israeli localization keeps it on their card */
export type NetSuitePayee = {
  id: string;
  isEmployee: boolean;
  legalName: string | null;
  /** the company number, or the ID number of a person */
  taxId: string | null;
  bankCode: string | null;
  branchNumber: string | null;
  accountNumber: string | null;
  /** e.g. `EFT`, `Wire`, `Check`; null when none is chosen, and for an employee */
  paymentMethod: string | null;
  /** the vendor's withholding group, e.g. `WHT30` */
  withholdingGroup: string | null;
  /** none for an employee; null when the integration role may not read them */
  withholdingCertificates: readonly NetSuiteWithholdingCertificate[] | null;
};

export function vendorPayeesQuery(ids: readonly string[]): string {
  return `
  SELECT v.id, v.custentity_il_legalname AS legalname, v.custentity_il_taxpayer_id AS taxid,
    COALESCE(b.custrecord_il_bank_code, v.custentity_il_bank_code) AS bankcode,
    b.custrecord_il_bank_branch_number AS branch, v.custentity_il_bank_account_number AS account,
    BUILTIN.DF(v.custentity_il_vendor_pay_method) AS method,
    BUILTIN.DF(v.custentity_il_wht_pay_group) AS withholding
  FROM vendor v
  LEFT JOIN customrecord_il_bank b ON b.id = v.custentity_il_bank_branch_number
  WHERE v.id IN (${suiteQlIds(ids)})`;
}

export function employeePayeesQuery(ids: readonly string[]): string {
  return `
  SELECT e.id, e.custentity_il_legalname AS legalname, e.custentity_il_id_num AS taxid,
    COALESCE(b.custrecord_il_bank_code, e.custentity_il_bank_code) AS bankcode,
    b.custrecord_il_bank_branch_number AS branch, e.custentity_il_bank_account_number AS account
  FROM employee e
  LEFT JOIN customrecord_il_bank b ON b.id = e.custentity_il_bank_branch_number
  WHERE e.id IN (${suiteQlIds(ids)})`;
}

/** The rate is a fraction in SuiteQL, and a percent on NetSuite's own screens */
export function withholdingCertificatesQuery(vendorIds: readonly string[]): string {
  return `
  SELECT c.custrecord_il_tax_certificates_key AS vendor,
    TO_CHAR(c.custrecord_il_wht_from_date, 'YYYY-MM-DD') AS fromdate,
    TO_CHAR(c.custrecord_il_wht_to_date, 'YYYY-MM-DD') AS todate,
    c.custrecord_il_wht_percent AS rate
  FROM customrecord_il_wht_certificates c
  WHERE c.isinactive = 'F'
    AND c.custrecord_il_wht_percent IS NOT NULL
    AND c.custrecord_il_tax_certificates_key IN (${suiteQlIds(vendorIds)})`;
}

export function toWithholdingCertificate(row: SuiteQlRow): NetSuiteWithholdingCertificate {
  return {
    vendorId: requiredText(row, 'vendor'),
    fromDate: optionalDate(row, 'fromdate'),
    toDate: optionalDate(row, 'todate'),
    // 0.07 times 100 is a little over 7
    rate: Math.round(requiredNumber(row, 'rate') * 1e6) / 1e4,
  };
}

export function toPayee(
  row: SuiteQlRow,
  isEmployee: boolean,
  withholdingCertificates: readonly NetSuiteWithholdingCertificate[] | null = [],
): NetSuitePayee {
  return {
    id: requiredText(row, 'id'),
    isEmployee,
    legalName: text(row, 'legalname'),
    taxId: text(row, 'taxid'),
    bankCode: text(row, 'bankcode'),
    branchNumber: text(row, 'branch'),
    accountNumber: text(row, 'account'),
    paymentMethod: text(row, 'method'),
    withholdingGroup: text(row, 'withholding'),
    withholdingCertificates,
  };
}
