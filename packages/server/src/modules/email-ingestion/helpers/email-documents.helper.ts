import { DocumentType } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  comparisonKind,
  serialNumberKey,
} from '../../documents/helpers/possible-duplicates.helper.js';
import type { IInsertDocumentsParams } from '../../documents/types.js';

/**
 * Two rules for the documents of one email, applied after OCR and before they are saved. OCR reads
 * one file at a time, so it cannot see what these rules look at: the other files of the email, and
 * what the supplier sent before.
 */

/** A nullable text as pgtyped types the parameters of an insert. */
type OptionalText = string | null | void;

/** A document of an email, ready to insert, with what the rules need to know about it. */
export type EmailDocument = {
  params: IInsertDocumentsParams['documents'][number];
  /** The name of the file, as the gateway sent it */
  filename: string | null;
  /** The invoice number printed on the document, whatever its type and serial number */
  invoiceNumber: string | null;
};

/** The name the gateway gives the PDF it renders from the body of an email (`html-to-pdf.ts`). */
export const EMAIL_BODY_FILENAME = 'body.pdf';

function withNote(text: OptionalText, note: string): string {
  return [text, note].filter(Boolean).join('; ');
}

const cents = (amount: number) => Math.round(Math.abs(amount) * 100);

/** Known on both, and different */
const contradict = (a: OptionalText, b: OptionalText) => !!a && !!b && a !== b;

/**
 * Whether two files of one email are the same paper: the same kind, serial number, total and
 * currency, all of them known, and sides that do not contradict.
 *
 * It is stricter than the possible-duplicate warning (`possible-duplicates.helper.ts`), because
 * nobody confirms the result: two documents without a number are left to that warning.
 */
function isSamePaper({ params: a }: EmailDocument, { params: b }: EmailDocument): boolean {
  const kind = comparisonKind(a.documentType ?? 'UNPROCESSED');
  const serial = serialNumberKey(a.serialNumber ?? null);
  return (
    kind !== null &&
    kind === comparisonKind(b.documentType ?? 'UNPROCESSED') &&
    serial !== null &&
    serial === serialNumberKey(b.serialNumber ?? null) &&
    a.amount != null &&
    b.amount != null &&
    cents(a.amount) === cents(b.amount) &&
    !!a.currencyCode &&
    a.currencyCode === b.currencyCode &&
    !contradict(a.creditorId, b.creditorId) &&
    !contradict(a.debtorId, b.debtorId)
  );
}

/**
 * Marks the extra copies of a document in one email as OTHER, so the charge counts it once. An
 * email often carries the same invoice twice: as an attachment, and as the body the gateway
 * renders to a PDF.
 *
 * The supplier's own file is kept over the rendered body, and the first of the files otherwise. An
 * invoice and the receipt for it are of different kinds, so both are kept. The extra copy is still
 * saved, with everything that was read from it.
 */
export function markExtraCopies(documents: readonly EmailDocument[]): EmailDocument[] {
  const isBody = (document: EmailDocument) => document.filename === EMAIL_BODY_FILENAME;
  const byPreference = [
    ...documents.filter(document => !isBody(document)),
    ...documents.filter(isBody),
  ];

  const kept: EmailDocument[] = [];
  const extra = new Set<EmailDocument>();
  for (const document of byPreference) {
    if (kept.some(other => isSamePaper(other, document))) {
      extra.add(document);
    } else {
      kept.push(document);
    }
  }

  return documents.map(document =>
    extra.has(document)
      ? {
          ...document,
          params: {
            ...document.params,
            documentType: DocumentType.Other,
            remarks: withNote(
              document.params.remarks,
              `another copy of ${document.params.serialNumber} from the same email`,
            ),
          },
        }
      : document,
  );
}

/** An earlier invoice, invoice-receipt or receipt of the supplier. */
export type SupplierDocument = {
  type: string;
  serial_number: string | null;
  /** YYYY-MM-DD */
  date: string | null;
  total_amount: number | null;
  currency_code: string | null;
  charge_id: string | null;
};

/** A receipt that may be the supplier's only document for the payment. */
export type LoneReceipt = {
  document: EmailDocument;
  supplierId: string;
  invoiceNumber: string;
  date: TimelessDateString;
};

/**
 * The receipt of an email that holds nothing else of use, when it names the invoice it is for, its
 * supplier and its date. Null for any other email. Whether it is also the invoice is then up to
 * what the supplier sent before: see {@link isSuppliersOnlyDocument}.
 *
 * Call it after {@link markExtraCopies}: a receipt with a copy of itself is still alone. A document
 * that could not be read is not ignored, since it may be the invoice.
 */
export function findLoneReceipt(
  documents: readonly EmailDocument[],
  ownerId: string,
): LoneReceipt | null {
  const [document, ...others] = documents.filter(
    ({ params }) => params.documentType !== DocumentType.Other,
  );
  if (!document || others.length > 0 || document.params.documentType !== DocumentType.Receipt) {
    return null;
  }
  const { creditorId: supplierId, date } = document.params;
  const invoiceNumber = document.invoiceNumber?.trim();
  // a receipt the business issued itself has the business as its creditor
  if (!supplierId || supplierId === ownerId || !date || !serialNumberKey(invoiceNumber)) {
    return null;
  }
  return { document, supplierId, invoiceNumber: invoiceNumber!, date };
}

/** An invoice and the receipt for it are this close to each other, in days. */
const INVOICE_TO_RECEIPT_DAYS = 14;
/** How far back the supplier's documents say how it bills today, in days. Suppliers change that. */
export const SUPPLIER_HISTORY_DAYS = 180;

const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/** Whether a receipt and an invoice are two documents of one payment */
function arePaired(receipt: SupplierDocument, invoice: SupplierDocument): boolean {
  if (receipt.charge_id && receipt.charge_id === invoice.charge_id) {
    return true;
  }
  return (
    receipt.total_amount != null &&
    invoice.total_amount != null &&
    cents(receipt.total_amount) === cents(invoice.total_amount) &&
    receipt.currency_code === invoice.currency_code &&
    !!receipt.date &&
    !!invoice.date &&
    Math.abs(daysBetween(receipt.date, invoice.date)) <= INVOICE_TO_RECEIPT_DAYS
  );
}

/**
 * Whether the supplier sends one document for a payment, so that its receipt is the invoice too.
 *
 * The receipt alone cannot tell. A receipt of a supplier that also sends an invoice names the
 * invoice in the same way, and the two can arrive in separate emails, in either order. So this asks
 * for evidence in the supplier's recent documents (`SUPPLIER_HISTORY_DAYS`), and a supplier without
 * any keeps its receipt as it was read:
 *
 * - none of them is the invoice of this payment;
 * - no earlier payment has both an invoice and a receipt;
 * - there is an earlier invoice-receipt or receipt, old enough that its invoice would have arrived.
 *   Invoices alone are no evidence: the supplier may have started to send receipts as well.
 */
export function isSuppliersOnlyDocument(
  { document, invoiceNumber, date }: LoneReceipt,
  history: readonly SupplierDocument[],
): boolean {
  const invoices = history.filter(({ type }) => type === 'INVOICE' || type === 'INVOICE_RECEIPT');
  const receipts = history.filter(({ type }) => type === 'RECEIPT');

  const thisReceipt: SupplierDocument = {
    type: 'RECEIPT',
    serial_number: document.params.serialNumber ?? null,
    date,
    total_amount: document.params.amount ?? null,
    currency_code: document.params.currencyCode ?? null,
    charge_id: null,
  };
  const invoiceKey = serialNumberKey(invoiceNumber);
  if (
    invoices.some(
      invoice =>
        serialNumberKey(invoice.serial_number) === invoiceKey ||
        // an invoice-receipt is complete as it is, so one of the same total is another payment
        (invoice.type === 'INVOICE' && arePaired(thisReceipt, invoice)),
    )
  ) {
    return false;
  }

  if (receipts.some(receipt => invoices.some(invoice => arePaired(receipt, invoice)))) {
    return false;
  }

  return history.some(
    ({ type, date: earlier }) =>
      type !== 'INVOICE' && !!earlier && daysBetween(earlier, date) > INVOICE_TO_RECEIPT_DAYS,
  );
}

/**
 * The receipt as an invoice-receipt: its serial number becomes the invoice number, which is what
 * the books and the duplicate check go by, and the receipt number moves to the description.
 */
export function asInvoiceReceipt({ document, invoiceNumber }: LoneReceipt): EmailDocument {
  const { params } = document;
  const receiptNumber = params.serialNumber?.trim();
  const keepReceiptNumber =
    !!receiptNumber &&
    serialNumberKey(receiptNumber) !== serialNumberKey(invoiceNumber) &&
    !params.description?.includes(receiptNumber);
  return {
    ...document,
    params: {
      ...params,
      documentType: DocumentType.InvoiceReceipt,
      serialNumber: invoiceNumber,
      description: keepReceiptNumber
        ? withNote(params.description, `Receipt number ${receiptNumber}`)
        : params.description,
    },
  };
}
