import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { _DOLLAR_defs_Document } from '@accounter/green-invoice-graphql';
import type {
  DocumentDraft,
  DocumentIncomeRecord,
  DocumentIssueInput,
  DocumentLinkType,
  DocumentPaymentRecord,
  DocumentVatType,
  PaymentType,
  ResolversTypes,
} from '../../../__generated__/types.js';
import { Currency, DocumentType } from '../../../shared/enums.js';
import {
  addDaysToTimelessDate,
  addMonthsToTimelessDate,
  endOfTimelessMonth,
  maxTimelessDate,
  startOfTimelessMonth,
  timelessDateToTenantInstant,
  todayTimelessDate,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { AdminContext } from '../../admin-context/types.js';
import { GreenInvoiceClientProvider } from '../../app-providers/green-invoice-client.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { buildContractDocumentDescription } from '../../contracts/helpers/contracts.helper.js';
import type { IGetContractsByIdsResult } from '../../contracts/types.js';
import { FinancialAccountsProvider } from '../../financial-accounts/providers/financial-accounts.provider.js';
import { FinancialBankAccountsProvider } from '../../financial-accounts/providers/financial-bank-accounts.provider.js';
import type { IGetFinancialBankAccountsByIdsResult } from '../../financial-accounts/types.js';
import { parseStoredClientIntegrations } from '../../financial-entities/helpers/clients.helper.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { ClientsProvider } from '../../financial-entities/providers/clients.provider.js';
import {
  convertDocumentInputIntoGreenInvoiceInput,
  getVatTypeFromGreenInvoiceDocument,
  insertNewDocumentFromGreenInvoice,
} from '../../green-invoice/helpers/green-invoice.helper.js';
import type { IGetTransactionsByChargeIdsResult } from '../../transactions/types.js';
import { IssuedDocumentsProvider } from '../providers/issued-documents.provider.js';
import { normalizeDocumentType } from '../resolvers/common.js';
import type { IGetIssuedDocumentsByIdsResult } from '../types.js';

export async function getPaymentsFromTransactions(
  injector: Injector,
  transactions: IGetTransactionsByChargeIdsResult[],
): Promise<DocumentPaymentRecord[]> {
  const payments = await Promise.all(
    transactions.map(async transaction => {
      // get account
      const account = await injector
        .get(FinancialAccountsProvider)
        .getFinancialAccountByAccountIDLoader.load(transaction.account_id);
      if (!account) {
        throw new Error(`Account with ID ${transaction.account_id} not found`);
      }

      // get account type
      let type: PaymentType = 'OTHER';
      switch (account.type) {
        case 'BANK_ACCOUNT':
          type = 'WIRE_TRANSFER';
          break;
        case 'CREDIT_CARD':
          type = 'CREDIT_CARD';
          break;
      }

      let bankAccount: IGetFinancialBankAccountsByIdsResult | undefined = undefined;
      if (account.type === 'BANK_ACCOUNT') {
        bankAccount = await injector
          .get(FinancialBankAccountsProvider)
          .getFinancialBankAccountByIdLoader.load(account.id);
        if (!bankAccount) {
          throw new GraphQLError(
            `Bank account details not found for financial account ID "${account.id}"`,
          );
        }
      }

      // get further fields
      let paymentTypeSpecificAttributes: Partial<DocumentPaymentRecord> = {};
      switch (type as string) {
        case 'CHEQUE':
          paymentTypeSpecificAttributes = {
            //   chequeNum: _____,
          };
          break;
        case 'CREDIT_CARD':
          paymentTypeSpecificAttributes = {
            cardType: 'MASTERCARD', // TODO: add logic to support other card types
            cardNum: account.account_number,
            numPayments: 1,
            // assuming first payment is the transaction date (Unix seconds, at the tenant's midnight)
            firstPayment: timelessDateToTenantInstant(transaction.event_date).getTime() / 1000, // TODO: make sure Green Invoice uses this timestamp correctly, add some tests to validate our side
          };
          break;
        case 'WIRE_TRANSFER':
          paymentTypeSpecificAttributes = {
            bankName: bankAccount?.bank_number?.toString(),
            bankBranch: bankAccount?.branch_number?.toString(),
            bankAccount: account.account_number?.toString(),
          };
          break;
        case 'PAYMENT_APP':
          paymentTypeSpecificAttributes = {
            //   appType: _____,
            //   accountId: _____,
            //   transactionId: _____,
          };
          break;
        case 'OTHER':
          paymentTypeSpecificAttributes = {
            //   subType: _____,
            //   accountId: _____,
            //   transactionId: _____,
          };
          break;
        case 'PAYPAL':
          paymentTypeSpecificAttributes = {
            //   accountId: _____,
            //   transactionId: _____,
          };
          break;
        case 'CASH':
        case 'TAX_DEDUCTION':
        case 'OTHER_DEDUCTION':
          break;
      }

      const payment: DocumentPaymentRecord = {
        currency: transaction.currency as Currency,
        currencyRate: undefined,
        // The day the money arrived, as the document is dated (getDocumentDateOutOfTransactions)
        date: transaction.debit_date_override ?? transaction.debit_date ?? transaction.event_date,
        price: Number(transaction.amount),
        type,
        transactionId: transaction.id,
        accountId: account.id,
        ...paymentTypeSpecificAttributes,
      };
      return payment;
    }),
  );
  return payments;
}

export function getIncomeRecordsFromDocuments(
  greenInvoiceDocuments: _DOLLAR_defs_Document[],
): DocumentIncomeRecord[] {
  const incomes = greenInvoiceDocuments
    .map(greenInvoiceDocument => {
      return greenInvoiceDocument.income.filter(Boolean).map(originIncome => {
        if (!originIncome?.currency) {
          throw new Error('Income currency is missing');
        }
        const income: DocumentIncomeRecord = {
          description: originIncome.description,
          quantity: originIncome.quantity,
          price: originIncome.price,
          currency: originIncome.currency as Currency,
          currencyRate: undefined,
          vatRate: originIncome.vatRate,
          itemId: originIncome.itemId,
          vatType: getVatTypeFromGreenInvoiceDocument(greenInvoiceDocument.vatType),
        };
        return income;
      });
    })
    .flat();
  return incomes;
}

export function getTypeFromDocumentsAndTransactions(
  documents: { type: DocumentType }[],
  transactions: IGetTransactionsByChargeIdsResult[],
): DocumentType {
  if (!documents.length) {
    if (transactions.length) {
      return DocumentType.InvoiceReceipt;
    }
    return DocumentType.Proforma;
  }

  const documentsTypes = new Set<DocumentType>(documents.map(doc => doc.type));

  if (documentsTypes.size === 1) {
    switch (Array.from(documentsTypes)[0]) {
      case DocumentType.Invoice:
        return DocumentType.Receipt;
      case DocumentType.Proforma:
        return DocumentType.InvoiceReceipt;
    }
  }

  return DocumentType.Proforma;
}

/**
 * Resolves the type of a document drafted out of an issued one, and whether it cancels that
 * document. An invoice-receipt settles itself, so the only document to issue out of one is a credit
 * invoice; any other document gets the type deduced from it, unless a type is requested. A credit
 * invoice draft defaults to cancelling the document (the issue form can downgrade that to a plain
 * link for a partial credit). Green Invoice issues an invoice-receipt already closed, so one can be
 * credited while closed; an invoice must still be open, and nothing else can be credited.
 */
export function getDraftTypeOutOfIssuedDocument({
  documentId,
  documentType,
  status,
  requestedType,
}: {
  documentId: string;
  documentType: DocumentType;
  status: IGetIssuedDocumentsByIdsResult['status'];
  requestedType?: DocumentType | null;
}): { type: DocumentType; isCancellation: boolean } {
  const type =
    requestedType ??
    (documentType === DocumentType.InvoiceReceipt
      ? DocumentType.CreditInvoice
      : // with a document to go by, the deduced type doesn't depend on the charge's transactions
        getTypeFromDocumentsAndTransactions([{ type: documentType }], []));

  const isCancellation = type === DocumentType.CreditInvoice;
  if (!isCancellation) {
    if (status !== 'OPEN') {
      throw new GraphQLError(`Document with ID "${documentId}" is closed`);
    }
    return { type, isCancellation };
  }

  if (documentType !== DocumentType.Invoice && documentType !== DocumentType.InvoiceReceipt) {
    throw new GraphQLError(
      `Document with ID "${documentId}" can't be cancelled by a credit invoice - only invoices and invoice-receipts can`,
    );
  }
  const isCancellable =
    status === 'OPEN' || (documentType === DocumentType.InvoiceReceipt && status === 'CLOSED');
  if (!isCancellable) {
    throw new GraphQLError(
      `Document with ID "${documentId}" can't be cancelled - its status is ${status}`,
    );
  }
  return { type, isCancellation };
}

/**
 * Only a credit invoice cancels the documents it links to. The issue form lets the type change after
 * the draft set the link type, so a mismatch is rejected before it reaches Green Invoice.
 */
export function validateDocumentLinkType(
  input: Pick<DocumentIssueInput, 'type' | 'linkType'>,
): void {
  if (input.linkType === 'CANCEL' && input.type !== DocumentType.CreditInvoice) {
    throw new GraphQLError(
      `Only a credit invoice can cancel the documents it links to - got ${input.type}`,
    );
  }
}

export function filterAndHandleSwiftTransactions(
  originTransactions: IGetTransactionsByChargeIdsResult[],
  swiftBusinessId: string | null,
): IGetTransactionsByChargeIdsResult[] {
  const swiftTransactions: IGetTransactionsByChargeIdsResult[] = [];
  const incomeTransactions: IGetTransactionsByChargeIdsResult[] = [];

  for (const transaction of originTransactions) {
    if (swiftBusinessId && transaction.business_id === swiftBusinessId) {
      swiftTransactions.push(transaction);
    } else if (Number(transaction.amount) > 0) {
      incomeTransactions.push(transaction);
    }
  }

  if (swiftTransactions.length === 0) {
    return incomeTransactions;
  }

  if (swiftTransactions.length !== incomeTransactions.length) {
    throw new GraphQLError(
      `Unable to process transactions. Found ${incomeTransactions.length} income transactions but ${swiftTransactions.length} swift fee transactions`,
    );
  }

  // All fees are the same: no need to know which fee belongs to which income
  const swiftAmount = Number(swiftTransactions[0].amount);
  if (swiftTransactions.every(swift => Number(swift.amount) === swiftAmount)) {
    return incomeTransactions.map(income => applySwiftFee(income, swiftTransactions[0]));
  }

  const matches = matchSwiftFeesByDate(incomeTransactions, swiftTransactions);
  return incomeTransactions.map((income, index) =>
    applySwiftFee(income, swiftTransactions[matches[index]]),
  );
}

function applySwiftFee(
  income: IGetTransactionsByChargeIdsResult,
  swift: IGetTransactionsByChargeIdsResult,
): IGetTransactionsByChargeIdsResult {
  return {
    ...income,
    amount: (Number(income.amount) - Number(swift.amount)).toFixed(2),
  };
}

/** The date a transaction hit the account: its debit date, falling back to its event date. */
function getTransactionDebitDate(
  transaction: IGetTransactionsByChargeIdsResult,
): TimelessDateString {
  return transaction.debit_date_override ?? transaction.debit_date ?? transaction.event_date;
}

/**
 * Pairs each income transaction with a swift fee debited the same day as the income or a day before
 * it, and returns, per income index, the index of its matched swift transaction. Fees with the same
 * amount are interchangeable, so the pairing only has to be unique up to fee amount. Throws if no
 * full pairing exists, or if valid pairings disagree on the fee amount of any income.
 */
function matchSwiftFeesByDate(
  incomeTransactions: IGetTransactionsByChargeIdsResult[],
  swiftTransactions: IGetTransactionsByChargeIdsResult[],
): number[] {
  const matchError = new GraphQLError(
    "Unable to process transactions. Couldn't match swift fees to income transactions by date",
  );

  // candidates[i] = indexes of the swift transactions that may belong to income i
  const candidates = incomeTransactions.map(income => {
    const incomeDate = getTransactionDebitDate(income);
    const validDates = new Set([incomeDate, addDaysToTimelessDate(incomeDate, -1)]);
    return swiftTransactions.flatMap((swift, swiftIndex) =>
      validDates.has(getTransactionDebitDate(swift)) ? [swiftIndex] : [],
    );
  });

  const pairing = findFullPairing(candidates, swiftTransactions.length);
  if (!pairing) {
    throw matchError;
  }

  // The pairing is ambiguous if some income could take a fee of a different amount, while the rest
  // of the incomes still get paired
  const feeAmount = (swiftIndex: number) => Number(swiftTransactions[swiftIndex].amount);
  for (const [incomeIndex, swiftIndexes] of candidates.entries()) {
    const pairedAmount = feeAmount(pairing[incomeIndex]);
    for (const swiftIndex of swiftIndexes) {
      if (feeAmount(swiftIndex) === pairedAmount) continue;
      const forcedCandidates = candidates.map((otherSwiftIndexes, otherIncomeIndex) =>
        otherIncomeIndex === incomeIndex
          ? [swiftIndex]
          : otherSwiftIndexes.filter(otherSwiftIndex => otherSwiftIndex !== swiftIndex),
      );
      if (findFullPairing(forcedCandidates, swiftTransactions.length)) {
        throw matchError;
      }
    }
  }

  return pairing;
}

/**
 * Finds a one-to-one pairing of every income with one of its candidate swift transactions
 * (bipartite matching by augmenting paths). Returns, per income index, the paired swift index, or
 * `null` if no such pairing exists.
 */
function findFullPairing(candidates: number[][], swiftCount: number): number[] | null {
  const incomeOfSwift = new Array<number | undefined>(swiftCount).fill(undefined);

  const assign = (incomeIndex: number, visited: Set<number>): boolean => {
    for (const swiftIndex of candidates[incomeIndex]) {
      if (visited.has(swiftIndex)) continue;
      visited.add(swiftIndex);
      const currentIncome = incomeOfSwift[swiftIndex];
      if (currentIncome === undefined || assign(currentIncome, visited)) {
        incomeOfSwift[swiftIndex] = incomeIndex;
        return true;
      }
    }
    return false;
  };

  for (let incomeIndex = 0; incomeIndex < candidates.length; incomeIndex++) {
    if (!assign(incomeIndex, new Set())) {
      return null;
    }
  }

  const swiftOfIncome = new Array<number>(candidates.length);
  for (const [swiftIndex, incomeIndex] of incomeOfSwift.entries()) {
    if (incomeIndex !== undefined) {
      swiftOfIncome[incomeIndex] = swiftIndex;
    }
  }
  return swiftOfIncome;
}

export function getLinkedDocumentsAttributes(
  issuedDocuments: IGetIssuedDocumentsByIdsResult[],
  shouldCancel: boolean = false,
): Pick<DocumentDraft, 'linkedDocumentIds' | 'linkType'> {
  const linkedDocumentIds = issuedDocuments.map(doc => doc.external_id);
  let linkType: DocumentLinkType | undefined = undefined;
  if (linkedDocumentIds.length) {
    if (shouldCancel) {
      linkType = 'CANCEL';
    } else {
      linkType = 'LINK';
    }
  }
  return {
    linkedDocumentIds,
    linkType,
  };
}

/** A receipt-type document of a charge, as far as receipt coverage needs it. */
export type ChargeReceipt = {
  type: string;
  total_amount: number | null;
  currency_code: string | null;
  creditor_id: string | null;
};

const RECEIPT_TYPES = new Set<string>([DocumentType.Receipt, DocumentType.InvoiceReceipt]);

/** Amounts closer than this are the same amount: document totals are floats. */
const AMOUNT_TOLERANCE = 0.005;

/**
 * The income payments of a charge that no receipt covers yet, oldest first. A charge paid in parts
 * gets a receipt per payment, issued as each arrives (receipts are numbered in issue order and
 * dated by the payment), so a charge can have a receipt and still be waiting for another.
 *
 * `payments` are the charge's income lines with any SWIFT fee added back
 * ({@link filterAndHandleSwiftTransactions}), the amount the client paid and a receipt is drafted
 * for. `bankTransactions` are the charge's lines as the bank booked them, for the amount that
 * reached the account. A receipt may carry either, so the owner's receipts are matched to payments
 * in their currency in two steps:
 *
 * 1. A receipt for exactly one payment's amount (either of the two) covers that payment.
 * 2. The other receipts are added up and cover the oldest remaining payments their total reaches,
 *    as receipts are issued in payment order, each payment by the smaller of its two amounts; a
 *    total that reaches part of a payment leaves the rest of it waiting.
 *
 * A receipt in a currency none of the payments is in, or one with no amount or currency, cannot be
 * matched, so the charge is treated as covered: as it was before receipts were counted per payment.
 */
export function getPaymentsAwaitingReceipt(
  payments: IGetTransactionsByChargeIdsResult[],
  bankTransactions: IGetTransactionsByChargeIdsResult[],
  documents: ChargeReceipt[],
  ownerId: string,
): IGetTransactionsByChargeIdsResult[] {
  const receipts = documents.filter(
    doc => RECEIPT_TYPES.has(doc.type) && doc.creditor_id === ownerId,
  );
  const paymentCurrencies = new Set<string>(payments.map(payment => payment.currency));
  if (
    receipts.some(
      receipt =>
        receipt.total_amount == null ||
        !receipt.currency_code ||
        !paymentCurrencies.has(receipt.currency_code),
    )
  ) {
    return [];
  }

  const bankAmounts = new Map(bankTransactions.map(tx => [tx.id, Number(tx.amount)]));
  const remaining = [...payments]
    .sort(
      (a, b) =>
        getTransactionDebitDate(a).localeCompare(getTransactionDebitDate(b)) ||
        a.id.localeCompare(b.id),
    )
    .map(payment => {
      const paid = Number(payment.amount);
      return { payment, paid, booked: bankAmounts.get(payment.id) ?? paid, covered: false };
    });
  const sameAmount = (a: number, b: number) => Math.abs(a - b) < AMOUNT_TOLERANCE;

  // 1. Receipts for exactly one payment
  const pooled = new Map<string, number>();
  for (const receipt of receipts) {
    const amount = Math.abs(receipt.total_amount!);
    const match = remaining.find(
      item =>
        !item.covered &&
        item.payment.currency === receipt.currency_code &&
        (sameAmount(amount, item.paid) || sameAmount(amount, item.booked)),
    );
    if (match) {
      match.covered = true;
    } else {
      pooled.set(receipt.currency_code!, (pooled.get(receipt.currency_code!) ?? 0) + amount);
    }
  }

  // 2. The rest, oldest payment first
  const awaiting: IGetTransactionsByChargeIdsResult[] = [];
  for (const item of remaining) {
    if (item.covered) {
      continue;
    }
    // A payment counts by the smaller of its two amounts here, so this step agrees with comparing
    // totals, as the charges filter does (withPaymentsAwaitingReceipt)
    const pool = pooled.get(item.payment.currency) ?? 0;
    const least = Math.min(item.paid, item.booked);
    if (pool > least - AMOUNT_TOLERANCE) {
      pooled.set(item.payment.currency, pool - least);
      continue;
    }
    pooled.set(item.payment.currency, 0);
    awaiting.push(
      pool > AMOUNT_TOLERANCE
        ? { ...item.payment, amount: (item.paid - pool).toFixed(2) }
        : item.payment,
    );
  }
  return awaiting;
}

/** True when the charge has an invoice that the owner issued: what is left to issue is a receipt. */
export function hasOwnInvoice(documents: ChargeReceipt[], ownerId: string): boolean {
  return documents.some(doc => doc.type === DocumentType.Invoice && doc.creditor_id === ownerId);
}

/**
 * The owner's invoices of a charge that a receipt for its remaining payments settles: every one
 * with a serial number that no other document cancelled (a credit note that replaced it, say). An
 * invoice issued through Green Invoice comes with its issued record, for the link.
 */
export function getSettledOwnInvoices<
  T extends Pick<ChargeReceipt, 'type' | 'creditor_id'> & {
    id: string;
    serial_number: string | null;
  },
>(
  documents: T[],
  issuedDocuments: IGetIssuedDocumentsByIdsResult[],
  ownerId: string,
): { document: T; issued?: IGetIssuedDocumentsByIdsResult }[] {
  return documents.flatMap(document => {
    if (
      document.type !== DocumentType.Invoice ||
      document.creditor_id !== ownerId ||
      !document.serial_number
    ) {
      return [];
    }
    const issued = issuedDocuments.find(doc => doc.id === document.id);
    if (issued?.status === 'CANCELLED' || issued?.status === 'CANCELLED_BY_OTHER_DOC') {
      return [];
    }
    return [{ document, issued }];
  });
}

export function getDocumentDateOutOfTransactions(
  transactions: IGetTransactionsByChargeIdsResult[],
): TimelessDateString | undefined {
  // the latest debit date, overridden where it was, as the charges list sorts by it; if there are
  // none, use the current date
  return (
    maxTimelessDate(...transactions.map(tx => tx.debit_date_override ?? tx.debit_date)) ??
    todayTimelessDate()
  );
}

export async function deduceVatTypeFromBusiness(
  injector: Injector,
  locality: string,
  businessId?: string | null,
): Promise<DocumentVatType> {
  if (!businessId) return 'DEFAULT';

  const business = await injector.get(BusinessesProvider).getBusinessByIdLoader.load(businessId);
  if (!business) return 'DEFAULT';

  // Deduce VAT type based on business information
  if (business.country === locality && !business.exempt_dealer) {
    return 'MIXED';
  }

  return 'EXEMPT';
}

export function createRemarks(contract: IGetContractsByIdsResult): string {
  const remarks: string[] = [];
  if (contract.purchase_orders?.length) {
    const lastPo = contract.purchase_orders[contract.purchase_orders.length - 1];
    if (lastPo) {
      remarks.push(`PO: ${lastPo}`);
    }
  }
  if (contract.remarks) {
    remarks.push(contract.remarks);
  }
  return remarks.join(', ');
}

export const convertContractToDraft = async (
  injector: Injector,
  contract: IGetContractsByIdsResult,
  locality: AdminContext['locality'],
  issueMonth: TimelessDateString,
) => {
  const businessPromise = injector
    .get(BusinessesProvider)
    .getBusinessByIdLoader.load(contract.client_id);
  const clientPromise = injector.get(ClientsProvider).getClientByIdLoader.load(contract.client_id);
  const [business, client] = await Promise.all([businessPromise, clientPromise]);

  if (!business) {
    throw new GraphQLError(`Business ID="${contract.client_id}" not found`);
  }

  if (!client) {
    throw new GraphQLError(`Client not found for business ID="${contract.client_id}"`);
  }

  const greenInvoiceId = parseStoredClientIntegrations(client.integrations)?.greenInvoiceId;

  if (!greenInvoiceId) {
    throw new GraphQLError(`Green invoice match not found for business ID="${contract.client_id}"`);
  }

  const nextMonth = addMonthsToTimelessDate(issueMonth, 1);
  const monthStart = startOfTimelessMonth(nextMonth);
  const monthEnd = endOfTimelessMonth(nextMonth);

  const description = buildContractDocumentDescription(contract, issueMonth);

  const vatType = await deduceVatTypeFromBusiness(injector, locality, contract.client_id);

  const documentInput: ResolversTypes['DocumentDraft'] = {
    remarks: createRemarks(contract),
    description,
    type: normalizeDocumentType(contract.document_type),
    date: monthStart,
    dueDate: monthEnd,
    language: 'ENGLISH',
    currency: contract.currency as Currency,
    vatType,
    rounding: false,
    signed: true,
    client,
    income: [
      {
        description,
        quantity: 1,
        price: contract.amount,
        currency: contract.currency as Currency,
        // The line is taxed as the document is: local VAT for a local client only
        vatType,
      },
    ],
  };

  return documentInput;
};

/**
 * The linked documents (by Green Invoice ID) that are still open. One without a local record is
 * assumed open, so it is closed as before.
 */
async function getOpenLinkedDocumentIds(
  injector: Injector,
  externalIds: string[],
): Promise<string[]> {
  if (!externalIds.length) {
    return [];
  }
  const issuedDocuments = await injector
    .get(IssuedDocumentsProvider)
    .getIssuedDocumentsByExternalIdLoader.loadMany(externalIds);
  return externalIds.filter((_, index) => {
    const issuedDocument = issuedDocuments[index];
    return !issuedDocument || issuedDocument instanceof Error || issuedDocument.status === 'OPEN';
  });
}

export async function executeDocumentIssue(
  injector: Injector,
  adminBusinessId: string,
  initialInput: DocumentIssueInput,
  emailContent?: string,
  attachment = true,
  chargeId?: string,
  sendEmail = false,
) {
  // outside the try, which would replace the reason with a generic error
  validateDocumentLinkType(initialInput);

  // Once Green Invoice has issued the document, a failure here cannot undo that: the user must sync
  // it, not issue it again (which would issue a second, real document)
  let issuedAtGreenInvoice = false;
  try {
    const coreInput = await convertDocumentInputIntoGreenInvoiceInput(initialInput, injector);
    const input = {
      ...coreInput,
      client:
        !coreInput.client || sendEmail
          ? coreInput.client
          : {
              ...coreInput.client,
              emails: [], // if client exists, and sendEmail is false, we don't want to send emails
            },
      emailContent,
      attachment,
    };

    // A cancelling link makes Green Invoice cancel the linked documents on its own (and closing
    // one that is no longer open fails), so only plainly linked documents are closed here - and
    // only those still open: a partial credit links to an invoice-receipt that is already closed.
    const isCancellation = initialInput.linkType === 'CANCEL';
    const linkedDocumentIds = (coreInput.linkedDocumentIds ?? []).filter(
      (id): id is string => !!id,
    );
    const linkedDocumentIdsToClose = isCancellation
      ? []
      : await getOpenLinkedDocumentIds(injector, linkedDocumentIds);

    const document = await injector.get(GreenInvoiceClientProvider).addDocuments({ input });

    if (!document) {
      throw new GraphQLError('Failed to issue new document');
    }

    // validate all linked documents are closed
    await Promise.all(
      linkedDocumentIdsToClose.map(async id => {
        await injector
          .get(GreenInvoiceClientProvider)
          .closeDocument(id)
          .catch(e => {
            const message = `ERROR: Failed to close Green Invoice linked document with ID ${id}`;
            console.error(`${message}: ${e}`);
          });
      }),
    );

    if ('id' in document && document.id) {
      issuedAtGreenInvoice = true;
      const greenInvoiceDocument = await injector
        .get(GreenInvoiceClientProvider)
        .documentLoader.load(document.id);
      if (!greenInvoiceDocument) {
        console.error('Failed to fetch issued document from Green Invoice', document);
        throw new GraphQLError('Failed to issue new document');
      }

      // Insert the new issued document to the DB, and close (or mark as cancelled) its linked
      // documents in the same transaction: a failure in either stores none of it, and deletes the
      // file the insert uploaded.
      const newDocument = await insertNewDocumentFromGreenInvoice(
        injector,
        greenInvoiceDocument,
        adminBusinessId,
        chargeId,
        async (insertedDocument, client) => {
          if (!insertedDocument.charge_id) {
            console.error('New document does not have a charge ID', insertedDocument);
            throw new GraphQLError('Failed to issue new document');
          }

          // one statement at a time: they share the transaction's connection
          for (const id of isCancellation ? linkedDocumentIds : linkedDocumentIdsToClose) {
            await injector
              .get(IssuedDocumentsProvider)
              .updateIssuedDocumentByExternalId(
                {
                  externalId: id,
                  status: isCancellation ? 'CANCELLED_BY_OTHER_DOC' : 'CLOSED',
                },
                client,
              )
              .catch(e => {
                const message = `Failed to close linked document with ID ${id}`;
                console.error(`${message}: ${e}`);
                throw new Error(message);
              });
          }
        },
      );

      if (!newDocument.charge_id) {
        console.error('New document does not have a charge ID', newDocument);
        throw new GraphQLError('Failed to issue new document');
      }

      return injector.get(ChargesProvider).getChargeByIdLoader.load(newDocument.charge_id);
    }

    console.error('Document issue failed', document);
    throw new GraphQLError('Document issue failed');
  } catch (error) {
    console.error('Error issuing document:', error);
    if (issuedAtGreenInvoice) {
      throw new GraphQLError(
        'The document was issued in Green Invoice but could not be saved in Accounter. Sync the documents from Green Invoice to add it, and do not issue it again.',
      );
    }
    throw new GraphQLError('Error issuing document');
  }
}
