import { Injectable, Scope } from 'graphql-modules';
import { NetSuiteClientProvider } from '../../app-providers/netsuite/netsuite-client.provider.js';
import {
  CURRENCIES_QUERY,
  EMPLOYEES_QUERY,
  EXPENSE_CATEGORIES_QUERY,
  expenseReportsQuery,
  SUBSIDIARIES_QUERY,
  toEmployee,
  toExpenseCategory,
  toExpenseLine,
  toExpenseReport,
  toSubsidiary,
  toTravelRecord,
  travelRecordsQuery,
  type NetSuiteEmployee,
  type NetSuiteExpenseCategory,
  type NetSuiteExpenseLine,
  type NetSuiteExpenseReport,
  type NetSuiteSubsidiary,
  type NetSuiteTravelRecord,
} from '../helpers/netsuite.helper.js';

/**
 * The connected NetSuite account's data, read live. Nothing is stored: each read goes to NetSuite.
 * Lists are memoized for the operation, so a query that asks for one twice reads it once.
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

  public getAccountId(): Promise<string> {
    return this.client.getAccountId();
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

  private getCurrencyCodes(): Promise<Map<string, string>> {
    this.currencyCodes ??= this.client
      .suiteQl(CURRENCIES_QUERY)
      .then(rows => new Map(rows.map(row => [String(row.id), String(row.symbol)])));
    return this.currencyCodes;
  }
}
