import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " How many charges of the request's primary business are APPROVED, PENDING and UNAPPROVED by the accountant in a period: the review progress. A charge counts when the span from its earliest to its latest date (documents, transactions, ledger records) overlaps the period; a charge with no dates is not counted "
    accountantApprovalStatus(
      " First day of the period, inclusive "
      from: TimelessDate!
      " Last day of the period, inclusive "
      to: TimelessDate!
    ): AccountantApprovalStatus!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " Counts of charges by accountant approval status over a period "
  type AccountantApprovalStatus {
    " all the charges of the period "
    totalCharges: Int!
    " charges an accountant signed off "
    approvedCount: Int!
    " charges that were approved and then changed "
    pendingCount: Int!
    " charges never reviewed "
    unapprovedCount: Int!
  }

  extend type Mutation {
    " Sets the accountant approval status of one charge: the accountant's review sign-off. Returns the new status only, not the charge. An unknown charge is an error. To set it on many charges use batchUpdateChargesAccountantApproval "
    updateChargeAccountantApproval(
      chargeId: UUID!
      " The status to set "
      approvalStatus: AccountantStatus!
    ): AccountantStatus!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " set one accountant status on many charges at once (up to 500); returns the updated charges. The whole list is refused, with nothing written, when any charge is not found; failures come back as CommonError "
    batchUpdateChargesAccountantApproval(
      " The charges to update; repeated ids count once "
      chargeIds: [UUID!]!
      " The status to set on every listed charge "
      approvalStatus: AccountantStatus!
    ): BatchUpdateChargesResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Sets the accountant approval status of a business trip. Returns the new status only. An unknown trip is an error "
    updateBusinessTripAccountantApproval(
      businessTripId: UUID!
      " The status to set "
      approvalStatus: AccountantStatus!
    ): AccountantStatus!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  extend interface Charge {
    " the accountant's review status of the charge, as stored; UNAPPROVED when never set. An APPROVED charge drops to PENDING automatically when its transactions, documents, misc expenses or ledger change "
    accountantApproval: AccountantStatus!
  }

  extend type CommonCharge {
    accountantApproval: AccountantStatus!
  }

  extend type FinancialCharge {
    accountantApproval: AccountantStatus!
  }

  extend type ConversionCharge {
    accountantApproval: AccountantStatus!
  }

  extend type SalaryCharge {
    accountantApproval: AccountantStatus!
  }

  extend type InternalTransferCharge {
    accountantApproval: AccountantStatus!
  }

  extend type DividendCharge {
    accountantApproval: AccountantStatus!
  }

  extend type BusinessTripCharge {
    accountantApproval: AccountantStatus!
  }

  extend type MonthlyVatCharge {
    accountantApproval: AccountantStatus!
  }

  extend type BankDepositCharge {
    accountantApproval: AccountantStatus!
  }

  extend type ForeignSecuritiesCharge {
    accountantApproval: AccountantStatus!
  }

  extend type CreditcardBankCharge {
    accountantApproval: AccountantStatus!
  }

  extend input UpdateChargeInput {
    " Sets the accountant approval status. When given, the other changes of the same update do not drop the charge to PENDING "
    accountantApproval: AccountantStatus
  }

  extend type BusinessTrip {
    " the accountant's review status of the trip; UNAPPROVED when never set "
    accountantApproval: AccountantStatus!
  }

  " Accountant review status of a charge or a business trip "
  enum AccountantStatus {
    " never reviewed "
    UNAPPROVED
    " an accountant signed off "
    APPROVED
    " was approved, then its data changed: an automatic downgrade from APPROVED, not a first review that is still waiting "
    PENDING
  }
`;
