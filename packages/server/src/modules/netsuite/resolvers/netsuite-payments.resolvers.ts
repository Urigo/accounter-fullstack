import { todayTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import { netSuiteRecordUrl } from '../../app-providers/netsuite/netsuite-client.provider.js';
import { bookReader } from '../../employee-expenses/helpers/callers.helper.js';
import { netSuiteContext } from '../helpers/netsuite-context.helper.js';
import {
  batchTotals,
  cancelBatch,
  createBatch,
  createPaymentFile,
  openPayables,
  postBatch,
} from '../helpers/pay-batch.helper.js';
import type { NetSuitePayableType } from '../helpers/payables.helper.js';
import { withholdingOn } from '../helpers/payment-batch.helper.js';
import { NetSuitePaymentsProvider } from '../providers/netsuite-payments.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import type { NetsuiteModule } from '../types.js';

/** The record of NetSuite's REST API that each kind of payable is */
const PAYABLE_RECORDS = {
  BILL: 'vendorBill',
  EXPENSE_REPORT: 'expenseReport',
  JOURNAL_ENTRY: 'journalEntry',
} as const;

/** As it is written on a cheque: bank, branch and account */
function bankAccount(
  bankCode: string | null | undefined,
  branchNumber: string | null | undefined,
  accountNumber: string | null | undefined,
): string | null {
  return accountNumber ? [bankCode, branchNumber, accountNumber].filter(Boolean).join('/') : null;
}

/** Paying what is open in NetSuite */
export const netSuitePaymentsResolvers: NetsuiteModule.Resolvers = {
  Query: {
    netSuiteOpenPayables: async (_, { dueBy }, { injector }) =>
      openPayables(injector, await netSuiteContext(injector), dueBy),
    netSuitePaymentBatches: async (_, __, { injector }) => {
      const { businessId: ownerId } = await bookReader(injector);
      const accountId = await injector.get(NetSuiteProvider).findAccountId();
      return accountId ? injector.get(NetSuitePaymentsProvider).getBatches(ownerId, accountId) : [];
    },
  },
  Mutation: {
    createNetSuitePaymentBatch: async (_, { input }, { injector }) =>
      createBatch(injector, await netSuiteContext(injector), {
        name: input.name,
        paymentDate: input.paymentDate,
        method: input.method ?? 'MASAV',
        paymentAccountId: input.paymentAccountId ?? null,
        items: input.items.map(item => ({
          payableId: item.payableId,
          amount: item.amount ?? null,
          withholdingRate: item.withholdingRate ?? null,
        })),
      }),
    createNetSuitePaymentFile: async (_, { id }, { injector }) => {
      const { batch, bytes, paymentCount, totalAgorot, warnings } = await createPaymentFile(
        injector,
        await netSuiteContext(injector),
        id,
      );
      return {
        id,
        fileName: `masav_${batch.payment_date}.msv`,
        mimeType: 'application/octet-stream',
        encodedContent: Buffer.from(bytes).toString('base64'),
        paymentCount,
        total: totalAgorot / 100,
        warnings: warnings.map(({ message }) => message),
        batch,
      };
    },
    postNetSuitePaymentBatch: async (_, { id }, { injector }) =>
      postBatch(injector, await netSuiteContext(injector), id),
    cancelNetSuitePaymentBatch: async (_, { id }, { injector }) =>
      cancelBatch(injector, await netSuiteContext(injector), id),
  },
  NetSuitePayable: {
    id: payable => payable.id,
    legalName: payable => payable.payee?.legalName ?? null,
    isEmployee: payable => payable.payee?.isEmployee ?? payable.type === 'EXPENSE_REPORT',
    bankAccount: ({ payee }) =>
      bankAccount(payee?.bankCode, payee?.branchNumber, payee?.accountNumber),
    paymentMethod: payable => payable.payee?.paymentMethod ?? null,
    withholding: (payable, { on }) => withholdingOn(payable, on ?? todayTimelessDate()),
    netSuiteUrl: payable =>
      netSuiteRecordUrl(payable.accountId, PAYABLE_RECORDS[payable.type], payable.transactionId),
  },
  NetSuitePaymentBatch: {
    id: batch => batch.id,
    name: batch => batch.name,
    paymentDate: batch => batch.payment_date,
    method: batch => batch.method as 'MASAV' | 'OTHER',
    status: batch => batch.status as 'DRAFT' | 'FILE_CREATED' | 'POSTED' | 'CANCELLED',
    paymentAccountId: batch => batch.payment_account_id,
    fileCreatedAt: batch => batch.file_created_at,
    postedAt: batch => batch.posted_at,
    createdAt: batch => batch.created_at,
    totals: async (batch, _, { injector }) =>
      batchTotals(
        await injector.get(NetSuitePaymentsProvider).itemsByBatchLoader.load(batch.id),
      ).map(total => ({ id: `${batch.id}:${total.currency}`, ...total })),
    items: async (batch, _, { injector }) =>
      (await injector.get(NetSuitePaymentsProvider).itemsByBatchLoader.load(batch.id)).map(
        item => ({ ...item, netsuite_account_id: batch.netsuite_account_id }),
      ),
  },
  NetSuitePaymentItem: {
    id: item => item.id,
    type: item => item.transaction_type as NetSuitePayableType,
    number: item => item.transaction_number,
    dueDate: item => item.due_date,
    entityName: item => item.entity_name,
    legalName: item => item.legal_name,
    bankAccount: item => bankAccount(item.bank_code, item.branch_number, item.account_number),
    currency: item => item.currency,
    open: item => Number(item.open_amount),
    withholdingRate: item => Number(item.withholding_rate),
    withheld: item => Number(item.withholding_amount),
    amount: item => Number(item.amount),
    memo: item => item.memo,
    netSuiteUrl: item =>
      netSuiteRecordUrl(
        item.netsuite_account_id,
        PAYABLE_RECORDS[item.transaction_type as NetSuitePayableType],
        item.transaction_id,
      ),
    paymentUrl: item =>
      item.netsuite_payment_id
        ? netSuiteRecordUrl(item.netsuite_account_id, 'vendorPayment', item.netsuite_payment_id)
        : null,
    error: item => item.last_error,
  },
};
