import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Monthly VAT report (דוח מע''מ) of one business, the data behind its PCN874 file: the invoices, invoice-receipts and credit invoices whose VAT date falls in the month, split into income (output VAT) and expenses (input VAT), the month's charges that still need attention, and the totals as filed. One record per document, not per charge. Charges involving a business the admin context excludes from the VAT report (the tax authorities) give no income or expense record. For the file itself use pcnFile "
    vatReport(
      " Required in practice, although nullable: without it no documents are selected "
      filters: VatReportFilter
    ): VatReportResult! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " which month and business the VAT report (vatReport) covers "
  input VatReportFilter {
    " any day of the month to report (YYYY-MM-DD). The report covers that whole calendar month, by each document's VAT date: its VAT report date override, else its document date "
    monthDate: TimelessDate!
    " leave unset (or ALL) for the full report. INCOME keeps only the income list and EXPENSE only the expenses list (the other comes back empty). The charge lists are only partly narrowed, by the sign of each charge's transactions (charges pulled in by a document of the month stay). summary and incompleteDocuments always cover the whole month "
    chargesType: ChargeFilterType
    " the reporting business: the owner of the documents and charges, one of your own businesses and never a counterparty. Its side on each document (creditor or debtor) decides income or expense "
    financialEntityId: UUID!
  }

  " monthly VAT report of one business: income and expense records per document, charge lists to review, and the totals "
  type VatReportResult {
    " input VAT (תשומות): documents with a non-zero VAT amount on which the business is the debtor (the creditor on a credit invoice). Zero-VAT purchases never appear. Sorted by the day of month of the document date, latest first "
    expenses: [VatReportRecord!]!
    " output VAT (עסקאות): documents with a VAT amount set (zero included, so zero-rated and exempt sales appear) and a positive total, on which the business is the creditor (the debtor on a credit invoice). Charges whose description contains refund or reimbursement are left out. Sorted like expenses "
    income: [VatReportRecord!]!
    " charges of the month that fail charge validation, or that hold a VAT document without an amount, currency or date (such a document is left out of income and expenses). A to-do list: any failing validation reason counts, also ones that change no VAT figure. Charges of the month are those whose main date is inside it, as ChargeFilter.fromDate and toDate test, plus those holding an invoice, invoice-receipt or credit invoice whose VAT date is in it. So this list can hold charges that a charges search by missingInfo, fromDate and toDate leaves out, and it leaves out business trip charges unless one of their documents is incomplete (see businessTrips) "
    missingInfo: [Charge!]!
    " other charges of the month: valid charges that gave no income or expense record, for example because their invoice is VAT-dated in another month, or they hold no VAT document at all (salaries, bank deposits, securities). With group, only the charges of that group (see VatReportMiscGroup): telling the groups apart generates each charge's ledger, so ask for one group at a time "
    otherCharges(group: VatReportMiscGroup): [Charge!]!
    " how many otherCharges fall in each VatReportMiscGroup. Costly like otherCharges(group): it generates each charge's ledger "
    otherChargeGroups: VatReportMiscGroupCounts!
    " the same as otherCharges "
    differentMonthDoc(group: VatReportMiscGroup): [Charge!]! @deprecated(reason: "Use otherCharges")
    " the same as otherChargeGroups "
    differentMonthDocGroups: VatReportMiscGroupCounts! @deprecated(reason: "Use otherChargeGroups")
    " the owner's payments to or refunds from the VAT authority for this month: charges with the VAT authority whose description names the month, as the monthly VAT ledger reads it (for example 'VAT for 09/2026'). Looked for up to four months after the month. Compare their amount with summary.totalVat "
    vatPayments: [Charge!]!
    " charges of the month that are attached to a business trip, whether valid or not; they are not listed in otherCharges or, unless a document is incomplete, in missingInfo "
    businessTrips: [Charge!]!
    " month totals as filed in the PCN874 header, in local currency. Covers the whole month: chargesType does not apply. Leaves out the documents in incompleteDocuments: when one of them has blocksFiling the totals are partial and must not be filed "
    summary: VatReportSummary!
    " VAT documents of the month that could not be computed, so income, expenses and summary leave them out: check this before trusting or filing the totals. Empty when the report is complete. Covers the whole month: chargesType does not apply. While one of them has blocksFiling the PCN874 file (pcnFile) refuses to build. Fix each document, or what it depends on, and read the report again "
    incompleteDocuments: [VatReportIncompleteDocument!]!
  }

  " a VAT document (invoice, invoice-receipt or credit invoice) that the VAT report left out of its records and totals, with what has to be fixed "
  type VatReportIncompleteDocument {
    " the id of the document "
    id: UUID!
    " the document left out; fix its amount, currency or date with updateDocument "
    document: Document
    " the charge the document is attached to, which missingInfo lists too; null when that charge is not one of the reporting business's charges "
    charge: Charge
    " why the document was left out; more than one when several fields are missing "
    reasons: [VatReportIncompleteReason!]!
    " whether the document makes this month's totals partial, so that they must not be filed and pcnFile refuses. False only for a document with neither a date nor a VAT report date override: it belongs to no month, so it is listed in every month until it has a date and blocks none "
    blocksFiling: Boolean!
  }

  " why the VAT report could not compute a document "
  enum VatReportIncompleteReason {
    " the document has no total amount (zero counts as none) "
    NO_AMOUNT
    " the document has no currency "
    NO_CURRENCY
    " the document has no document date. With a VAT report date override it is in that month; with neither, it belongs to no month and is listed in every month until it has a date, without blocking any "
    NO_DATE
    " no VAT rate is stored for the document's date "
    NO_VAT_RATE
    " the charge is marked as property (a fixed asset) but has no depreciation records "
    PROPERTY_WITHOUT_DEPRECIATION
    " no exchange rate is stored for the document's currency on or before its date; an exchange rate override on the document also settles it "
    NO_EXCHANGE_RATE
    " the other side of the document is not a business, or neither its creditor nor its debtor is the reporting business "
    NO_COUNTERPARTY
    " the charge the document is attached to is not one of the reporting business's charges "
    CHARGE_NOT_FOUND
    " a sale (the reporting business issued the document) whose VAT amount was never filled in; zero is a value, for a zero-rated or exempt sale "
    NO_VAT_AMOUNT
    " a sale whose total is zero or negative; a refund to a customer is a credit invoice with a positive total "
    NON_POSITIVE_AMOUNT
  }

  " where an otherCharges charge stands. Done means both: the accountant approved it, and its stored ledger matches a fresh generation (Charge.metadata.invalidLedger is VALID) "
  enum VatReportMiscGroup {
    " neither approved nor with a current ledger "
    TO_DO
    " one of the two: approved but its ledger is missing, out of date or fails, or its ledger is current but it is not approved (never reviewed, or changed since approval) "
    IN_PROGRESS
    " approved, with a current ledger "
    DONE
  }

  " the number of otherCharges in each VatReportMiscGroup "
  type VatReportMiscGroupCounts {
    toDo: Int!
    inProgress: Int!
    done: Int!
  }

  " monthly VAT report totals, matching the PCN874 file header "
  type VatReportSummary {
    " total taxable sales, excluding VAT (S1 and L1 records with VAT) "
    taxableSalesAmount: FinancialAmount!
    " total VAT on taxable sales "
    taxableSalesVat: FinancialAmount!
    " number of sales records the header counts "
    salesRecordCount: Int!
    " total zero-value / exempt sales (L2 records and L1 records without VAT) "
    zeroValOrExemptSalesAmount: FinancialAmount!
    " total VAT on non-equipment inputs "
    otherInputsVat: FinancialAmount!
    " total VAT on equipment (property) inputs "
    equipmentInputsVat: FinancialAmount!
    " number of input records the header counts "
    inputsCount: Int!
    " VAT to pay (positive) or receive (negative): taxableSalesVat - otherInputsVat - equipmentInputsVat "
    totalVat: FinancialAmount!
  }

  " a VAT report income or expense row: one document (invoice, invoice-receipt or credit invoice), not one charge. On a credit invoice every figure except amount is negated "
  type VatReportRecord {
    " stable id of the row: the document and its side of the report (income or expense). The same document reads the same on every report it appears in "
    id: ID!
    " the charge the document belongs to, with its own fields (accountant approval, tags, description). The client store keeps one charge record, so an edit to the charge shows on every row of it. A charge with several documents in the month has several records, so count charges by distinct charge id "
    charge: Charge!
    " the document behind the record: an invoice, invoice-receipt or credit invoice "
    document: Document
    " accountant approval status of the document's charge "
    chargeAccountantStatus: AccountantStatus @deprecated(reason: "Use charge.accountantApproval")
    " id of the document's charge "
    chargeId: UUID! @deprecated(reason: "Use charge.id")
    " id of the document "
    documentId: UUID @deprecated(reason: "Use document.id")
    " the counterparty on the document: the supplier of an expense, the customer of an income record "
    business: FinancialEntity
    " the counterparty's VAT number (tax ID), when it has one "
    vatNumber: String
    " URL of the document's image "
    image: String
    " the document's serial number, as printed on it "
    documentSerial: String
    " the document date. It can fall outside the reported month when a VAT report date override moved the document into it "
    documentDate: TimelessDate
    " the tax authority allocation number (מספר הקצאה) of the invoice, when it has one "
    allocationNumber: String
    " the charge's earliest transaction event date, else its earliest document date. Not the VAT date "
    chargeDate: TimelessDate
    " document total including VAT, in the document currency, as stored on the document (not negated on a credit invoice) "
    amount: FinancialAmount!
    " document total including VAT in local currency; null when the document's VAT is zero (zero-rated and exempt sales): read taxReducedLocalAmount for those. So income rows of zero-VAT sales have no localAmount, while expense rows always have one, since a zero-VAT purchase gives no row. Converted at the document's exchange rate override, else the rate of the document date "
    localAmount: FinancialAmount
    " the document's VAT when the document is in local currency; null otherwise, and when zero "
    localVat: FinancialAmount
    " the document's VAT in the document currency, when that is not the local currency; null otherwise, and when zero "
    foreignVat: FinancialAmount
    " VAT that counts for the report, in the document currency (set for local-currency documents too): the whole VAT, or two thirds of it when the charge is marked as property. Null when the document has no VAT "
    foreignVatAfterDeduction: FinancialAmount
    " foreignVatAfterDeduction converted to local currency. Null when the document has no VAT "
    localVatAfterDeduction: FinancialAmount
    " localVatAfterDeduction rounded to whole local-currency units, as filed in PCN874. Null when the document's VAT is zero or rounds to zero "
    roundedLocalVatAfterDeduction: FinancialIntAmount
    " amount before VAT in local currency, in whole units: the total less the VAT after deduction. For a zero-VAT document, the total less its VAT-free part "
    taxReducedLocalAmount: FinancialIntAmount
    " amount before VAT in the document currency, in whole units. Null when the document has no VAT "
    taxReducedForeignAmount: FinancialIntAmount
    " PCN874 entry type of the record: the counterparty's override when it has one; otherwise T for an expense, and for income S1 or S2 when the counterparty is local and has a VAT number, L1 or L2 when not (2 = no VAT on the document) "
    recordType: Pcn874RecordType!
    " whether the charge has depreciation records (a fixed asset purchase); such input VAT is totalled under equipmentInputsVat "
    isProperty: Boolean!
  }
`;
