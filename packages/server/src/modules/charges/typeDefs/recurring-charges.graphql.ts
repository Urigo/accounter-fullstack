import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Recurring vendors (subscriptions, rent, utilities, any supplier that bills on a regular cadence) with an expected period that is missing: either no charge arrived for it, or its charge has no invoice or receipt. Nothing is stored about a vendor being recurring: it is decided from the expense charges of each counterparty, and a vendor that stopped charging drops out by itself. Read-only, not paginated, latest expected date first; the list is short, at most a few periods per recurring vendor. MissingRecurringCharge explains the rule "
    missingRecurringCharges(
      " only periods expected on or after this day. Pass the day after the ledger lock to leave out closed periods "
      fromDate: TimelessDate
    ): [MissingRecurringCharge!]! @requiresAuth
  }

  " One expected period of a recurring vendor that has no charge, or whose charge has no document. A counterparty is recurring when its payments fit a schedule: the same day of the month every 1, 2, 3 or 12 months, with enough history (monthly and bi-monthly: at least 4 of the last 6 expected dates have a payment within 5 or 7 days; quarterly: 3 of the last 4 within 10 days; yearly: 2 of the last 3 within 15 days) and few payments off the schedule, so a shop paid at random days is not recurring. A period is reported once its expected date has passed by more than that tolerance, counted up to the day the account that pays this vendor was last imported, so a bank or card that was not scraped lately reports nothing. After 3 missed periods in a row (2 for quarterly and yearly) the vendor counts as stopped and is no longer reported. Only common charges count: salaries, taxes, bank and card settlements are left out "
  type MissingRecurringCharge {
    id: ID!
    " the recurring vendor: the business the charges are paid to "
    counterparty: FinancialEntity!
    " how often the vendor bills "
    cadence: RecurringCadence!
    " what is missing for the period: the charge itself, or the document of a charge that exists "
    kind: MissingRecurringChargeKind!
    " the day the charge of this period was expected on: the vendor's usual day of the month, in the month the period falls in "
    expectedDate: TimelessDate!
    " what the vendor usually charges: the median of its recent payments on schedule, as a positive amount in the currency of the latest one "
    usualAmount: FinancialAmount!
    " the last matching charge. For NO_DOCUMENT: the charge of this period that has no document, the one to attach the invoice to. For NO_CHARGE: the latest payment to the vendor before the expected date, to compare with "
    lastCharge: Charge!
  }

  " How often a recurring vendor bills "
  enum RecurringCadence {
    " every month "
    MONTHLY
    " every two months "
    BIMONTHLY
    " every three months "
    QUARTERLY
    " once a year "
    YEARLY
  }

  " What an expected period of a recurring vendor is missing "
  enum MissingRecurringChargeKind {
    " no charge at all: neither a payment to the vendor nor an invoice from it falls in the period "
    NO_CHARGE
    " the period has charges and none of them has the document it needs. Not reported when the vendor requires no invoices, the charge is marked optionalDocuments, or an invoice of the period waits in a charge of its own to be matched with the payment "
    NO_DOCUMENT
  }
`;
