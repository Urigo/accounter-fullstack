import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Uniform format files (קבצים במבנה אחיד, the Israeli Tax Authority's standard export of computerized books) of the request's business for a period: its accounts and its journal entries, taken from the ledger records whose invoice date is in the period. Opening balances follow the year-end trial balance: a balance sheet account opens at its balance from before the period, an income or expense account (sort codes 800 to 999) opens at zero, or, in a period that starts after 1 January, at what it accumulated since 1 January, and the profit or loss of the earlier years opens on the retained earnings account (adminContext.retainedEarningsTaxCategory), so the opening balances add up to zero. The sort code of an account is the one it had in the year of toDate. Documents and inventory are not included. A journal line carries the amount of its own side of the ledger record, with the record's sign, in whole agorot; an account's totals for the period are its journal lines added up, so they can differ from the trial balance by the rounding of its lines. A period with no ledger records gives files with the opening balances alone, and a warning. When something has to be fixed first it fails with a message that lists up to 20 problems, each naming the account, charge or setting, and all of them in extensions.problems. The code is UNIFORM_FORMAT_MISSING_DETAILS when the business has no tax number or one that is not 9 digits, an account in the files has no sort code, a sort code has no name, the tax number of an Israeli customer or supplier is not a number, or the earlier years have a profit or loss and the retained earnings account is not set. It is UNIFORM_FORMAT_NOT_BALANCED when the only problems are that the ledger of a charge with journal lines in the period does not balance, or that the journal lines of an account are not what the ledger has for it in the period. Never returns null "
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
    " what to know about files that were produced, in English, each a text of its own. That the software is not registered with the Israeli Tax Authority, so the files are not official files to hand in: it comes first, on every export, until the server is given a registration number. That the period has no ledger records. How many charges have a ledger that is partly dated outside the period (a transfer that left one account before the period's end and reached the other after it), so that their journal lines in the period, and with them the period's, do not balance, and then every one of them. Each foreign customer or supplier whose tax number was left empty, because the field holds an Israeli number, and each customer or supplier whose number is longer than 9 digits and was cut to 9. Empty when there is nothing to say "
    warnings: [String!]!
  }
`;
