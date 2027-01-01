import { graphql } from 'react-relay';
import { DocumentType } from '../../../../gql/schema-types.js';
import type { CountryCode } from '../../../../helpers/countries.js';
import { getDocumentNameFromType } from '../../../../helpers/documents.js';
import type { DocumentDraft_client$data } from '../../../../relay/__generated__/DocumentDraft_client.graphql.js';
import type { DocumentDraft_draft$data } from '../../../../relay/__generated__/DocumentDraft_draft.graphql.js';
import type { DocumentClient, PreviewDocumentInput } from './types/document.js';

// A draft from the server, and how it becomes the issue form's input. Apart from the form, so that
// a list of drafts does not load it.

/** The client as the issue form fills it in; spread with `@relay(mask: false)`. */
export const issueClientFragment = graphql`
  fragment DocumentDraft_client on Client {
    id
    originalBusiness {
      id
      address
      city
      zipCode
      country {
        id
        code
      }
      governmentId
      name
      phoneNumber
    }
    emails
    # city
    # zip
    # fax
    # mobile
  }
`;

export function normalizeClientInfo(
  clientInfo: Omit<DocumentDraft_client$data, ' $fragmentType'>,
): DocumentClient {
  const client: DocumentClient = {
    // add: ___;
    address: clientInfo.originalBusiness.address ?? undefined,
    city: clientInfo.originalBusiness.city ?? undefined,
    country: clientInfo.originalBusiness.country.code as CountryCode,
    emails: [...clientInfo.emails],
    // fax: ___,
    id: clientInfo.id,
    // mobile: ___,
    name: clientInfo.originalBusiness.name,
    phone: clientInfo.originalBusiness.phoneNumber ?? undefined,
    // self: ___,
    taxId: clientInfo.originalBusiness.governmentId ?? undefined,
    zipCode: clientInfo.originalBusiness.zipCode ?? undefined,
  };
  return client;
}

/** A draft as the issue form starts from it; spread with `@relay(mask: false)`. */
export const documentDraftFragment = graphql`
  fragment DocumentDraft_draft on DocumentDraft {
    description
    remarks
    footer
    type
    date
    dueDate
    language
    currency
    vatType
    discount {
      amount
      type
    }
    rounding
    signed
    maxPayments
    client {
      id
      originalBusiness {
        id
        name
      }
      integrations {
        id
      }
      emails
      ...DocumentDraft_client @relay(mask: false)
    }
    income {
      currency
      currencyRate
      description
      itemId
      price
      quantity
      vatRate
      vatType
    }
    payment {
      currency
      currencyRate
      date
      price
      type
      bankName
      bankBranch
      bankAccount
      chequeNum
      accountId
      transactionId
      cardType
      cardNum
      numPayments
      firstPayment
    }
    linkedDocumentIds
    linkedPaymentId
    linkType
    billing {
      contractId
      issueMonth
    }
  }
`;

/** A draft as a query reads it, converted by {@link convertNewDocumentDraftFragmentIntoPreviewDocumentInput}. */
export type DocumentDraft = Omit<DocumentDraft_draft$data, ' $fragmentType'>;

export function convertNewDocumentDraftFragmentIntoPreviewDocumentInput(
  documentDraft: DocumentDraft,
  documentTypeOverride?: DocumentType,
): PreviewDocumentInput {
  let remarks: string | undefined = undefined;
  if (documentDraft.remarks) {
    remarks = documentDraft.remarks;
    // A receipt's remarks name it ("Receipt for Tax Invoice N"): a credit invoice drafted from
    // them names itself instead. Only that leading name changes, not a "Receipt" in the name of
    // the document it credits, such as "Invoice / Receipt"
    const receiptPrefix = `${getDocumentNameFromType(DocumentType.Receipt)} `;
    if (documentTypeOverride === DocumentType.CreditInvoice && remarks.startsWith(receiptPrefix)) {
      remarks = `${getDocumentNameFromType(DocumentType.CreditInvoice)} ${remarks.slice(receiptPrefix.length)}`;
    }
  }

  let { currency } = documentDraft;
  if (documentTypeOverride === DocumentType.CreditInvoice) {
    currency = documentDraft.income?.[0]?.currency || currency;
  }

  return {
    ...documentDraft,
    currency,
    description: documentDraft.description || undefined,
    remarks,
    footer: documentDraft.footer || undefined,
    date: documentDraft.date || undefined,
    dueDate: documentDraft.dueDate || undefined,
    discount: documentDraft.discount || undefined,
    rounding: documentDraft.rounding || undefined,
    signed: documentDraft.signed || undefined,
    maxPayments: documentDraft.maxPayments || undefined,
    client: documentDraft.client ? normalizeClientInfo(documentDraft.client) : undefined,
    income: documentDraft.income?.map(income => ({
      ...income,
      currencyRate: income.currencyRate ?? undefined,
      itemId: income.itemId || undefined,
      vatRate: income.vatRate ?? undefined,
    })),
    payment: documentDraft.payment?.map(payment => ({
      ...payment,
      currencyRate: payment.currencyRate || undefined,
      date: payment.date || undefined,
      bankName: payment.bankName || undefined,
      bankBranch: payment.bankBranch || undefined,
      bankAccount: payment.bankAccount || undefined,
      chequeNum: payment.chequeNum || undefined,
      accountId: payment.accountId || undefined,
      transactionId: payment.transactionId || undefined,
      cardType: payment.cardType || undefined,
      cardNum: payment.cardNum || undefined,
      numPayments: payment.numPayments || undefined,
      firstPayment: payment.firstPayment || undefined,
    })),
    linkedDocumentIds: documentDraft.linkedDocumentIds
      ? [...documentDraft.linkedDocumentIds]
      : undefined,
    linkedPaymentId: documentDraft.linkedPaymentId || undefined,
    linkType: documentDraft.linkType || undefined,
    billing: documentDraft.billing || undefined,
    type: documentTypeOverride || documentDraft.type,
  };
}
