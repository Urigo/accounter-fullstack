import type { Injector } from 'graphql-modules';
import { differenceInTimelessDays, formatFinancialAmount } from '../../../shared/helpers/index.js';
import { netSuiteRecordUrl } from '../../app-providers/netsuite/netsuite-client.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import { bookReader } from '../../employee-expenses/helpers/callers.helper.js';
import { generateLedgers } from '../../employee-expenses/helpers/generate-ledgers.helper.js';
import { EmployeeExpensesProvider } from '../../employee-expenses/providers/employee-expenses.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { chargeTripToCompany } from '../helpers/charge-company.helper.js';
import { expenseBooking } from '../helpers/expense-booking.helper.js';
import { documentWarning } from '../helpers/expense-documents.helper.js';
import { importExpenses, MAX_IMPORT_DAYS } from '../helpers/import-expenses.helper.js';
import { badInput, netSuiteContext } from '../helpers/netsuite-context.helper.js';
import { refreshLists, storedLists } from '../helpers/netsuite-lists.helper.js';
import { removeDocument } from '../helpers/remove-document.helper.js';
import { sendExcess } from '../helpers/send-excess.helper.js';
import {
  pushExpenseDocument,
  refreshDocuments,
  sendExpenses,
  type NetSuiteDocumentRecord,
} from '../helpers/send-expenses.helper.js';
import {
  NetSuiteExpenseDocumentsProvider,
  type NetSuiteDocumentRow,
} from '../providers/netsuite-expense-documents.provider.js';
import { NetSuiteSettingsProvider } from '../providers/netsuite-settings.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import type { NetsuiteModule } from '../types.js';

/** The documents as they are stored now, in the order of the ids; one that is gone is left out */
async function documentsByIds(
  injector: Injector,
  ids: readonly string[],
): Promise<NetSuiteDocumentRow[]> {
  const { documentByIdLoader } = injector.get(NetSuiteExpenseDocumentsProvider);
  const documents = await Promise.all(ids.map(id => documentByIdLoader.load(id)));
  return documents.filter(document => document !== undefined);
}

/** Employee expenses on their way to NetSuite and back */
export const netSuiteExpensesResolvers: NetsuiteModule.Resolvers = {
  Query: {
    netSuiteDocuments: async (_, { filters }, { injector }) => {
      const { businessId: ownerId } = await bookReader(injector);
      const accountId = await injector.get(NetSuiteProvider).findAccountId();
      if (!accountId) {
        return [];
      }
      return injector.get(NetSuiteExpenseDocumentsProvider).getDocuments(ownerId, accountId, {
        ...filters,
        openOnly: filters?.openOnly ?? false,
      });
    },
  },
  Mutation: {
    sendExpensesToNetSuite: async (_, { expenseIds, date }, { injector }) => {
      if (expenseIds.length === 0) {
        return [];
      }
      const context = await netSuiteContext(injector);
      const ids = await sendExpenses(injector, context, expenseIds, date ?? null);
      return documentsByIds(injector, ids);
    },
    sendExcessExpensesToNetSuite: async (_, { businessTripId }, { injector }) => {
      const context = await netSuiteContext(injector);
      const ids = await sendExcess(injector, context, businessTripId);
      return documentsByIds(injector, ids);
    },
    chargeBusinessTripToCompany: async (
      _,
      { businessTripId, subsidiaryId, employeeIds },
      { injector },
    ) => {
      const context = await netSuiteContext(injector);
      const ids = await chargeTripToCompany(injector, context, {
        tripId: businessTripId,
        companyId: subsidiaryId,
        employeeIds,
      });
      return documentsByIds(injector, ids);
    },
    resendNetSuiteDocument: async (_, { id }, { injector }) => {
      const context = await netSuiteContext(injector);
      const { ownerId } = context;
      const documents = injector.get(NetSuiteExpenseDocumentsProvider);
      const document = await documents.requireDocument(ownerId, id);
      if (document.source !== 'ACCOUNTER') {
        throw badInput('This document was made in NetSuite, so it can only be changed there');
      }
      if (document.paid_at) {
        throw badInput('This document was already paid in NetSuite, so it cannot be sent again');
      }
      if (document.purpose === 'EXPENSES') {
        await pushExpenseDocument(injector, context, id);
        await refreshDocuments(injector, context, [id]);
        const sent = await documents.documentByIdLoader.load(id);
        if (!sent) {
          throw badInput(
            'This document was voided in NetSuite, so it was removed from the list. Its expenses can be sent again',
          );
        }
        return sent;
      }
      const { business_trip_id: tripId, employee_id: employeeId } = document;
      if (!tripId) {
        throw badInput('The business trip of this document was deleted');
      }
      if (document.recharged_subsidiary_id) {
        await chargeTripToCompany(injector, context, {
          tripId,
          companyId: document.recharged_subsidiary_id,
          employeeIds: [employeeId],
        });
      } else {
        await sendExcess(injector, context, tripId, employeeId);
      }
      const sent = await documents.documentByIdLoader.load(id);
      if (!sent) {
        throw badInput(
          'There is nothing to move for this traveller any more and NetSuite has no such entry, so it was removed from the list',
        );
      }
      return sent;
    },
    refreshNetSuiteDocuments: async (_, __, { injector }) =>
      refreshDocuments(injector, await netSuiteContext(injector)),
    removeNetSuiteDocument: async (_, { id }, { injector }) => {
      await removeDocument(injector, await netSuiteContext(injector), id);
      return true;
    },
    setExpenseTaxCode: async (_, { expenseIds, taxCodeId }, { injector }) => {
      const context = await netSuiteContext(injector);
      const { ownerId } = context;
      if (taxCodeId && !(await storedLists(injector, context)).TAX_CODE.has(taxCodeId)) {
        throw badInput(
          'One of the choices is not in your NetSuite account, so refresh the lists and choose again',
        );
      }
      const expenses = injector.get(EmployeeExpensesProvider);
      const documents = injector.get(NetSuiteExpenseDocumentsProvider);
      return injector.get(TenantAwareDBClient).transaction(async client => {
        const locked = await expenses.lockExpenses(ownerId, expenseIds, client);
        for (const expense of locked) {
          const document = expense.netsuite_document_id
            ? await documents.lockDocument(ownerId, expense.netsuite_document_id, client)
            : null;
          if (expense.source === 'NETSUITE' || document?.sync_state === 'SYNCED') {
            throw badInput('This expense is already in NetSuite, so change its tax code there');
          }
        }
        await documents.setTaxCode(
          { ownerId, expenseIds: [...expenseIds], taxCodeId: taxCodeId ?? null },
          client,
        );
        return expenses.requireExpenses(ownerId, expenseIds, client);
      });
    },
    importNetSuiteExpenses: async (_, { fromDate, toDate }, context, info) => {
      const { injector } = context;
      if (fromDate > toDate) {
        throw badInput('The start date is after the end date');
      }
      if (differenceInTimelessDays(toDate, fromDate) + 1 > MAX_IMPORT_DAYS) {
        throw badInput(`Bring in at most ${MAX_IMPORT_DAYS} days at once`);
      }
      const netSuite = await netSuiteContext(injector);
      if (!netSuite.settings.listsRefreshedAt) {
        await refreshLists(injector, netSuite);
      }
      const result = await importExpenses(injector, netSuite, fromDate, toDate);
      await generateLedgers(context, result.chargeIds, info);
      return result;
    },
  },
  NetSuiteDocument: {
    id: document => document.id,
    recordType: document => document.record_type as NetSuiteDocumentRecord,
    purpose: document => document.purpose as 'EXPENSES' | 'EXCESS' | 'RECHARGE',
    source: document => document.source as 'ACCOUNTER' | 'NETSUITE',
    employeeId: document => document.employee_id,
    employeeName: async (document, _, { injector }) => {
      const employee = await injector
        .get(BusinessesProvider)
        .getBusinessByIdLoader.load(document.employee_id);
      return employee && !(employee instanceof Error) ? employee.name : '';
    },
    businessTripId: document => document.business_trip_id,
    businessTripName: async (document, _, { injector }) =>
      document.business_trip_id
        ? ((
            await injector
              .get(BusinessTripsProvider)
              .getBusinessTripsByIdLoader.load(document.business_trip_id)
          )?.name ?? null)
        : null,
    number: document => document.number,
    memo: document => document.memo,
    date: document => document.date,
    dueDate: document => document.due_date,
    chargedCompanyId: document => document.recharged_subsidiary_id,
    chargedCompanyName: async (document, _, { injector }) => {
      const { recharged_subsidiary_id: companyId } = document;
      if (!companyId) {
        return null;
      }
      const companies = await injector.get(NetSuiteSettingsProvider).subsidiariesLoader.load({
        ownerId: document.owner_id,
        netsuiteAccountId: document.netsuite_account_id,
      });
      return companies.find(company => company.netsuite_id === companyId)?.name ?? companyId;
    },
    total: document =>
      document.total_amount === null
        ? null
        : formatFinancialAmount(document.total_amount, document.currency),
    open: document =>
      document.open_amount === null
        ? null
        : formatFinancialAmount(document.open_amount, document.currency),
    syncState: document => document.sync_state as 'PENDING' | 'SYNCED' | 'FAILED',
    error: document => document.last_error,
    warning: documentWarning,
    netSuiteStatus: document => document.netsuite_status,
    paidAt: document => document.paid_at,
    netSuiteUrl: document =>
      document.netsuite_id
        ? netSuiteRecordUrl(
            document.netsuite_account_id,
            document.record_type === 'EXPENSE_REPORT' ? 'expenseReport' : 'journalEntry',
            document.netsuite_id,
          )
        : null,
    expenses: async (document, _, { injector }) =>
      (
        await injector.get(EmployeeExpensesProvider).expensesByNetSuiteDocumentLoader.load({
          ownerId: document.owner_id,
          documentId: document.id,
        })
      ).toReversed(),
  },
  EmployeeExpense: {
    netSuiteTaxCodeId: expense => expense.tax_code_id,
    netSuiteBooking: (expense, _, { injector }) => expenseBooking(injector, expense),
    netSuiteDocument: async (expense, _, { injector }) =>
      expense.netsuite_document_id
        ? ((await injector
            .get(NetSuiteExpenseDocumentsProvider)
            .documentByIdLoader.load(expense.netsuite_document_id)) ?? null)
        : null,
  },
};
