import { Injectable, Scope } from 'graphql-modules';
import { getLogger, serializeError } from '../../../observability/log.js';
import {
  NetSuiteClientProvider,
  NetSuiteRequestError,
  type NetSuiteRecordBody,
  type NetSuiteWritableRecord,
} from '../../app-providers/netsuite/netsuite-client.provider.js';
import {
  openInvoicesQuery,
  openOrdersQuery,
  toOpenDocument,
  type OpenDocument,
} from '../helpers/bank-line-hints.helper.js';
import type { NetSuiteFormRecord } from '../helpers/netsuite-forms.helper.js';
import {
  ACCOUNTS_QUERY,
  CURRENCIES_QUERY,
  EMPLOYEES_QUERY,
  EXPENSE_CATEGORIES_QUERY,
  expenseReportsQuery,
  groupAccountsQuery,
  groupPartnersQuery,
  SUBSIDIARIES_QUERY,
  TAX_CODES_QUERY,
  toAccountRecord,
  toEmployee,
  toExpenseCategory,
  toExpenseLine,
  toExpenseReport,
  toGroupAccount,
  toGroupPartner,
  toSubsidiary,
  toTaxCode,
  toTravelRecord,
  toUsedTaxCodes,
  travelRecordsBetweenQuery,
  travelRecordsQuery,
  USED_TAX_CODES_QUERY,
  type NetSuiteAccountRecord,
  type NetSuiteEmployee,
  type NetSuiteExpenseCategory,
  type NetSuiteExpenseLine,
  type NetSuiteExpenseReport,
  type NetSuiteGroupAccount,
  type NetSuiteGroupPartner,
  type NetSuiteSubsidiary,
  type NetSuiteTaxCode,
  type NetSuiteTravelRecord,
} from '../helpers/netsuite.helper.js';
import {
  employeePayeesQuery,
  openPayablesQuery,
  toPayable,
  toPayee,
  toUnusedCredit,
  toWithholdingCertificate,
  unusedCreditsQuery,
  vendorPayeesQuery,
  withholdingCertificatesQuery,
  type NetSuitePayable,
  type NetSuitePayee,
  type NetSuiteUnusedCredit,
  type NetSuiteWithholdingCertificate,
} from '../helpers/payables.helper.js';
import {
  entriesOfTripQuery,
  linesOfTravelRecordsQuery,
  payableJournalLinesQuery,
  receiptCountsQuery,
  toPostedLine,
  toReceiptCounts,
  toTransactionStates,
  toTripEntry,
  transactionsByExternalIdQuery,
  transactionStatesQuery,
  travelLinesQuery,
  travelReportLinesQuery,
  type NetSuitePostedLine,
  type NetSuiteTransactionState,
  type NetSuiteTripEntry,
} from '../helpers/posted-lines.helper.js';
import { flag, inChunks, requiredText } from '../helpers/suiteql.helper.js';

const { log } = getLogger(import.meta.url);

export type NetSuiteForm = { id: string; name: string; recordType: NetSuiteFormRecord };

/** NetSuite answers 400, "record not found", for a record type the role may not see */
const isHiddenRecord = (error: unknown): boolean =>
  error instanceof NetSuiteRequestError && error.status === 400;

/**
 * The connected NetSuite account: what Accounter reads from it, live, and what it writes to it.
 * Nothing is stored here. Lists are memoized for the operation, so asking for one twice reads it
 * once.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class NetSuiteProvider {
  private subsidiaries: Promise<NetSuiteSubsidiary[]> | null = null;
  private employees: Promise<NetSuiteEmployee[]> | null = null;
  private expenseCategories: Promise<NetSuiteExpenseCategory[]> | null = null;
  private currencyCodes: Promise<Map<string, string>> | null = null;

  constructor(private client: NetSuiteClientProvider) {}

  /** The account ID of the saved credentials; fails when there are none */
  public getAccountId(): Promise<string> {
    return this.client.getAccountId();
  }

  /** The account ID of the saved credentials, or null when the business has none */
  public findAccountId(): Promise<string | null> {
    return this.client.findAccountId();
  }

  public getSubsidiaries(): Promise<NetSuiteSubsidiary[]> {
    this.subsidiaries ??= this.client
      .suiteQl(SUBSIDIARIES_QUERY)
      .then(rows => rows.map(toSubsidiary));
    return this.subsidiaries;
  }

  public getEmployees(): Promise<NetSuiteEmployee[]> {
    this.employees ??= this.client.suiteQl(EMPLOYEES_QUERY).then(rows => rows.map(toEmployee));
    return this.employees;
  }

  public getExpenseCategories(): Promise<NetSuiteExpenseCategory[]> {
    this.expenseCategories ??= this.client
      .suiteQl(EXPENSE_CATEGORIES_QUERY)
      .then(rows => rows.map(toExpenseCategory));
    return this.expenseCategories;
  }

  public async getExpenseReports(
    fromDate: string,
    toDate: string,
  ): Promise<NetSuiteExpenseReport[]> {
    const rows = await this.client.suiteQl(expenseReportsQuery(fromDate, toDate));
    return rows.map(toExpenseReport);
  }

  /** The expense lines of a report, read from its record (SuiteQL does not serve them) */
  public async getExpenseLines(expenseReportId: string): Promise<NetSuiteExpenseLine[]> {
    const [report, currencyCodes] = await Promise.all([
      this.client.getExpenseReport(expenseReportId),
      this.getCurrencyCodes(),
    ]);
    return (report.expense?.items ?? [])
      .map(line => toExpenseLine(expenseReportId, line, currencyCodes))
      .sort((a, b) => a.line - b.line);
  }

  /** The Travel Records (Israeli localization) with the given ids */
  public async getTravelRecords(ids: readonly string[]): Promise<NetSuiteTravelRecord[]> {
    if (ids.length === 0) {
      return [];
    }
    const rows = await this.client.suiteQl(travelRecordsQuery([...new Set(ids)]));
    return rows.map(toTravelRecord);
  }

  /** The Travel Records of trips that took place, at least in part, within the range */
  public async getTravelRecordsBetween(
    fromDate: string,
    toDate: string,
  ): Promise<NetSuiteTravelRecord[]> {
    const rows = await this.client.suiteQl(travelRecordsBetweenQuery(fromDate, toDate));
    return rows.map(toTravelRecord);
  }

  public async getAccounts(): Promise<NetSuiteAccountRecord[]> {
    return (await this.client.suiteQl(ACCOUNTS_QUERY)).map(toAccountRecord);
  }

  /** The given accounts, with what decides how companies of the group owe each other on them */
  public async getGroupAccounts(
    ids: readonly string[],
  ): Promise<Map<string, NetSuiteGroupAccount>> {
    const rows = await this.queryByIds(ids, groupAccountsQuery);
    return new Map(rows.map(toGroupAccount).map(account => [account.id, account]));
  }

  /** The customers, or the vendors, that stand for companies of the group, as far as they may be seen */
  public async getGroupPartners(kind: 'customer' | 'vendor'): Promise<NetSuiteGroupPartner[]> {
    try {
      return (await this.client.suiteQl(groupPartnersQuery(kind))).map(toGroupPartner);
    } catch (error) {
      if (!isHiddenRecord(error)) {
        throw error;
      }
      return [];
    }
  }

  /**
   * The tax codes of the account. Reading them takes a permission of its own; without it these are
   * the ones that transactions already use, and `complete` is false.
   */
  public async getTaxCodes(): Promise<{ taxCodes: NetSuiteTaxCode[]; complete: boolean }> {
    try {
      const rows = await this.client.suiteQl(TAX_CODES_QUERY);
      return { taxCodes: rows.map(toTaxCode), complete: true };
    } catch (error) {
      if (!isHiddenRecord(error)) {
        throw error;
      }
      const rows = await this.client.suiteQl(USED_TAX_CODES_QUERY);
      return { taxCodes: toUsedTaxCodes(rows), complete: false };
    }
  }

  /**
   * The forms that each kind of record can be made with. NetSuite tells them for a record of some
   * subsidiary or payee. A kind of record that the role may not write has none.
   */
  public async getForms(): Promise<NetSuiteForm[]> {
    const [subsidiaries, employees] = await Promise.all([
      this.getSubsidiaries(),
      this.getEmployees(),
    ]);
    const subsidiary = subsidiaries.find(({ isElimination }) => !isElimination);
    const payee = employees.find(({ isInactive }) => !isInactive);
    const forms = await Promise.all([
      this.formsOf('EXPENSE_REPORT', 'expenseReport'),
      subsidiary
        ? this.formsOf('JOURNAL_ENTRY', 'journalEntry', { subsidiary: { id: subsidiary.id } })
        : [],
      payee ? this.formsOf('BILL_PAYMENT', 'vendorPayment', { entity: { id: payee.id } }) : [],
    ]);
    return forms.flat();
  }

  private async formsOf(
    recordType: NetSuiteFormRecord,
    type: NetSuiteWritableRecord,
    dependsOn?: NetSuiteRecordBody,
  ): Promise<NetSuiteForm[]> {
    try {
      const options = await this.client.getSelectOptions(type, 'customForm', dependsOn);
      return options.map(({ id, refName }) => ({ id, name: refName, recordType }));
    } catch (error) {
      if (!(error instanceof NetSuiteRequestError)) {
        throw error;
      }
      // records can be made without a chosen form, so this is no reason to stop
      log('warn', 'netsuite-forms-not-read', { recordType, error: serializeError(error) });
      return [];
    }
  }

  /** The posted lines that belong to a trip, of transactions dated within the range */
  public async getTravelLines(fromDate: string, toDate: string): Promise<NetSuitePostedLine[]> {
    return (await this.client.suiteQl(travelLinesQuery(fromDate, toDate))).map(toPostedLine);
  }

  /**
   * Everything posted for these Travel Records, whatever its date, and what Accounter sent to move
   * their costs that still waits for an approval
   */
  public async getLinesOfTravelRecords(
    travelRecordIds: readonly string[],
  ): Promise<NetSuitePostedLine[]> {
    return (await this.queryByIds(travelRecordIds, linesOfTravelRecordsQuery)).map(toPostedLine);
  }

  /**
   * What a travel report is made of, within the range: the lines of trips and of expense reports,
   * and those on accounts that only trips use
   */
  public async getTravelReportLines(
    fromDate: string,
    toDate: string,
    travelAccountIds: readonly string[],
  ): Promise<NetSuitePostedLine[]> {
    const query = travelReportLinesQuery(fromDate, toDate, travelAccountIds);
    return (await this.client.suiteQl(query)).map(toPostedLine);
  }

  /** Whether a record is still there; fails for one that the role may not see */
  public recordExists(type: NetSuiteWritableRecord, id: string): Promise<boolean> {
    return this.client.recordExists(type, id);
  }

  /**
   * The transactions NetSuite has under these external ids. One that was voided keeps its external
   * id: NetSuite says yes to whatever is sent under it, and changes nothing.
   */
  public async findSentTransactions(
    externalIds: readonly string[],
  ): Promise<Map<string, { id: string; isVoided: boolean }>> {
    const rows = await this.queryByIds(externalIds, transactionsByExternalIdQuery);
    return new Map(
      rows.map(row => [
        requiredText(row, 'externalid'),
        { id: requiredText(row, 'id'), isVoided: flag(row, 'voided') },
      ]),
    );
  }

  /** The entries that Accounter made to move the costs of a trip, voided ones included */
  public async getEntriesOfTrip(tripId: string): Promise<NetSuiteTripEntry[]> {
    return (await this.client.suiteQl(entriesOfTripQuery(tripId))).map(toTripEntry);
  }

  /** Every line of the journal entries within the range that owe someone on the payable account */
  public async getPayableJournalLines(
    payableAccountId: string,
    fromDate: string,
    toDate: string,
  ): Promise<NetSuitePostedLine[]> {
    const query = payableJournalLinesQuery(payableAccountId, fromDate, toDate);
    return (await this.client.suiteQl(query)).map(toPostedLine);
  }

  /** Where the given transactions stand; one that was deleted in NetSuite is not in the result */
  public async getTransactionStates(
    ids: readonly string[],
  ): Promise<Map<string, NetSuiteTransactionState>> {
    return toTransactionStates(await this.queryByIds(ids, transactionStatesQuery));
  }

  /**
   * How many receipts NetSuite counts each of these documents as in the detailed VAT file. Empty when
   * it cannot tell, as in an account without the field: that is no reason not to read the rest.
   */
  public async getReceiptCounts(ids: readonly string[]): Promise<Map<string, number>> {
    try {
      return toReceiptCounts(await this.queryByIds(ids, receiptCountsQuery));
    } catch (error) {
      // NetSuite answers 500 for a field it does not have
      if (!(error instanceof NetSuiteRequestError)) {
        throw error;
      }
      log('warn', 'netsuite-receipt-counts-not-read', { error: serializeError(error) });
      return new Map();
    }
  }

  /** The invoices customers of a subsidiary, or of all of them, have not paid in full */
  public async getOpenInvoices(subsidiaryId: string | null): Promise<OpenDocument[]> {
    return (await this.client.suiteQl(openInvoicesQuery(subsidiaryId))).map(toOpenDocument);
  }

  /** What customers of a subsidiary, or of all of them, ordered and were not billed for in full */
  public async getOpenOrders(subsidiaryId: string | null): Promise<OpenDocument[]> {
    return (await this.client.suiteQl(openOrdersQuery(subsidiaryId))).map(toOpenDocument);
  }

  /** Everything posted that the business still owes, not on hold, due by the given day if any */
  public async getOpenPayables(dueBy: string | null): Promise<NetSuitePayable[]> {
    return (await this.client.suiteQl(openPayablesQuery({ dueBy }))).map(toPayable);
  }

  /** What is still owed of the given transactions, also when their payment is on hold */
  public async getOpenPayablesOf(transactionIds: readonly string[]): Promise<NetSuitePayable[]> {
    const rows = await this.queryByIds(transactionIds, ids =>
      openPayablesQuery({ transactionIds: ids }),
    );
    return rows.map(toPayable);
  }

  /** What the given vendors and employees owe back and nobody set off yet, as far as it may be seen */
  public async getUnusedCredits(entityIds: readonly string[]): Promise<NetSuiteUnusedCredit[]> {
    return (await this.queryByIds(entityIds, unusedCreditsQuery))
      .map(toUnusedCredit)
      .filter(({ amount }) => amount > 0);
  }

  /** Where the given vendors and employees are paid, by their internal ids */
  public async getPayees(ids: readonly string[]): Promise<Map<string, NetSuitePayee>> {
    const [vendors, employees, certificates] = await Promise.all([
      this.queryByIds(ids, vendorPayeesQuery),
      this.queryByIds(ids, employeePayeesQuery),
      this.getWithholdingCertificates(ids),
    ]);
    const byVendor = certificates && Map.groupBy(certificates, certificate => certificate.vendorId);
    const payees = [
      ...vendors.map(row =>
        toPayee(row, false, byVendor && (byVendor.get(requiredText(row, 'id')) ?? [])),
      ),
      ...employees.map(row => toPayee(row, true)),
    ];
    return new Map(payees.map(payee => [payee.id, payee]));
  }

  /** The withholding certificates of the vendors, or null when the role may not read them */
  private async getWithholdingCertificates(
    vendorIds: readonly string[],
  ): Promise<NetSuiteWithholdingCertificate[] | null> {
    try {
      const rows = await this.queryByIds(vendorIds, withholdingCertificatesQuery);
      return rows.map(toWithholdingCertificate);
    } catch (error) {
      if (!isHiddenRecord(error)) {
        throw error;
      }
      return null;
    }
  }

  /** Creates the record, or updates the one Accounter sent before under the same external id */
  public upsertRecord(
    type: NetSuiteWritableRecord,
    externalId: string,
    body: NetSuiteRecordBody,
    options?: { replaceSublists?: readonly string[] },
  ): Promise<string> {
    return this.client.upsertRecord(type, externalId, body, options);
  }

  /** NetSuite's id of each currency, by its code */
  public async getCurrencyIds(): Promise<Map<string, string>> {
    return new Map([...(await this.getCurrencyCodes())].map(([id, code]) => [code, id]));
  }

  private async queryByIds(ids: readonly string[], query: (ids: readonly string[]) => string) {
    const pages = await Promise.all(
      inChunks([...new Set(ids)]).map(chunk => this.client.suiteQl(query(chunk))),
    );
    return pages.flat();
  }

  private getCurrencyCodes(): Promise<Map<string, string>> {
    this.currencyCodes ??= this.client
      .suiteQl(CURRENCIES_QUERY)
      .then(rows => new Map(rows.map(row => [String(row.id), String(row.symbol)])));
    return this.currencyCodes;
  }
}
