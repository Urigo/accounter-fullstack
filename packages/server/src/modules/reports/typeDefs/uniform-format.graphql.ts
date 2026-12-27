import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Uniform format files (קבצים במבנה אחיד, the Israeli Tax Authority's standard export of computerized books) of the request's business for a period: its accounts and its journal entries, taken from the ledger records whose invoice date is in the period. Opening balances follow the year-end trial balance: a balance sheet account opens at its balance from before the period, an income or expense account (sort codes 800 to 999) opens at zero, or, in a period that starts after 1 January, at what it accumulated since 1 January, and the profit or loss of the earlier years opens on the retained earnings account (adminContext.retainedEarningsTaxCategory), so the opening balances add up to zero. Fails when the earlier years have a profit or loss and that account is not set. Documents and inventory are not included. A journal line carries the amount of its own side of the ledger record, with the record's sign. Fails, listing the charges and the accounts, when the journal lines of the period do not balance or when the journal lines of an account do not add up to its totals for the period. Fails when the business has no VAT number or when the generated files do not pass the format validation; never returns null "
    uniformFormat(
      " first invoice date to include (YYYY-MM-DD) "
      fromDate: TimelessDate!
      " last invoice date to include (YYYY-MM-DD), inclusive "
      toDate: TimelessDate!
    ): UniformFormat @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " the two files of a uniform format export, as text "
  type UniformFormat {
    " content of the BKMVDATA.TXT file: the account and journal entry records "
    bkmvdata: FileScalar!
    " content of the INI.TXT file that describes the export "
    ini: FileScalar!
  }
`;
