import { DocumentType } from '../../../shared/enums.js';
import type { document_type } from '../types.js';

const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  [DocumentType.Invoice]: 'Invoice',
  [DocumentType.Receipt]: 'Receipt',
  [DocumentType.InvoiceReceipt]: 'Invoice-receipt',
  [DocumentType.CreditInvoice]: 'Credit invoice',
  [DocumentType.Proforma]: 'Proforma',
  [DocumentType.Unprocessed]: 'Unprocessed document',
  [DocumentType.Other]: 'Document',
};

/**
 * The short name a deleted document leaves on the discussions that move up to its charge
 * (`discussions.removed_item_label`, `docs/charge-discussions/design.md` §6, L1): its type, serial
 * number and date, e.g. "Invoice 1042, 2026-03-01". What the document lacks is left out, so the
 * shortest label is its type alone.
 */
export function documentRemovedItemLabel(document: {
  type: document_type | null;
  serial_number: string | null;
  date: string | null;
}): string {
  const type = (document.type && DOCUMENT_TYPE_LABELS[document.type as DocumentType]) ?? 'Document';
  const serialNumber = document.serial_number?.trim();
  const name = serialNumber ? `${type} ${serialNumber}` : type;
  return document.date ? `${name}, ${document.date}` : name;
}
