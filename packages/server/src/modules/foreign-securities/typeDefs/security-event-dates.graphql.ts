import { gql } from 'graphql-modules';

export default gql`
  extend type SecurityExecution {
    " The date the execution happened on, which the ledger and the capital gain price it at (the Bank of Israel representative rate of that day): the trade date of a buy, a sale or a series exchange, the redemption date of a redemption, the trade date of a dividend or an interest payment, or a corrected date entered by hand "
    eventDate: SecurityEventDate!
  }

  extend type Mutation {
    " Correct the event date of one of the active business's securities executions, with a note saying why. Refused while the execution is in the locked period (see isLocked), and for a date on or before the ledger lock: the ledger and the capital gain price the execution at it instead of the date read from the bank's row, and the ledger stops flagging the execution's dates for review. Set it to the date read from the bank to confirm a flagged date that is right. Kept apart from the scraped row, so a re-scrape does not overwrite it. Regenerate the ledger of the charges that book the execution, and of later sales of its units, to apply it "
    setSecurityExecutionEventDate(
      " The execution to correct "
      executionId: UUID!
      " The date the execution actually happened on (YYYY-MM-DD) "
      eventDate: TimelessDate!
      " Why the date read from the bank is wrong; shown with the charge's ledger "
      note: String!
    ): SecurityEventDate!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Remove the corrected event date of a securities execution, so it is priced at the date read from the bank's row again. Refused while the execution is in the locked period (see isLocked). Regenerate the ledger of the charges that book it to apply it "
    clearSecurityExecutionEventDate(
      " The execution whose corrected date to remove "
      executionId: UUID!
    ): SecurityEventDate!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  " The date a securities execution is priced at, and where it was read from "
  type SecurityEventDate {
    " The execution's id "
    id: UUID!
    " The date (YYYY-MM-DD) "
    date: TimelessDate!
    " Which of the execution's dates it is, or OVERRIDE for one entered by hand "
    source: SecurityEventDateSource!
    " Why the date was corrected by hand; null unless source is OVERRIDE "
    note: String
    " True when the execution's trade date or event date is in the locked period (on or before the business's ledger lock): its event date can't be corrected then "
    isLocked: Boolean!
  }

  " Where a securities execution's event date comes from "
  enum SecurityEventDateSource {
    " The trade date: a buy, a sale, a dividend, an interest payment, a transfer or series exchange "
    TRADE_DATE
    " A redemption's payment date, the day the units were redeemed "
    REDEMPTION_DATE
    " Not used any more: an interest payment's payment date "
    PAYMENT_DATE @deprecated(reason: "An interest payment's event date is its trade date")
    " Not used any more: an interest payment's value date "
    VALUE_DATE @deprecated(reason: "An interest payment's event date is its trade date")
    " A dividend in kind's distribution (value) date "
    DISTRIBUTION_DATE
    " A corrected date entered by hand "
    OVERRIDE
  }
`;
