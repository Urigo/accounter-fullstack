---
'@accounter/server': patch
---

Every scraper upload now checks that the accounts and cards it names are set up for the business
before storing anything, as Leumi uploads already did. It refuses with `ACCOUNT_NOT_SET_UP`, naming
the missing ones in the message and in `extensions.accountNumbers`, instead of the insert trigger's
"a database trigger or function rejected the data". This covers Poalim (ILS, foreign, SWIFT),
Isracard, Amex, Cal, Discount, Max, Otsar HaHayal (ILS, foreign, credit card), Leumi and Payoneer.

Each check looks the account up the way that source's insert trigger does: the same field, account
type and owner conditions. It skips the rows the trigger books no transaction for: Isracard and
Amex summary rows, and SWIFT transfers with a negative or missing fee. Poalim securities, securities
transactions and deposit tax events have no insert trigger and are not checked.

Bank accounts are also matched on their bank and branch numbers (`financial_bank_accounts`), which
the triggers do not check. The bank number comes from the upload where it has one (Poalim);
otherwise it is the bank's code (Leumi 10, Discount 11, Otsar HaHayal 14). The branch is compared
where the upload has one (Poalim, Otsar HaHayal). A bank account with no bank details, or set up
under another bank or branch, is refused too, and the message says which. `extensions.accounts`
lists each refused account with its bank, branch and reason (`NOT_SET_UP`, `NO_BANK_DETAILS` or
`BANK_BRANCH_MISMATCH`).
