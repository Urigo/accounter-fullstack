import { Injectable, Scope, type Injector } from 'graphql-modules';
import { addDaysToTimelessDate } from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { taxAdvancesRatesSchema } from '../../financial-entities/helpers/admin-businesses.helper.js';
import { AdminBusinessesProvider } from '../../financial-entities/providers/admin-businesses.provider.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import { PayrollRunsProvider } from '../../payroll/providers/payroll-runs.provider.js';
import {
  getPcn874Totals,
  transactionsFromVatReportRecords,
} from '../../reports/helpers/pcn.helper.js';
import { incompleteDocumentsOfTheMonth } from '../../reports/helpers/vat-report.helper.js';
import { getVatRecords } from '../../reports/resolvers/get-vat-records.resolver.js';
import {
  storedFinalModel,
  TaxAdjustmentDocumentProvider,
} from '../../tax-adjustment-document/providers/tax-adjustment-document.provider.js';
import type { BooksFacts } from '../helpers/facts.helper.js';
import {
  incompleteDocumentsNote,
  noBooksBalanceNote,
  noBooksFigureYetNote,
  noPayrollRunNote,
  noTaxableIncomeRowNote,
  taxDocumentNotFinalizedNote,
  unreadableReportNote,
} from '../helpers/notes.helper.js';
import type { BooksPeriodFigure } from '../helpers/periods.helper.js';
import { round2 } from '../helpers/rows.helper.js';
import type { AuthorityAccountKind } from '../helpers/views.helper.js';
import type { AuthorityAccountRecord } from './authority-records.provider.js';

/** What the books say the business owes an authority on a date. */
export interface BooksBalance {
  /** null when the books have no account to read it from; `note` then says why */
  balance: number | null;
  /** a whole English sentence, or null */
  note: string | null;
}

/** The periodic form of each kind of file, and whether the books can say what it should hold. */
export const PERIODIC_FORM: Partial<Record<AuthorityAccountKind, string>> = {
  VAT: 'VAT_PERIODIC',
  INCOME_TAX: 'INCOME_TAX_ADVANCE',
  WITHHOLDING: 'WITHHOLDING_102',
  NATIONAL_INSURANCE: 'NATIONAL_INSURANCE_102',
};

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

const number = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/**
 * The books' side of the comparison with the authorities: the balance of an authority's account
 * in the ledger, what the report of a period should hold, and the details of the business.
 *
 * Every figure is read the way the rest of Accounter reads it, so that a difference shown here
 * is a difference with what the VAT report, the payroll and the ledger screens show.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class AuthorityBooksProvider {
  private ledgerBalances = new Map<string, Promise<Map<string, number>>>();
  private periodFigures = new Map<string, Promise<BooksPeriodFigure>>();

  constructor(
    private adminContextProvider: AdminContextProvider,
    private adminBusinessesProvider: AdminBusinessesProvider,
    private ledgerProvider: LedgerProvider,
    private payrollRunsProvider: PayrollRunsProvider,
    private taxAdjustmentDocumentProvider: TaxAdjustmentDocumentProvider,
  ) {}

  /**
   * The counterparties in the books that stand for an authority's file: the businesses the
   * ledger books what is owed to it on, and the bank pays.
   */
  public async authorityBusinessIds(
    ownerId: string,
    kind: AuthorityAccountKind,
  ): Promise<string[]> {
    const context = await this.adminContextProvider.adminContextByOwnerIdLoader.load(ownerId);
    if (!context) return [];
    const ids: Array<string | null | undefined> = [];
    switch (kind) {
      case 'VAT':
        ids.push(context.authorities.vatBusinessId);
        break;
      case 'INCOME_TAX':
        ids.push(context.authorities.taxBusinessId);
        break;
      case 'WITHHOLDING':
        ids.push(
          context.salaries.taxDeductionsBusinessId,
          context.dividends.dividendWithholdingTaxBusinessId,
        );
        break;
      case 'NATIONAL_INSURANCE':
        ids.push(context.authorities.socialSecurityBusinessId);
        break;
      default:
        break;
    }
    return [...new Set(ids.filter((id): id is string => !!id))];
  }

  /** Each account's balance in the ledger at the end of a day: credit less debit. */
  private balancesAtEndOf(ownerId: string, date: string): Promise<Map<string, number>> {
    const key = `${ownerId}|${date}`;
    let balances = this.ledgerBalances.get(key);
    if (!balances) {
      balances = this.ledgerProvider
        .getLedgerBalancesBeforeDate({
          ownerId,
          // The ledger reads strictly before a date, so the end of a day is the day after.
          beforeDate: addDaysToTimelessDate(date as TimelessDateString, 1),
        })
        .then(
          rows =>
            new Map(
              rows
                .filter(row => row.entity_id)
                .map(row => [row.entity_id as string, Number(row.sum ?? 0)]),
            ),
        );
      this.ledgerBalances.set(key, balances);
      balances.catch(() => this.ledgerBalances.delete(key));
    }
    return balances;
  }

  /**
   * What the business owes on a file at the end of a day, by the ledger. A credit balance of the
   * authority's account is a debt to it, which is the sign the authority's own balance carries.
   */
  public async balanceOn(
    ownerId: string,
    kind: AuthorityAccountKind,
    date: string,
  ): Promise<BooksBalance> {
    const businessIds = await this.authorityBusinessIds(ownerId, kind);
    if (!businessIds.length) {
      return {
        balance: null,
        note: noBooksBalanceNote(),
      };
    }
    const balances = await this.balancesAtEndOf(ownerId, date);
    return {
      balance: round2(businessIds.reduce((sum, id) => sum + (balances.get(id) ?? 0), 0)),
      note: null,
    };
  }

  /**
   * What the report of one month should hold, by the books as they are now. Read once per
   * request: the VAT figure loads the documents of the whole month.
   */
  public monthFigure(
    ownerId: string,
    kind: AuthorityAccountKind,
    month: string,
    injector: Injector,
  ): Promise<BooksPeriodFigure> {
    const key = `${ownerId}|${kind}|${month}`;
    let figure = this.periodFigures.get(key);
    if (!figure) {
      figure = this.readMonthFigure(ownerId, kind, month, injector).catch(
        (error): BooksPeriodFigure => ({
          amountDue: null,
          figures: {},
          note: unreadableReportNote(month, error instanceof Error ? error.message : String(error)),
        }),
      );
      this.periodFigures.set(key, figure);
    }
    return figure;
  }

  private async readMonthFigure(
    ownerId: string,
    kind: AuthorityAccountKind,
    month: string,
    injector: Injector,
  ): Promise<BooksPeriodFigure> {
    if (kind === 'VAT') {
      const { income, expenses, incompleteDocuments } = await getVatRecords(
        { filters: { monthDate: `${month}-01` as TimelessDateString, financialEntityId: ownerId } },
        injector,
        { includeChargeBuckets: false },
      );
      const totals = getPcn874Totals(transactionsFromVatReportRecords([...income, ...expenses]));
      const incomplete = incompleteDocumentsOfTheMonth(incompleteDocuments).length;
      return {
        amountDue: totals.totalVat,
        figures: {
          outputTax: totals.taxableSalesVat,
          inputTaxEquipment: totals.equipmentInputsVat,
          inputTaxOther: totals.otherInputsVat,
        },
        note: incomplete ? incompleteDocumentsNote(incomplete, month) : null,
      };
    }

    if (kind === 'WITHHOLDING' || kind === 'NATIONAL_INSURANCE') {
      const run = await this.payrollRunsProvider.getPayrollRunByMonth(ownerId, month);
      const totals = (run?.totals ?? null) as { totals?: { form102?: unknown } } | null;
      const form102 = (totals?.totals?.form102 ?? null) as Record<string, unknown> | null;
      if (!run || run.status !== 'FINALIZED' || !form102) {
        return {
          amountDue: null,
          figures: {},
          note: noPayrollRunNote(month),
        };
      }
      if (kind === 'WITHHOLDING') {
        const incomeTax = number(form102.incomeTax) ?? 0;
        return { amountDue: round2(incomeTax), figures: { incomeTax }, note: null };
      }
      const figures = {
        nationalInsuranceEmployee: number(form102.nationalInsuranceEmployee) ?? 0,
        nationalInsuranceEmployer: number(form102.nationalInsuranceEmployer) ?? 0,
        healthInsurance: number(form102.healthInsurance) ?? 0,
      };
      return {
        amountDue: round2(
          number(form102.totalContributions) ??
            figures.nationalInsuranceEmployee +
              figures.nationalInsuranceEmployer +
              figures.healthInsurance,
        ),
        figures,
        note: null,
      };
    }

    return {
      amountDue: null,
      figures: {},
      note: noBooksFigureYetNote(),
    };
  }

  /** The taxable income of a year, by the tax adjustment document that was finalized for it. */
  public async taxableIncomeOfYear(
    ownerId: string,
    year: number,
  ): Promise<{ amount: number | null; note: string | null }> {
    const final = await this.taxAdjustmentDocumentProvider.getFinal(ownerId, year);
    if (!final) {
      return { amount: null, note: taxDocumentNotFinalizedNote(year) };
    }
    const row = storedFinalModel(final).table.rows.find(row => row.key === 'taxableIncome');
    return row?.figure
      ? { amount: row.figure.shown, note: null }
      : { amount: null, note: noTaxableIncomeRowNote(year) };
  }

  /** What Accounter holds about the business, as far as an authority has the same detail. */
  public async facts(account: AuthorityAccountRecord, today: string): Promise<BooksFacts> {
    const business = (await this.adminBusinessesProvider.getAdminBusinessByIdLoader.load(
      account.ownerId,
    )) as Record<string, unknown> | undefined;
    const rates = taxAdvancesRatesSchema.safeParse(business?.advance_tax_rates);
    const rateInForce = rates.success
      ? [...rates.data]
          .filter(rate => String(rate.date) <= today)
          .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0]
      : undefined;
    const taxId = text(business?.company_tax_id) ?? text(business?.vat_number);
    return {
      companyName: text(business?.name),
      taxId,
      deductionsFileNumber:
        text(business?.tax_nikuim_pinkas_number) ?? (taxId ? `${taxId}00` : null),
      assessingOffice: text(business?.tax_assessing_office),
      industryCode: text(business?.industry_code),
      occupationDescription: text(business?.occupation_description),
      businessType: text(business?.business_type),
      reportingMethod: text(business?.reporting_method),
      accountingMethod: text(business?.accounting_method),
      representativeName: text(business?.tax_representative_name),
      representativeLicense: text(business?.tax_representative_license),
      registrationDate: business?.registration_date
        ? String(
            business.registration_date instanceof Date
              ? business.registration_date.toISOString().slice(0, 10)
              : business.registration_date,
          )
        : null,
      mailingAddress: text(business?.mailing_address),
      booksAddress: text(business?.books_address),
      advanceRatePercent: rateInForce ? String(round2(Number(rateInForce.rate) * 100)) : null,
      reportingFrequency: account.reportingFrequency,
    };
  }

  /** The corporation number of a business, for the Companies Registrar. */
  public async corporationNumber(ownerId: string): Promise<string | null> {
    const business = (await this.adminBusinessesProvider.getAdminBusinessByIdLoader.load(
      ownerId,
    )) as Record<string, unknown> | undefined;
    return text(business?.company_tax_id) ?? text(business?.vat_number);
  }
}
