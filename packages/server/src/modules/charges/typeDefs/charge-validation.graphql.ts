import { gql } from 'graphql-modules';

export default gql`
  extend interface Charge {
    " completeness check: whether the charge has all its required info, and what is missing (counterparty, documents, VAT, tags, ...) "
    validationData: ValidationData
  }

  extend type CommonCharge {
    validationData: ValidationData
  }

  extend type FinancialCharge {
    validationData: ValidationData
  }

  extend type ConversionCharge {
    validationData: ValidationData
  }

  extend type SalaryCharge {
    validationData: ValidationData
  }

  extend type InternalTransferCharge {
    validationData: ValidationData
  }

  extend type DividendCharge {
    validationData: ValidationData
  }

  extend type BusinessTripCharge {
    validationData: ValidationData
  }

  extend type MonthlyVatCharge {
    validationData: ValidationData
  }

  extend type BankDepositCharge {
    validationData: ValidationData
  }

  extend type ForeignSecuritiesCharge {
    validationData: ValidationData
  }

  extend type CreditcardBankCharge {
    validationData: ValidationData
  }

  " Completeness check of a charge: which required bookkeeping info is still missing. The rules depend on the charge type, so a missing item is only reported where it is required "
  type ValidationData {
    " true when nothing is missing "
    isValid: Boolean!
    " not implemented: always null "
    balance: FinancialAmount
    " what is missing; empty when isValid "
    missingInfo: [MissingChargeInfo!]!
  }

  " One kind of required info a charge can be missing "
  enum MissingChargeInfo {
    " the charge has no single counterparty business. Not required for INTERNAL, PAYROLL and FINANCIAL charges or for the general fees tax category "
    COUNTERPARTY
    " the charge has no user description "
    DESCRIPTION
    " the charge needs documents and has no invoice (or no receipt, for a counterparty that can settle with a receipt), has a document missing required fields, or an invoice missing a required allocation number. Only COMMON charges need documents, and not when they carry the general fees tax category, their counterparty needs no invoices or they are marked optionalDocuments "
    DOCUMENTS
    " the charge has no tags "
    TAGS
    " the charge has no transaction, or one of its transactions has no counterparty or no debit date. For a FINANCIAL charge the reverse: it is accounting-only, so it is reported when it does have transactions (it should be another type, COMMON for bank fees) "
    TRANSACTIONS
    " the charge's documents carry no VAT amount, or a zero VAT for a local counterparty that is not VAT exempt. Skipped when documents are not required or the charge is marked optionalVAT "
    VAT
    " the charge has no tax category of its own or through its counterparty. Not required for PAYROLL, INTERNAL and FOREIGN_SECURITIES charges "
    TAX_CATEGORY
    " a bank deposit charge (ChargeType BANK_DEPOSIT) that is not assigned to a bank deposit yet, so its ledger cannot follow the deposit. Only BANK_DEPOSIT charges need one "
    BANK_DEPOSIT
  }

  extend input ChargeFilter {
    " Include only charges with no bank / card transactions "
    withoutTransactions: Boolean
    " Include only charges with no document of any type attached: a plain test that ignores whether the charge needs documents (missingInfo: [DOCUMENTS] checks that). So it also returns charges that need none (salary, internal transfer, credit card, deposit and other non-COMMON charges, or ones whose counterparty or optionalDocuments flag waives them), and it misses a charge that holds some document but still lacks an invoice, such as one with a proforma only "
    withoutDocuments: Boolean
    " Include only charges with no invoice-type document: INVOICE, INVOICE_RECEIPT or CREDIT_INVOICE "
    withoutInvoice: Boolean
    " Include only charges with no receipt-type document (RECEIPT or INVOICE_RECEIPT). It also leaves out charges whose counterparty is marked as not requiring invoices "
    withoutReceipt: Boolean
    " Include only charges with an income payment that no receipt covers yet: income with no receipt at all, and income paid in parts that has a receipt for some payments but not for all. Tested per currency: the payments (the charge's money-in lines other than fees) add up to more than the receipts and invoice-receipts its owner issued. A receipt in a currency none of the payments is in counts as covering the charge. Like withoutReceipt, it leaves out charges whose counterparty is marked as not requiring invoices. Charge.metadata.paymentsAwaitingReceipt lists the payments "
    withPaymentsAwaitingReceipt: Boolean
    " ignored: this filter is not applied "
    unbalanced: Boolean
      @deprecated(reason: "Ignored: the charges filter does not apply it. It will be removed")
    " Include only charges with no stored ledger records "
    withoutLedger: Boolean
    " Include only charges that don't have any tags linked "
    withoutTags: Boolean
    " Include only charges with an issued document whose status is still OPEN (an unpaid issued invoice, for example) "
    withOpenDocuments: Boolean
    " Include only charges that validation reports as missing any of these (Charge.validationData.missingInfo), by the rules of the charge type, not by a plain count. DOCUMENTS therefore differs from withoutDocuments: it skips charges that need no documents, and it keeps a charge that has documents but still lacks an invoice (a receipt is enough for a counterparty that can settle with one), has a document missing required fields, or has an invoice missing a required allocation number. MissingChargeInfo gives the rule of each value "
    missingInfo: [MissingChargeInfo!]
  }
`;
