import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  assertBooksOpen,
  unbookExpense,
} from '../../employee-expenses/helpers/book-expense.helper.js';
import { EmployeeExpensesProvider } from '../../employee-expenses/providers/employee-expenses.provider.js';
import { NetSuiteExpenseDocumentsProvider } from '../providers/netsuite-expense-documents.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import { onItsWay, type NetSuiteContext } from './netsuite-context.helper.js';
import { isStillInNetSuite, rememberRecord } from './send-expenses.helper.js';

/** The invoice of an expense that came from NetSuite is numbered after its report and line */
export function importedInvoiceNumber(document: string, line: number): string {
  return `NS-${document}-${line}`;
}

function stillInNetSuite(): GraphQLError {
  return new GraphQLError('This document is still in NetSuite, so delete or void it there first', {
    extensions: { code: 'NETSUITE_DOCUMENT_EXISTS' },
  });
}

/**
 * Forgets a document that is not in NetSuite. The expenses of one that Accounter sent, or tried to,
 * can then be sent again. Those of one that was entered in NetSuite are deleted here together with
 * what was booked for them, since nothing stands behind them any more.
 */
export async function removeDocument(
  injector: Injector,
  { ownerId }: Pick<NetSuiteContext, 'ownerId'>,
  id: string,
): Promise<void> {
  const documents = injector.get(NetSuiteExpenseDocumentsProvider);
  const netSuite = injector.get(NetSuiteProvider);
  const document = await documents.requireDocument(ownerId, id);

  // a failed attempt may have reached NetSuite all the same, when only its answer was lost. It then
  // made a new record, also for a document whose first one was deleted there
  const mayBeAnother = document.source === 'ACCOUNTER' && document.sync_state !== 'SYNCED';
  const sent = mayBeAnother
    ? (await netSuite.findSentTransactions([document.external_id])).get(document.external_id)
    : undefined;
  const netsuiteId = sent?.id ?? document.netsuite_id;
  if (netsuiteId) {
    const state = (await netSuite.getTransactionStates([netsuiteId])).get(netsuiteId);
    const isThere = state
      ? !state.isVoided
      : await isStillInNetSuite(injector, document, netsuiteId);
    if (isThere) {
      if (netsuiteId !== document.netsuite_id) {
        await rememberRecord(injector, document, netsuiteId);
      }
      throw stillInNetSuite();
    }
  }
  if (document.source === 'ACCOUNTER') {
    if (!(await documents.deleteDocument(document))) {
      throw onItsWay();
    }
    injector.get(EmployeeExpensesProvider).clearCache();
    return;
  }

  const adminContext = injector.get(AdminContextProvider);
  await adminContext.getVerifiedAdminContext();
  const expenses = injector.get(EmployeeExpensesProvider);
  await injector.get(TenantAwareDBClient).transaction(async client => {
    const ledgerLock = await adminContext.getLedgerLockForWrite(client, ownerId);
    const locked = await documents.lockDocument(ownerId, id, client);
    const own = await expenses.getExpenses(ownerId, { netSuiteDocumentIds: [id] }, client);
    const lockedExpenses = await expenses.lockExpenses(
      ownerId,
      own.map(expense => expense.id),
      client,
    );
    for (const expense of lockedExpenses) {
      if (expense.current_status === 'PAID') {
        throw new GraphQLError(
          'An expense of this document was already paid back, so take that back first',
          { extensions: { code: 'EXPENSE_STATUS' } },
        );
      }
      assertBooksOpen(expense, ledgerLock);
      await unbookExpense(injector, expense, client);
      await expenses.deleteExpense(ownerId, expense.id, client);
    }
    await documents.deleteDocument(locked, client);
  });
}
