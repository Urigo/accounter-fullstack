import { Injector } from 'graphql-modules';
import { DocumentType } from '../../../shared/enums.js';
import { VatProvider } from '../../vat/providers/vat.provider.js';
import { DocumentsProvider } from '../providers/documents.provider.js';
import type { IGetAllDocumentsResult } from '../types.js';
import { isInvoice } from './common.helper.js';

export function validateDocumentVat(
  document: IGetAllDocumentsResult,
  vatValue: number,
  onError: (message: string) => void,
  requireVat: boolean = false,
): boolean {
  if (!document.total_amount) {
    onError(`Amount missing for invoice ID=${document.id}`);
    return false;
  }

  if (!document.vat_amount) {
    if (requireVat) {
      onError(`VAT amount missing for invoice ID=${document.id}`);
      return false;
    }
    return true;
  }

  const convertedVat = vatValue / (1 + vatValue);
  const tiplessTotalAmount =
    document.total_amount - (document.no_vat_amount ? Number(document.no_vat_amount) : 0);
  const vatDiff = Math.abs(tiplessTotalAmount * convertedVat - document.vat_amount);
  if (vatDiff > 0.005) {
    onError(
      `Expected VAT amount is not ${vatValue * 100}%, but got ${
        document.vat_amount / (tiplessTotalAmount - document.vat_amount)
      } for invoice ID=${document.id}`,
    );
    return false;
  }
  return true;
}

/**
 * Whether the document has the allocation number it needs, if it needs one. The rule (which
 * invoices need one, from which amount, at which rate) lives in the database function
 * `documents_allocation_status`, which the charges' missing info reads too; see
 * `DocumentAllocationStatus`. The document must be stored.
 *
 * Throws when no stored exchange rate converts the document's amount, since whether it needs an
 * allocation number cannot be told then, and when the document is not found.
 */
export async function validateDocumentAllocation(
  document: Pick<IGetAllDocumentsResult, 'id' | 'currency_code' | 'date'>,
  injector: Injector,
): Promise<boolean> {
  const status = await injector
    .get(DocumentsProvider)
    .getAllocationStatusByDocumentIdLoader.load(document.id);
  if (status === 'NO_RATE') {
    throw new Error(
      `No ${document.currency_code} exchange rate is stored on or before ${document.date}, so whether document ID=${document.id} needs an allocation number cannot be told`,
    );
  }
  return status === 'NOT_REQUIRED' || status === 'PRESENT';
}

export function basicDocumentValidation(document: IGetAllDocumentsResult) {
  if (document.type === DocumentType.Unprocessed) {
    return false;
  }
  if (document.type === DocumentType.Other) {
    return true;
  }

  const hasRequiredFields =
    document.debtor_id &&
    document.creditor_id &&
    document.date &&
    document.total_amount != null &&
    document.currency_code &&
    document.serial_number &&
    document.charge_id;

  const isInvoiceValid = !isInvoice(document.type) || document.vat_amount != null;

  return hasRequiredFields && isInvoiceValid;
}

/** result of a single validation check */
export type DocumentValidationCheck = {
  isValid: boolean;
  message: string | null;
};

/** aggregated validation info combining all document validations */
export type DocumentValidationInfo = {
  documentId: string;
  isValid: boolean;
  issues: string[];
  basicValidation: DocumentValidationCheck;
  vatValidation: DocumentValidationCheck;
  allocationValidation: DocumentValidationCheck;
};

/**
 * Runs all document validations (basic required-fields, VAT and allocation) and
 * combines them into a single informative response.
 */
export async function getDocumentValidationInfo(
  document: IGetAllDocumentsResult,
  injector: Injector,
): Promise<DocumentValidationInfo> {
  // basic required-fields validation
  const basicValid = !!basicDocumentValidation(document);
  const basicValidation: DocumentValidationCheck = {
    isValid: basicValid,
    message: basicValid ? null : `Document ID=${document.id} is missing required information`,
  };

  // VAT amount validation
  let vatValid: boolean;
  let vatMessage: string | null = null;
  const vatRate = document.date
    ? await injector.get(VatProvider).getVatValueByDateLoader.load(document.date)
    : null;
  // a falsy vat_amount (0 / null) means there is no VAT to validate, matching
  // validateDocumentVat's own `!document.vat_amount` short-circuit — so the VAT
  // rate is only required when an actual VAT amount is present.
  if (document.vat_amount && vatRate == null) {
    vatValid = false;
    vatMessage = `Unable to determine VAT rate for document ID=${document.id}`;
  } else {
    vatValid = validateDocumentVat(document, vatRate ?? 0, message => {
      vatMessage = message;
    });
  }
  const vatValidation: DocumentValidationCheck = { isValid: vatValid, message: vatMessage };

  // allocation number validation
  let allocationValid: boolean;
  let allocationMessage: string | null = null;
  try {
    allocationValid = await validateDocumentAllocation(document, injector);
    if (!allocationValid) {
      allocationMessage = `Allocation number is missing for document ID=${document.id}`;
    }
  } catch (error) {
    allocationValid = false;
    allocationMessage =
      error instanceof Error
        ? error.message
        : `Allocation validation failed for document ID=${document.id}`;
  }
  const allocationValidation: DocumentValidationCheck = {
    isValid: allocationValid,
    message: allocationMessage,
  };

  const issues = [basicValidation, vatValidation, allocationValidation]
    .map(check => check.message)
    .filter((message): message is string => !!message);

  return {
    documentId: document.id,
    isValid: basicValid && vatValid && allocationValid,
    issues,
    basicValidation,
    vatValidation,
    allocationValidation,
  };
}
