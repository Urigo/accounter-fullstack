import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { getIssuerCountryCode } from '../../foreign-securities/helpers/security-locality.helper.js';
import { loadReport1322Data } from '../../report-1322/helpers/report-1322-data.helper.js';
import {
  buildReport1322,
  DEFAULT_REPORT_1322_SETTINGS,
  type Report1322Company,
} from '../../report-1322/helpers/report-1322.helper.js';
import { Report1322Provider } from '../../report-1322/providers/report-1322.provider.js';
import { isForeignTaxAlone } from '../../reports/helpers/foreign-tax-withheld.helper.js';
import {
  collectHalfSecuritiesIncome,
  type SemiAnnualIncomeItem,
} from '../../reports/helpers/securities-semi-annual-report-data.helper.js';
import type { SecuritiesIncomeKind } from '../../reports/helpers/securities-semi-annual-report.helper.js';
import { countryAbroad } from './form-1323-cells.helper.js';
import type { Form1323Books } from './form-1323.helper.js';

/*
 * What form 1323 reads from the books: the year's dividends and interest of foreign securities, as
 * the semi-annual report reads them from the ledger, and the sales and losses of the forms 1322 of
 * assets abroad, with what a person typed on those forms.
 */

export type Report1323Input = {
  books: Form1323Books;
  /** Israeli tax the bank withheld on the same foreign dividends and interest, in shekels */
  israeliTax: Record<SecuritiesIncomeKind, number>;
  /** What may be missing or wrong in the dividends and interest */
  incomeIssues: string[];
  /** The checks of forms 1322 that fail: fields 439, 429 and 425 come from those forms */
  failedChecks1322: string[];
  /** Sales whose foreign tax could not be converted to shekels: field 429 lacks it */
  unconvertedTaxSales: string[];
  /** Sales foreign tax was withheld on that are not on a form 1322 of assets abroad */
  taxedSalesElsewhere: string[];
};

export type Report1323Source = {
  company: Report1322Company;
  /** The corporate tax rate of the year in percent; null when none is set */
  taxRate: number | null;
  input: Report1323Input;
};

function addTo(amounts: Map<string, number>, country: string, amount: number): void {
  amounts.set(country, (amounts.get(country) ?? 0) + amount);
}

function incomeOfKind(income: readonly SemiAnnualIncomeItem[], kind: SecuritiesIncomeKind) {
  const gross = new Map<string, number>();
  const foreignTax = new Map<string, number>();
  let israeliTax = 0;
  for (const item of income) {
    // TODO(form 1323, Q14): a security is foreign when its issuer is, wherever it is held
    if (item.kind === kind && item.locality === 'FOREIGN') {
      const country = countryAbroad(item.issuerCountry);
      addTo(gross, country, item.gross);
      addTo(foreignTax, country, item.foreignTaxWithheld);
      israeliTax += item.israeliTaxWithheld;
    }
  }
  return { gross, foreignTax, israeliTax };
}

export async function loadReport1323Source(
  injector: Injector,
  params: { ownerId: string; year: number },
): Promise<Report1323Source> {
  const { ownerId, year } = params;
  const adminContext = await injector
    .get(AdminContextProvider)
    .adminContextByOwnerIdLoader.load(ownerId);
  if (!adminContext) {
    throw new GraphQLError(`No admin context is set for business ${ownerId}`);
  }
  const [{ income, issues }, data1322, settings1322] = await Promise.all([
    collectHalfSecuritiesIncome(injector, {
      ownerId,
      period: { fromDate: `${year}-01-01` as const, toDate: `${year}-12-31` as const },
      adminContext,
      // as the foreign tax credit reads such a line, which the form is compared with
      isForeignTaxAlone,
    }),
    loadReport1322Data(injector, { ownerId, year }),
    injector.get(Report1322Provider).getSettings(ownerId, year),
  ]);
  const report1322 = buildReport1322({
    ...data1322,
    settings: settings1322 ?? DEFAULT_REPORT_1322_SETTINGS,
  });
  const dividends = incomeOfKind(income, 'DIVIDEND');
  const interest = incomeOfKind(income, 'INTEREST');

  const formsAbroad = report1322.forms.filter(form => form.foreignAsset);
  const saleIdsAbroad = new Set(formsAbroad.flatMap(form => form.rows.map(row => row.saleId)));
  const { sales, nonTradedSales, executionsById } = data1322.input.turnover;
  const turnover = new Map<string, number>();
  let foreignTaxOnSales = 0;
  const unconvertedTaxSales: string[] = [];
  const taxedSalesElsewhere: string[] = [];
  for (const sale of [...sales, ...nonTradedSales]) {
    const label = `${sale.security}, ${sale.tradeDate}`;
    if (!saleIdsAbroad.has(sale.id)) {
      if (sale.foreignTaxWithheld !== 0) {
        taxedSalesElsewhere.push(label);
      }
      continue;
    }
    const execution = executionsById.get(sale.id);
    addTo(
      turnover,
      countryAbroad(execution ? getIssuerCountryCode(execution) : null),
      sale.consideration,
    );
    if (sale.foreignTaxWithheld == null) {
      unconvertedTaxSales.push(label);
    } else {
      foreignTaxOnSales += sale.foreignTaxWithheld;
    }
  }
  const sumOfForms = (amount: (form: (typeof formsAbroad)[number]) => number) =>
    formsAbroad.reduce((total, form) => total + amount(form), 0);

  return {
    company: data1322.company,
    taxRate: data1322.taxRate,
    input: {
      books: {
        dividends: { gross: dividends.gross, foreignTax: dividends.foreignTax },
        interest: {
          gross: interest.gross,
          foreignTax: [...interest.foreignTax.values()].reduce((total, tax) => total + tax, 0),
        },
        sales: {
          total: sumOfForms(form => form.salesTotal),
          turnover,
          foreignTax: foreignTaxOnSales,
        },
        capitalLoss: sumOfForms(form => form.lossesCarriedForward),
      },
      israeliTax: { DIVIDEND: dividends.israeliTax, INTEREST: interest.israeliTax },
      incomeIssues: issues.map(issue => issue.message),
      failedChecks1322: report1322.checks
        .filter(check => check.status === 'FAIL')
        .map(check => check.message),
      unconvertedTaxSales,
      taxedSalesElsewhere,
    },
  };
}
