import { generateUniformFormatReport } from '@accounter/shaam-uniform-format-generator';
import { formatFinancialAmount, formatFinancialIntAmount } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { getEntryTypeByRecord } from '../helpers/pcn.helper.js';
import {
  accountsForUniformFormat,
  businessForUniformFormat,
  journalEntriesForUniformFormat,
  listForMessage,
  reconcileUniformFormat,
  uniformFormatNotBalancedError,
} from '../helpers/uniform-format.helper.js';
import type { ReportsModule } from '../types.js';
import {
  corporateTaxRulingComplianceReport,
  corporateTaxRulingComplianceReportDifferences,
} from './reports/corporate-tax-ruling-compliance-report.js';
import { irsCodesReport } from './reports/irs-codes-report.resolver.js';
import {
  profitAndLossReport,
  profitAndLossReportYearMapper,
  reportCommentaryRecordMapper,
  reportCommentarySubRecordMapper,
} from './reports/profit-and-loss-report.resolver.js';
import { taxReport, taxReportYearMapper } from './reports/tax-report.js';
import {
  vatReport,
  vatReportIncompleteDocumentMapper,
  vatReportRecordMapper,
  vatReportResultMapper,
} from './reports/vat-report.resolver.js';
import { yearlyLedgerReport } from './reports/yearly-ledger-report.resolver.js';

export const reportsResolvers: ReportsModule.Resolvers = {
  Query: {
    vatReport,
    profitAndLossReport,
    taxReport,
    corporateTaxRulingComplianceReport,
    yearlyLedgerReport,
    irsCodesReport,
    uniformFormat: async (_, { fromDate, toDate }, context, info) => {
      const { injector } = context;
      const accountsPromise = accountsForUniformFormat(context, info, fromDate, toDate).catch(
        err => {
          const message = `Failed to fetch accounts for uniform format: ${err.message}`;
          console.error(`${message}: ${err}`);
          throw new Error(message);
        },
      );
      const businessPromise = businessForUniformFormat(injector, fromDate, toDate).catch(err => {
        const message = `Failed to fetch main business info for uniform format: ${err.message}`;
        console.error(`${message}: ${err}`);
        throw new Error(message);
      });
      const journalEntriesPromise = journalEntriesForUniformFormat(
        injector,
        fromDate,
        toDate,
      ).catch(err => {
        const message = `Failed to fetch journal entries for uniform format: ${err.message}`;
        console.error(`${message}: ${err}`);
        throw new Error(message);
      });
      const [ledgerAccounts, business, journalEntries] = await Promise.all([
        accountsPromise,
        businessPromise,
        journalEntriesPromise,
      ]);

      // a file whose journal lines and accounts disagree is not handed out
      const { accounts, problems, warnings } = await reconcileUniformFormat(
        injector,
        journalEntries,
        ledgerAccounts,
      );
      if (problems.length > 0) {
        throw uniformFormatNotBalancedError(problems);
      }

      // generate files
      const report = generateUniformFormatReport(
        {
          journalEntries,
          accounts,
          business,
          documents: [],
          inventory: [],
        },
        { fileNameBase: '', validationMode: 'collect-all' },
      );

      if (report.summary.errors && report.summary.errors.length > 0) {
        throw new Error(
          `Uniform format report generation failed with validation errors: ${report.summary.errors
            .map(err => `${err.recordType}[${err.recordIndex}].${err.field}: ${err.message}`)
            .join(', ')}`,
        );
      }

      // return files as a response
      return {
        ini: report.iniText,
        bkmvdata: report.dataText,
        warnings: listForMessage(warnings),
      };
    },
  },
  VatReportResult: vatReportResultMapper,
  VatReportIncompleteDocument: vatReportIncompleteDocumentMapper,
  VatReportRecord: {
    ...vatReportRecordMapper,
    allocationNumber: raw => raw.allocationNumber ?? null,
    documentId: raw => raw.documentId,
    document: (raw, _, { injector }) =>
      injector
        .get(DocumentsProvider)
        .getDocumentsByIdLoader.load(raw.documentId)
        .then(document => document ?? null),
    chargeAccountantStatus: raw => raw.chargeAccountantStatus,
    chargeId: raw => raw.chargeId,
    amount: raw => formatFinancialAmount(raw.documentAmount, raw.currencyCode),
    business: (raw, _, { injector }) =>
      raw.businessId
        ? injector
            .get(FinancialEntitiesProvider)
            .getFinancialEntityByIdLoader.load(raw.businessId)
            .then(res => res ?? null)
        : null,
    chargeDate: raw => raw.chargeDate,
    documentDate: raw => raw.documentDate,
    documentSerial: raw => raw.documentSerial,
    image: raw => raw.documentUrl,
    localAmount: async (raw, _, { injector }) => {
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      return raw.eventLocalAmount
        ? formatFinancialAmount(raw.eventLocalAmount, defaultLocalCurrency)
        : null;
    },
    localVatAfterDeduction: async (raw, _, { injector }) => {
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      return raw.localVatAfterDeduction
        ? formatFinancialAmount(raw.localVatAfterDeduction, defaultLocalCurrency)
        : null;
    },
    roundedLocalVatAfterDeduction: async (raw, _, { injector }) => {
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      return raw.roundedVATToAdd
        ? formatFinancialIntAmount(raw.roundedVATToAdd, defaultLocalCurrency)
        : null;
    },
    taxReducedLocalAmount: async (raw, _, { injector }) => {
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      return raw.localAmountBeforeVAT
        ? formatFinancialIntAmount(Math.round(raw.localAmountBeforeVAT), defaultLocalCurrency)
        : null;
    },
    taxReducedForeignAmount: raw =>
      raw.foreignAmountBeforeVAT
        ? formatFinancialIntAmount(Math.round(raw.foreignAmountBeforeVAT), raw.currencyCode)
        : null,
    localVat: async (raw, _, { injector }) => {
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      return raw.localVat ? formatFinancialAmount(raw.localVat, defaultLocalCurrency) : null;
    },
    foreignVat: raw =>
      raw.foreignVat ? formatFinancialAmount(raw.foreignVat, raw.currencyCode) : null,
    foreignVatAfterDeduction: raw =>
      raw.foreignVatAfterDeduction
        ? formatFinancialAmount(raw.foreignVatAfterDeduction, raw.currencyCode)
        : null,
    vatNumber: (raw, _, { injector }) =>
      raw.businessId
        ? injector
            .get(BusinessesProvider)
            .getBusinessByIdLoader.load(raw.businessId)
            .then(entity => entity?.vat_number ?? null)
        : null,
    recordType: raw => getEntryTypeByRecord(raw),
    isProperty: raw => raw.isProperty,
  },
  CorporateTaxRulingComplianceReport: {
    id: report => report.id,
    year: report => report.year,
    totalIncome: report => report.totalIncome,
    businessTripRndExpenses: report => report.businessTripRndExpenses,
    foreignDevelopmentExpenses: report => report.foreignDevelopmentExpenses,
    foreignDevelopmentRelativeToRnd: report => report.foreignDevelopmentRelativeToRnd,
    localDevelopmentExpenses: report => report.localDevelopmentExpenses,
    localDevelopmentRelativeToRnd: report => report.localDevelopmentRelativeToRnd,
    researchAndDevelopmentExpenses: report => report.researchAndDevelopmentExpenses,
    rndRelativeToIncome: report => report.rndRelativeToIncome,
    differences: corporateTaxRulingComplianceReportDifferences,
  },
  ProfitAndLossReportYear: profitAndLossReportYearMapper,
  TaxReportYear: taxReportYearMapper,
  ReportCommentaryRecord: reportCommentaryRecordMapper,
  ReportCommentarySubRecord: reportCommentarySubRecordMapper,
};
