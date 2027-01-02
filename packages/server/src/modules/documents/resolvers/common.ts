import { DocumentType } from '../../../shared/enums.js';
import { formatFinancialAmount } from '../../../shared/helpers/index.js';
import { isElsewhere } from '../helpers/stored-file-address.helper.js';
import { getDocumentValidationInfo } from '../helpers/validate-document.helper.js';
import { DocumentsProvider } from '../providers/documents.provider.js';
import { FilesProvider } from '../providers/files.provider.js';
import type { document_type, DocumentsModule } from '../types.js';

export const normalizeDocumentType = (type: document_type): DocumentType => {
  switch (type) {
    case 'CREDIT_INVOICE':
      return DocumentType.CreditInvoice;
    case 'INVOICE':
      return DocumentType.Invoice;
    case 'INVOICE_RECEIPT':
      return DocumentType.InvoiceReceipt;
    case 'OTHER':
      return DocumentType.Other;
    case 'PROFORMA':
      return DocumentType.Proforma;
    case 'RECEIPT':
      return DocumentType.Receipt;
    case 'UNPROCESSED':
      return DocumentType.Unprocessed;
    default:
      throw new Error(`Unknown document type: ${type}`);
  }
};

export const commonDocumentsFields: DocumentsModule.DocumentResolvers = {
  id: documentRoot => documentRoot.id,
  image: ({ file_id, owner_id, image_url }, _, { injector }) =>
    injector
      .get(FilesProvider)
      .addressOf({ fileId: file_id, ownerId: owner_id, recorded: image_url }, 1),
  file: ({ file_id, owner_id, file_url }, _, { injector }) =>
    isElsewhere(file_url)
      ? file_url
      : injector
          .get(FilesProvider)
          .addressOf({ fileId: file_id, ownerId: owner_id, recorded: file_url }),
  isReviewed: documentRoot => documentRoot.is_reviewed,
  documentType: documentRoot => normalizeDocumentType(documentRoot.type),
  description: documentRoot => documentRoot.description,
  remarks: documentRoot => documentRoot.remarks,
  ownerId: documentRoot => documentRoot.owner_id,
  possibleDuplicates: (documentRoot, _, { injector }) =>
    injector.get(DocumentsProvider).getPossibleDuplicatesByDocumentIdLoader.load(documentRoot.id),
};

export const commonFinancialDocumentsFields:
  | DocumentsModule.InvoiceResolvers
  | DocumentsModule.ReceiptResolvers
  | DocumentsModule.InvoiceReceiptResolvers
  | DocumentsModule.ProformaResolvers
  | DocumentsModule.UnprocessedResolvers
  | DocumentsModule.OtherDocumentResolvers = {
  serialNumber: documentRoot => documentRoot.serial_number ?? '',
  date: documentRoot => documentRoot.date,
  amount: documentRoot =>
    documentRoot.total_amount == null
      ? null
      : formatFinancialAmount(documentRoot.total_amount, documentRoot.currency_code),
  vat: documentRoot =>
    documentRoot.vat_amount == null
      ? null
      : formatFinancialAmount(documentRoot.vat_amount, documentRoot.currency_code),
  vatReportDateOverride: documentRoot => documentRoot.vat_report_date_override,
  noVatAmount: documentRoot =>
    documentRoot.no_vat_amount ? Number(documentRoot.no_vat_amount) : null,
  allocationNumber: documentRoot => documentRoot.allocation_number,
  exchangeRateOverride: documentRoot =>
    documentRoot.exchange_rate_override == null
      ? null
      : Number(documentRoot.exchange_rate_override),
};

// `validation` lives only on the FinancialDocument interface (and its concrete
// implementers), so it is kept separate from `commonFinancialDocumentsFields`,
// which is also spread into the non-financial Unprocessed/OtherDocument types.
export const commonFinancialDocumentValidationField:
  | DocumentsModule.InvoiceResolvers
  | DocumentsModule.ReceiptResolvers
  | DocumentsModule.InvoiceReceiptResolvers
  | DocumentsModule.ProformaResolvers
  | DocumentsModule.CreditInvoiceResolvers = {
  validation: (documentRoot, _, { injector }) => getDocumentValidationInfo(documentRoot, injector),
};

export const commonChargeFields: DocumentsModule.ChargeResolvers = {
  additionalDocuments: async (DbCharge, _, { injector }) => {
    if (!DbCharge.id) {
      return [];
    }
    try {
      const docs = await injector
        .get(DocumentsProvider)
        .getDocumentsByChargeIdLoader.load(DbCharge.id);
      return docs;
    } catch (e) {
      console.error(e);
      return [];
    }
  },
};
