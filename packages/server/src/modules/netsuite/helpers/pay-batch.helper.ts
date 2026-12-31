import { randomUUID } from 'node:crypto';
import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import {
  generateMasavCreditFile,
  MasavValidationError,
  type MasavCreditFile,
} from '@accounter/masav-generator';
import { getLogger, serializeError } from '../../../observability/log.js';
import { todayTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { NetSuiteUnansweredError } from '../../app-providers/netsuite/netsuite-client.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { EmployeeExpensesProvider } from '../../employee-expenses/providers/employee-expenses.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { NetSuiteExpenseDocumentsProvider } from '../providers/netsuite-expense-documents.provider.js';
import {
  NetSuitePaymentsProvider,
  type NetSuitePaymentBatchRow,
  type NetSuitePaymentItemRow,
} from '../providers/netsuite-payments.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import { EXTERNAL_ID_PREFIX } from './external-ids.helper.js';
import { badInput, notSetUp, type NetSuiteContext } from './netsuite-context.helper.js';
import { storedFormIds } from './netsuite-forms.helper.js';
import { storedLists } from './netsuite-lists.helper.js';
import { PAYMENT_ACCOUNT_TYPES } from './netsuite-settings.helper.js';
import type { NetSuitePayable, NetSuitePayee } from './payables.helper.js';
import {
  isPaidElsewhere,
  masavInput,
  payableProblems,
  planPayments,
  vendorPaymentBody,
  withhold,
  withholdingOn,
  type NetSuitePaymentMethod,
  type PayableProblem,
  type PlannedPayment,
} from './payment-batch.helper.js';
import {
  failureMessage,
  netSuiteIdsOfPeople,
  refreshDocuments,
  requireCurrency,
} from './send-expenses.helper.js';
import { workInParts } from './work-in-parts.helper.js';

const { log } = getLogger(import.meta.url);

/** Something to pay, with who is paid and what stands in the way */
export type OpenPayable = NetSuitePayable & {
  accountId: string;
  payee: NetSuitePayee | undefined;
  /** what the payee owes back and nobody set off yet, in the same currency */
  unusedCredit: number;
  /** the payment batch it already waits in */
  batchName: string | null;
  problems: PayableProblem[];
};

/** Those that NetSuite still owes employees although Accounter knows of the money, by their id */
async function paidElsewhere(
  injector: Injector,
  { ownerId, accountId }: Pick<NetSuiteContext, 'ownerId' | 'accountId'>,
  payables: readonly NetSuitePayable[],
): Promise<Set<string>> {
  const [documents, people] = await Promise.all([
    injector
      .get(NetSuiteExpenseDocumentsProvider)
      .getDocuments(ownerId, accountId, { purpose: 'EXPENSES', unpaidOnly: true }),
    netSuiteIdsOfPeople(injector, { ownerId, accountId }),
  ]);
  const byTransaction = Map.groupBy(documents, document => document.netsuite_id);
  const matched = payables.flatMap(payable =>
    (byTransaction.get(payable.transactionId) ?? [])
      // an entry can owe several employees, and is a document of each
      .filter(document => people.get(document.employee_id)?.includes(payable.entityId))
      .map(document => ({ payable, documentId: document.id })),
  );
  if (matched.length === 0) {
    return new Set();
  }
  const paidBack = Map.groupBy(
    await injector.get(EmployeeExpensesProvider).getExpenses(ownerId, {
      netSuiteDocumentIds: matched.map(({ documentId }) => documentId),
      statuses: ['PAID'],
    }),
    expense => expense.netsuite_document_id,
  );
  return new Set(
    matched
      .filter(({ payable, documentId }) => isPaidElsewhere(payable, paidBack.get(documentId) ?? []))
      .map(({ payable }) => payable.id),
  );
}

async function describePayables(
  injector: Injector,
  context: NetSuiteContext,
  payables: readonly NetSuitePayable[],
): Promise<OpenPayable[]> {
  const { ownerId, accountId, settings } = context;
  // other subsidiaries of the same NetSuite account are other businesses
  const own = payables.filter(
    payable =>
      (!settings.subsidiaryId || payable.subsidiaryId === settings.subsidiaryId) &&
      (!settings.vendorPayableAccountId ||
        payable.type !== 'BILL' ||
        payable.payableAccountId === settings.vendorPayableAccountId),
  );
  const entityIds = own.map(payable => payable.entityId);
  const [payees, credits, waiting, paid, entryDueDates] = await Promise.all([
    injector.get(NetSuiteProvider).getPayees(entityIds),
    injector.get(NetSuiteProvider).getUnusedCredits(entityIds),
    injector.get(NetSuitePaymentsProvider).getOpenItems(ownerId, accountId),
    paidElsewhere(injector, context, own),
    injector.get(NetSuiteExpenseDocumentsProvider).getEntryDueDates(
      ownerId,
      accountId,
      own.filter(({ type }) => type === 'JOURNAL_ENTRY').map(payable => payable.transactionId),
    ),
  ]);
  const batchNames = new Map(
    waiting.map(item => [payableId(item.transaction_id, item.transaction_line), item.batch_name]),
  );
  return own.map(payable => {
    const payee = payees.get(payable.entityId);
    const batchName = batchNames.get(payable.id) ?? null;
    return {
      ...payable,
      dueDate: payable.dueDate ?? entryDueDates.get(payable.transactionId) ?? null,
      accountId,
      payee,
      unusedCredit:
        credits.find(
          credit =>
            credit.entityId === payable.entityId &&
            credit.subsidiaryId === payable.subsidiaryId &&
            credit.currency === payable.currency,
        )?.amount ?? 0,
      batchName,
      problems: payableProblems(payable, payee, {
        isInAnotherBatch: batchName !== null,
        isPaidElsewhere: paid.has(payable.id),
      }),
    };
  });
}

/** The id a payable is chosen by: its transaction and the line that owes */
export function payableId(transactionId: string, line: number | null): string {
  return `${transactionId}:${line ?? 0}`;
}

/** Everything that is due by a day, the most urgent first */
export async function openPayables(
  injector: Injector,
  context: NetSuiteContext,
  dueBy: TimelessDateString,
): Promise<OpenPayable[]> {
  // NetSuite goes by the date of an entry, which is never after the day it is due
  const payables = await injector.get(NetSuiteProvider).getOpenPayables(dueBy);
  return (await describePayables(injector, context, payables))
    .map(payable => ({ payable, day: payable.dueDate ?? payable.date }))
    .filter(({ day }) => day <= dueBy)
    .toSorted((a, b) => a.day.localeCompare(b.day))
    .map(({ payable }) => payable);
}

export type NewPaymentBatch = {
  name: string;
  paymentDate: TimelessDateString;
  method: NetSuitePaymentMethod;
  paymentAccountId: string | null;
  items: ReadonlyArray<{
    payableId: string;
    /** how much of what is owed to settle, before tax is withheld; all of it by default */
    amount: number | null;
    withholdingRate: number | null;
  }>;
};

const onHoldMessage = (document: string) =>
  `${document} is on payment hold in NetSuite, so take the hold off there or create a batch without it`;

/** What a person has to do before this can be in a bank file; null when nothing is in the way */
function refusalReason(problem: PayableProblem, payable: OpenPayable): string | null {
  const name = payable.entityName;
  switch (problem) {
    case 'IN_ANOTHER_BATCH':
      return `What is owed to ${name} is already in the payment batch "${payable.batchName}"`;
    case 'ALREADY_PAID':
      return `${name} already got this money back, so put it in a batch that is paid another way, which only tells NetSuite about it`;
    case 'OTHER_CURRENCY':
      return `${name} is owed ${payable.currency}, and a MASAV file pays shekels only`;
    case 'NO_BANK_ACCOUNT':
      return `${name} has no bank details in NetSuite, so add them there or leave them out`;
    case 'NO_TAX_ID':
      return `${name} has no valid ID or company number in NetSuite, so add it there or leave them out`;
    case 'OTHER_METHOD':
    case 'CERTIFICATE_UNREADABLE':
      // NetSuite only suggests a method, and a person may choose another one, or another rate
      return null;
  }
}

/**
 * Puts open bills and expenses into a batch, with what is owed and the bank details as they are in
 * NetSuite now. Nothing changes in NetSuite until the batch is posted.
 */
export async function createBatch(
  injector: Injector,
  context: NetSuiteContext,
  input: NewPaymentBatch,
): Promise<NetSuitePaymentBatchRow> {
  const { ownerId, userId, accountId, settings } = context;
  const name = input.name.trim();
  if (!name) {
    throw badInput('Give the payment batch a name');
  }
  if (name.length > 60) {
    throw badInput('The name of a payment batch has at most 60 characters');
  }
  if (input.items.length === 0) {
    throw badInput('Choose at least one bill or expense to pay');
  }
  const chosen = new Map(input.items.map(item => [item.payableId, item]));
  if (chosen.size !== input.items.length) {
    throw badInput('The same bill or expense was chosen twice');
  }
  if (input.method === 'MASAV' && input.paymentDate < todayTimelessDate()) {
    throw badInput('A MASAV file cannot pay on a day that has passed');
  }
  const paymentAccountId = input.paymentAccountId ?? settings.paymentAccountId;
  if (!paymentAccountId) {
    throw notSetUp('Choose the bank or clearing account that the payment is made from');
  }
  const { ACCOUNT } = await storedLists(injector, context);
  if (!PAYMENT_ACCOUNT_TYPES.has(ACCOUNT.get(paymentAccountId)?.accountType ?? '')) {
    throw badInput(
      'Payments can only be made from an account of the type Bank or Credit Card in NetSuite',
    );
  }

  const transactionIds = [...chosen.keys()].map(id => id.split(':')[0]!);
  if (!transactionIds.every(id => /^\d+$/.test(id))) {
    throw badInput('One of the chosen bills or expenses was not found, so load the list again');
  }
  const payables = new Map(
    (
      await describePayables(
        injector,
        context,
        await injector.get(NetSuiteProvider).getOpenPayablesOf(transactionIds),
      )
    ).map(payable => [payable.id, payable]),
  );

  const batchId = randomUUID();
  const items = [...chosen.values()].map(({ payableId: id, amount, withholdingRate }) => {
    const payable = payables.get(id);
    if (!payable) {
      throw badInput(
        'One of the chosen bills or expenses is no longer open in NetSuite, so load the list again',
      );
    }
    if (payable.isOnHold) {
      throw badInput(onHoldMessage(payable.number ?? payable.entityName));
    }
    const refusal = payable.problems
      .filter(problem => input.method === 'MASAV' || problem === 'IN_ANOTHER_BATCH')
      .map(problem => refusalReason(problem, payable))
      .find(reason => reason !== null);
    if (refusal) {
      throw badInput(refusal);
    }
    const gross = amount ?? payable.open;
    if (!(gross > 0) || gross > payable.open + 0.005) {
      throw badInput(
        `What is paid to ${payable.entityName} has to be above 0 and at most ${payable.open.toFixed(2)} ${payable.currency}, which is what is still owed`,
      );
    }
    const rate = withholdingRate ?? withholdingOn(payable, input.paymentDate).rate;
    if (!(rate >= 0 && rate < 100)) {
      throw badInput('The rate of withheld tax has to be from 0 to below 100 percent');
    }
    const { amount: net, withheld } = withhold(gross, rate);
    const { payee } = payable;
    return {
      batchId,
      ownerId,
      transactionType: payable.type,
      transactionId: payable.transactionId,
      transactionLine: payable.line,
      transactionNumber: payable.number,
      entityId: payable.entityId,
      entityName: payable.entityName,
      legalName: payee?.legalName ?? null,
      taxId: payee?.taxId ?? null,
      bankCode: payee?.bankCode ?? null,
      branchNumber: payee?.branchNumber ?? null,
      accountNumber: payee?.accountNumber ?? null,
      payableAccountId: payable.payableAccountId,
      subsidiaryId: payable.subsidiaryId,
      currency: payable.currency,
      dueDate: payable.dueDate,
      openAmount: payable.open,
      withholdingRate: rate,
      withholdingAmount: withheld,
      amount: net,
      memo: payable.memo,
    };
  });

  const payments = injector.get(NetSuitePaymentsProvider);
  return injector.get(TenantAwareDBClient).transaction(async client => {
    // one batch is made at a time, so that nothing is put into two of them
    await payments.lockBatches(ownerId, client);
    const waiting = await payments.getOpenItems(ownerId, accountId, client);
    if (waiting.some(item => chosen.has(payableId(item.transaction_id, item.transaction_line)))) {
      throw badInput(
        'One of the chosen bills or expenses was put into another payment batch in the meantime, so load the list again',
      );
    }
    const batch = await payments.insertBatch(
      {
        id: batchId,
        ownerId,
        netsuiteAccountId: accountId,
        name,
        paymentDate: input.paymentDate,
        paymentAccountId,
        method: input.method,
        createdBy: userId,
      },
      client,
    );
    if (!batch) {
      throw badInput(`There is already a payment batch named "${name}"`);
    }
    await payments.insertItems(items, client);
    return batch;
  });
}

function assertStatus(batch: NetSuitePaymentBatchRow): void {
  if (batch.status === 'CANCELLED') {
    throw badInput('This payment batch was cancelled');
  }
  if (batch.status === 'POSTED') {
    throw badInput('This payment batch is already in NetSuite');
  }
}

/** The batch, held for the scope, unless it is done or NetSuite is being told about it right now */
async function lockOpenBatch(
  injector: Injector,
  ownerId: string,
  id: string,
  client: PoolClient,
): Promise<NetSuitePaymentBatchRow> {
  const batch = await injector.get(NetSuitePaymentsProvider).lockBatch(ownerId, id, client);
  assertStatus(batch);
  if (batch.is_being_posted) {
    throw badInput(
      'NetSuite is being told about this payment batch at this moment, so try again in a few minutes',
    );
  }
  return batch;
}

/** What NetSuite owes by now of what a batch pays, which may have been paid or credited since */
const openNow = (injector: Injector, items: readonly NetSuitePaymentItemRow[]) =>
  injector.get(NetSuiteProvider).getOpenPayablesOf(items.map(item => item.transaction_id));

const documentOf = (item: NetSuitePaymentItemRow) => item.transaction_number ?? item.entity_name;

const settledBy = (item: NetSuitePaymentItemRow) =>
  Number(item.amount) + Number(item.withholding_amount);

type Misfit = {
  item: NetSuitePaymentItemRow;
  /** what it is in NetSuite by now; undefined when nothing is open there any more */
  payable: NetSuitePayable | undefined;
};

/** The first item that NetSuite would not settle as the batch does, if any */
function findMisfit(
  items: readonly NetSuitePaymentItemRow[],
  payables: readonly NetSuitePayable[],
): Misfit | undefined {
  return items
    .map(item => {
      const id = payableId(item.transaction_id, item.transaction_line);
      return { item, payable: payables.find(payable => payable.id === id) };
    })
    .find(
      ({ item, payable }) => !payable || payable.isOnHold || settledBy(item) > payable.open + 0.005,
    );
}

/** Throws unless NetSuite still owes all that these items of a batch pay */
async function assertStillOwed(
  injector: Injector,
  context: NetSuiteContext,
  items: readonly NetSuitePaymentItemRow[],
): Promise<void> {
  const payables = await openNow(injector, items);
  const misfit = findMisfit(items, payables);
  if (misfit) {
    const { item, payable } = misfit;
    if (payable?.isOnHold) {
      throw badInput(onHoldMessage(documentOf(item)));
    }
    throw badInput(
      `What is owed to ${item.entity_name} in NetSuite is now less than this batch pays, so cancel the batch and create a new one`,
    );
  }
  const paid = await paidElsewhere(injector, context, payables);
  const twice = items.find(item => paid.has(payableId(item.transaction_id, item.transaction_line)));
  if (twice) {
    throw badInput(
      `${twice.entity_name} already got back money that is in this batch, so cancel the batch and create a new one`,
    );
  }
}

export type PaymentFile = MasavCreditFile & { batch: NetSuitePaymentBatchRow };

/** The MASAV file of a batch, to upload at the bank. Making it again gives the same transfers */
export async function createPaymentFile(
  injector: Injector,
  context: NetSuiteContext,
  id: string,
): Promise<PaymentFile> {
  const { ownerId, accountId, settings } = context;
  const payments = injector.get(NetSuitePaymentsProvider);
  const batch = await payments.requireBatch(ownerId, accountId, id);
  if (batch.method !== 'MASAV') {
    throw badInput('This batch is not paid with a MASAV file');
  }
  if (batch.status !== 'POSTED') {
    assertStatus(batch);
  }
  const { masavInstitutionCode: institutionCode, masavSenderCode: senderCode } = settings;
  if (!institutionCode || !senderCode) {
    throw notSetUp('A MASAV file needs the institution and sender codes in the NetSuite settings');
  }
  const today = todayTimelessDate();
  if (batch.status !== 'POSTED' && batch.payment_date < today) {
    throw badInput(
      'The payment date of this batch has passed, so cancel it and create one with a later date',
    );
  }
  const items = await payments.getItems(id);
  // bills can be paid, credited or put on hold after they were chosen, and this is the last look
  await assertStillOwed(
    injector,
    context,
    items.filter(item => !item.netsuite_payment_id),
  );
  const business = await injector.get(BusinessesProvider).getBusinessByIdLoader.load(ownerId);
  const input = masavInput({
    institutionCode,
    senderCode,
    businessName: business?.hebrew_name || business?.name || '',
    paymentDate: batch.payment_date,
    today,
    items,
  });
  let file: MasavCreditFile;
  try {
    file = generateMasavCreditFile({ ...input, textEncoding: settings.masavTextEncoding });
  } catch (error) {
    if (error instanceof MasavValidationError) {
      throw masavRefusal(error, input.payments);
    }
    throw error;
  }
  if (batch.status === 'POSTED') {
    return { ...file, batch };
  }
  return injector.get(TenantAwareDBClient).transaction(async client => {
    await lockOpenBatch(injector, ownerId, id, client);
    return {
      ...file,
      batch: await payments.setStatus({ ownerId, id, status: 'FILE_CREATED' }, client),
    };
  });
}

/** The first problem of the file, told by the name of who it is about */
function masavRefusal(
  error: MasavValidationError,
  transfers: ReadonlyArray<{ beneficiaryName: string }>,
): GraphQLError {
  const [issue] = error.issues;
  const index = /payments\[(\d+)\]/.exec(issue?.path ?? '')?.[1];
  const who = index === undefined ? 'the business' : transfers[Number(index)]!.beneficiaryName;
  return badInput(
    `The MASAV file cannot be made because of the details of ${who}: ${issue?.message ?? error.message}`,
  );
}

const voidedMessage =
  'This payment was voided in NetSuite. Give up the rest of this batch here, and pay it in a new one';

/** Why NetSuite is not told about a payment that it would not book as the bank paid it */
function misfitMessage({ item, payable }: Misfit): string {
  const document = documentOf(item);
  if (!payable) {
    return `Nothing is open for ${document} in NetSuite any more: it was paid, credited or voided, or it waits for approval again. Put that right there and send again, or give up the rest of this batch here and enter the payment there by hand`;
  }
  if (payable.isOnHold) {
    return `NetSuite has ${document} on payment hold, and takes no payment for it. Take the hold off there and send again`;
  }
  const [settled, open] = [settledBy(item), payable.open].map(
    amount => `${amount.toFixed(2)} ${item.currency}`,
  );
  return `This batch paid ${settled} for ${document}, and only ${open} of it is still open in NetSuite. Undo there what was paid or credited in the meantime and send again, or give up the rest of this batch here and enter the payment there by hand`;
}

/**
 * Leaves out the payments that do not fit what is open in NetSuite, and keeps the reason. NetSuite
 * would take one of more than it owes and lower it in silence, first the tax that was withheld, so
 * that its books would not have what the bank paid. One for a bill that is paid or on hold it
 * refuses, with words that say neither.
 */
async function withoutMisfits(
  injector: Injector,
  ownerId: string,
  planned: readonly PlannedPayment[],
  payables: readonly NetSuitePayable[],
): Promise<PlannedPayment[]> {
  const fitting: PlannedPayment[] = [];
  for (const payment of planned) {
    const misfit = findMisfit(payment.items, payables);
    if (misfit) {
      await injector.get(NetSuitePaymentsProvider).setItemsResult({
        ownerId,
        ids: payment.items.map(({ id }) => id),
        netsuitePaymentId: null,
        error: misfitMessage(misfit),
      });
    } else {
      fitting.push(payment);
    }
  }
  return fitting;
}

/**
 * Sees which of the planned payments NetSuite has, also when its answer about them never arrived,
 * and keeps that. One that was voided there is not made a second time: whoever voided it decides how
 * it is paid.
 */
async function takeOverPayments(
  injector: Injector,
  ownerId: string,
  planned: readonly PlannedPayment[],
): Promise<{ standing: PlannedPayment[]; missing: PlannedPayment[] }> {
  const there = await injector
    .get(NetSuiteProvider)
    .findSentTransactions(planned.map(payment => payment.externalId));
  for (const { externalId, items } of planned) {
    const payment = there.get(externalId);
    if (payment) {
      await injector.get(NetSuitePaymentsProvider).setItemsResult({
        ownerId,
        ids: items.map(item => item.id),
        netsuitePaymentId: payment.isVoided ? null : payment.id,
        error: voidedMessage,
      });
    }
  }
  return {
    standing: planned.filter(({ externalId }) => there.get(externalId)?.isVoided === false),
    missing: planned.filter(({ externalId }) => !there.has(externalId)),
  };
}

/** Writes the payments of a batch that NetSuite does not have yet, as many as one request gets to */
async function postPayments(
  injector: Injector,
  context: NetSuiteContext,
  batch: NetSuitePaymentBatchRow,
): Promise<void> {
  const { ownerId, accountId } = context;
  const { id } = batch;
  const payments = injector.get(NetSuitePaymentsProvider);
  const netSuite = injector.get(NetSuiteProvider);

  const unpaid = (await payments.getItems(id)).filter(item => !item.netsuite_payment_id);
  // what waits goes before what was refused, which is tried again once nothing waits any more
  const waiting = unpaid.filter(item => !item.last_error);
  const items = waiting.length > 0 ? waiting : unpaid;
  // read before the payments are looked for, so that one of these that arrives in between is found
  // there, and does not look like somebody else's; and before any reason is cleared
  const payables = await openNow(injector, items);
  const [currencyIds, forms, { missing }] = await Promise.all([
    netSuite.getCurrencyIds(),
    storedFormIds(injector, context),
    takeOverPayments(injector, ownerId, planPayments(id, EXTERNAL_ID_PREFIX, items)),
  ]);
  if (waiting.length === 0 && missing.length > 0) {
    const ids = missing.flatMap(payment => payment.items.map(item => item.id));
    await payments.setItemsResult({ ownerId, ids, netsuitePaymentId: null, error: null });
  }
  const pay = async (payment: PlannedPayment) => {
    const ids = payment.items.map(item => item.id);
    try {
      const netsuitePaymentId = await netSuite.upsertRecord(
        'vendorPayment',
        payment.externalId,
        vendorPaymentBody(payment, {
          batchName: batch.name,
          paymentAccountId: batch.payment_account_id,
          formId: forms.BILL_PAYMENT,
          currencyId: requireCurrency(currencyIds, payment.currency),
          date: batch.payment_date,
        }),
      );
      await payments.setItemsResult({ ownerId, ids, netsuitePaymentId, error: null });
    } catch (error) {
      log('warn', 'netsuite-payment-not-posted', { batchId: id, error: serializeError(error) });
      await payments.setItemsResult({
        ownerId,
        ids,
        netsuitePaymentId: null,
        error: failureMessage(error),
        isUnanswered: error instanceof NetSuiteUnansweredError,
      });
    }
  };
  // NetSuite numbers the payments of an account, and gives two made at the same moment one number
  await workInParts(await withoutMisfits(injector, ownerId, missing, payables), pay, 1);

  // what was paid here may be the expenses of employees
  const paid = new Set(items.map(item => item.transaction_id));
  const documents = await injector
    .get(NetSuiteExpenseDocumentsProvider)
    .getDocuments(ownerId, accountId, { unpaidOnly: true });
  const paidDocuments = documents.filter(
    ({ netsuite_id }) => netsuite_id !== null && paid.has(netsuite_id),
  );
  if (paidDocuments.length > 0) {
    const ids = paidDocuments.map(document => document.id);
    try {
      await refreshDocuments(injector, context, ids);
    } catch (error) {
      // NetSuite has the payments, and the next refresh of the documents reads the same
      log('warn', 'netsuite-paid-documents-not-read', {
        batchId: id,
        error: serializeError(error),
      });
    }
  }
}

/**
 * Tells NetSuite that a batch was paid: one bill payment for each payee, on the batch's account and
 * date, with the tax that was withheld. A payment NetSuite refuses is kept with the reason and the
 * others go on; posting again sends only those that are missing, and never one twice. NetSuite is
 * told about one batch at a time, since it gives two payments made at the same moment one number.
 */
export async function postBatch(
  injector: Injector,
  context: NetSuiteContext,
  id: string,
): Promise<NetSuitePaymentBatchRow> {
  const { ownerId, accountId } = context;
  const payments = injector.get(NetSuitePaymentsProvider);
  const db = injector.get(TenantAwareDBClient);
  await payments.requireBatch(ownerId, accountId, id);
  const batch = await db.transaction(async client => {
    await payments.lockBatches(ownerId, client);
    const open = await lockOpenBatch(injector, ownerId, id, client);
    const other = await payments.nameOfBatchBeingPosted(
      { ownerId, netsuiteAccountId: accountId },
      client,
    );
    if (other) {
      throw badInput(
        `NetSuite is being told about the payment batch "${other}" at this moment, so try again in a few minutes`,
      );
    }
    await payments.setPosting({ ownerId, id, isPosting: true }, client);
    return open;
  });
  try {
    await postPayments(injector, context, batch);
  } finally {
    await payments.setPosting({ ownerId, id, isPosting: false });
  }
  return db.transaction(async client => {
    const locked = await payments.lockBatch(ownerId, id, client);
    const isPosted = (await payments.getItems(id, client)).every(item => item.netsuite_payment_id);
    return isPosted && locked.status !== 'POSTED'
      ? payments.setStatus({ ownerId, id, status: 'POSTED' }, client)
      : locked;
  });
}

/**
 * Lets go of what a batch did not pay in NetSuite, so that it can be paid another way. The payments
 * that NetSuite has stay, and the batch then counts as posted; one without any is cancelled. Nothing
 * changes in NetSuite.
 */
export async function cancelBatch(
  injector: Injector,
  { ownerId, accountId }: NetSuiteContext,
  id: string,
): Promise<NetSuitePaymentBatchRow> {
  const payments = injector.get(NetSuitePaymentsProvider);
  assertStatus(await payments.requireBatch(ownerId, accountId, id));
  // an attempt that failed here may have got through there, and a payment may be voided since
  const planned = planPayments(id, EXTERNAL_ID_PREFIX, await payments.getItems(id));
  const { standing, missing } = await takeOverPayments(injector, ownerId, planned);
  const missingItems = new Map(
    missing.flatMap(payment => payment.items.map(item => [item.id, item] as const)),
  );
  return injector.get(TenantAwareDBClient).transaction(async client => {
    await lockOpenBatch(injector, ownerId, id, client);
    const items = (await payments.getItems(id, client)).filter(item => missingItems.has(item.id));
    if (items.some(item => item.may_still_arrive)) {
      throw badInput(
        'NetSuite did not answer when it was told about this payment batch, so a payment may still arrive there. Try again in a few minutes',
      );
    }
    // somebody else may have posted one in the meantime
    const isPaid =
      standing.length > 0 ||
      items.some(
        item => item.netsuite_payment_id !== missingItems.get(item.id)!.netsuite_payment_id,
      );
    return payments.setStatus({ ownerId, id, status: isPaid ? 'POSTED' : 'CANCELLED' }, client);
  });
}

/** What a batch pays and withholds, for each currency in it */
export function batchTotals(
  items: ReadonlyArray<{ currency: string; amount: string; withholding_amount: string }>,
): Array<{ currency: string; amount: number; withheld: number }> {
  return [...Map.groupBy(items, item => item.currency)].map(([currency, own]) => ({
    currency,
    amount: roundedSum(own.map(item => item.amount)),
    withheld: roundedSum(own.map(item => item.withholding_amount)),
  }));
}

function roundedSum(values: readonly string[]): number {
  return Math.round(values.reduce((sum, value) => sum + Number(value) * 100, 0)) / 100;
}
