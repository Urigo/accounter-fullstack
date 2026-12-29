import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { resolveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { businessTransactionsSumFromLedgerRecords } from '../../financial-entities/resolvers/business-transactions-sum-from-ledger-records.resolver.js';
import { EmployeesProvider } from '../../salaries/providers/employees.provider.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import { SortCodesProvider } from '../../sort-codes/providers/sort-codes.provider.js';
import { templateNodes } from '../helpers/dynamic-report-template.helper.js';
import { dynamicReportSheets } from '../helpers/dynamic-report-xlsx.helper.js';
import { reportXlsxFile, xlsxFileName } from '../helpers/report-xlsx.helper.js';
import { salaryCostSheets } from '../helpers/salary-cost-xlsx.helper.js';
import {
  profitAndLossSheets,
  taxReportSheets,
  type StatementContext,
} from '../helpers/statement-xlsx.helper.js';
import { yearlyLedgerSheets } from '../helpers/yearly-ledger-xlsx.helper.js';
import { DynamicReportProvider } from '../providers/dynamic-report.provider.js';
import type { ReportsModule } from '../types.js';
import { profitAndLossReport } from './reports/profit-and-loss-report.resolver.js';
import { taxReport } from './reports/tax-report.js';
import { getYearlyLedger } from './reports/yearly-ledger-report.resolver.js';

/** Who may export a business's dynamic report: the roles in the typeDefs' `@requiresAnyRole`. */
const DYNAMIC_REPORT_ACCESS = {
  allowedRoles: ['business_owner', 'accountant'],
  subject: 'dynamic reports',
};

async function statementContext(injector: Injector): Promise<StatementContext> {
  const { ownerId, defaultLocalCurrency } = await injector
    .get(AdminContextProvider)
    .getVerifiedAdminContext();
  const [entities, sortCodes] = await Promise.all([
    injector.get(FinancialEntitiesProvider).getAllFinancialEntities(),
    injector.get(SortCodesProvider).getSortCodesByOwnerIdLoader.load(ownerId),
  ]);
  return { currency: defaultLocalCurrency, entities, sortCodes };
}

export const reportXlsxResolvers: ReportsModule.Resolvers = {
  Query: {
    yearlyLedgerReportXlsx: async (_, { year }, { injector }) => {
      const ledger = await getYearlyLedger(injector, year);
      const chargeIds = new Set(
        ledger.financialEntitiesInfo.flatMap(card =>
          card.records.map(record => record.ledgerRecord.charge_id),
        ),
      );
      const [charges, entities] = await Promise.all([
        injector.get(ChargesProvider).getChargeByIdLoader.loadMany([...chargeIds]),
        injector.get(FinancialEntitiesProvider).getAllFinancialEntities(),
      ]);
      return reportXlsxFile(
        `${ledger.id}-xlsx`,
        xlsxFileName('ledger', year),
        yearlyLedgerSheets({
          ledger,
          charges: charges.filter(
            (charge): charge is IGetChargesByIdsResult => !!charge && !(charge instanceof Error),
          ),
          entities,
        }),
      );
    },
    profitAndLossReportXlsx: async (_, args, context, info) => {
      const { report, reference } = await profitAndLossReport({}, args, context, info);
      const years = await Promise.all([report, ...reference]);
      return reportXlsxFile(
        `profit-and-loss-${args.reportYear}-xlsx`,
        xlsxFileName('profit_and_loss', args.reportYear),
        profitAndLossSheets(years, await statementContext(context.injector)),
      );
    },
    taxReportXlsx: async (_, args, context, info) => {
      const { report, reference } = await taxReport({}, args, context, info);
      const years = await Promise.all([report, ...reference]);
      return reportXlsxFile(
        `tax-report-${args.reportYear}-xlsx`,
        xlsxFileName('tax_report', args.reportYear),
        taxReportSheets(years, await statementContext(context.injector)),
      );
    },
    salaryCostReportXlsx: async (_, { year }, { injector }) => {
      const { ownerId, defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      const [records, entities] = await Promise.all([
        injector.get(SalariesProvider).getSalaryRecordsByEmployerAndYears(ownerId, [year]),
        injector.get(FinancialEntitiesProvider).getAllFinancialEntities(),
      ]);
      // By the ids on the salary records: `employees.employer` may be empty, and an employee found
      // by it alone would lose the start date.
      const employeeIds = [...new Set(records.map(record => record.employee_id))];
      const employees = (
        await Promise.all(
          employeeIds.map(id => injector.get(EmployeesProvider).getEmployeesByIdLoader.load(id)),
        )
      ).filter(employee => employee !== undefined);
      return reportXlsxFile(
        `salary-cost-${ownerId}-${year}-xlsx`,
        xlsxFileName('salary_cost', year),
        salaryCostSheets({ year, currency: defaultLocalCurrency, records, employees, entities }),
      );
    },
    dynamicReportXlsx: async (_, { name, fromDate, toDate, ownerId }, context, info) => {
      const { injector } = context;
      // Templates belong to the request's business; the ledger may be another business's.
      const [{ ownerId: templateOwnerId, defaultLocalCurrency: sumsCurrency }, ledgerOwnerId] =
        await Promise.all([
          injector.get(AdminContextProvider).getVerifiedAdminContext(),
          resolveReportOwner(injector, ownerId, 'read', DYNAMIC_REPORT_ACCESS),
        ]);
      const [report, currency] = await Promise.all([
        injector.get(DynamicReportProvider).getTemplate({ name, ownerId: templateOwnerId }),
        injector.get(ScopeProvider).getBusinessPreference(ledgerOwnerId, 'defaultLocalCurrency'),
      ]);
      if (!report) {
        throw new GraphQLError(`Report template "${name}" not found`);
      }
      if (!currency) {
        throw new GraphQLError(`No admin context is set for business ${ledgerOwnerId}`);
      }

      const [template, sums, entities, sortCodes] = await Promise.all([
        templateNodes(injector, report),
        // the same figures as the report on screen
        businessTransactionsSumFromLedgerRecords(
          {},
          { filters: { fromDate, toDate, ownerIds: [ledgerOwnerId] } },
          context,
          info,
        ),
        injector.get(FinancialEntitiesProvider).getAllFinancialEntities(),
        injector.get(SortCodesProvider).getSortCodesByOwnerIdLoader.load(ledgerOwnerId),
      ]);
      if (!('businessTransactionsSum' in sums)) {
        throw new GraphQLError('Error fetching business transactions summary from ledger records');
      }
      const businessSums = await Promise.all(sums.businessTransactionsSum);

      return reportXlsxFile(
        `dynamic-report-${report.owner_id}-${name}-${fromDate}-${toDate}-xlsx`,
        xlsxFileName(name, fromDate, toDate),
        dynamicReportSheets({
          template,
          balances: businessSums.map(sum => ({
            id: sum.businessId,
            // the sums keep the ledger's local amounts under the request's own currency
            balance: sum[sumsCurrency].total,
          })),
          entities,
          sortCodes,
          currency,
        }),
      );
    },
  },
};
