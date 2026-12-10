---
'@accounter/modern-poalim-scraper': minor
---

Hapoalim: the older getters validate in two tiers, like `getSecuritiesInfo` and
`getSecurityPrices`: `getAccountsData`, `getILSTransactions`, `getForeignTransactions`,
`getForeignSwiftTransactions`, `getForeignSwiftTransaction`, `getForeignTransferOrders`,
`getForeignTransferOrder`, `getForeignTransferBeneficiaries`, `getDepositsTaxCollection` and
`getSecuritiesTransactions`.

- `isValid` is the strict verdict. It is false for any difference from a strict schema that models
  every field the bank sends.
- `errors` lists every difference as readable `path: message` lines (`string[]`), instead of zod
  issues, a `ZodError` or a string.
- `data` is returned whenever a core schema passes, even when `isValid` is false.
  - The core checks the fields the upload uses: required where the server requires them, missing or
    `null` allowed for the other uploaded fields. Closed sets of values are checked as their base
    type.
  - Everything else passes through as sent.
  - A response is one unit: a row the core cannot read makes `data` `null`, never a list with that
    row dropped.
- The bank's "Data seems unreachable" error body now gives `data: null` and
  `errors: ['Data seems unreachable. Is the account active?']`, where the body itself used to be
  returned as `data` with the message as a string. `getForeignSwiftTransaction` no longer returns
  the raw body as `data` when it fails.
- `getSecuritiesTransactions`:
  - Its core keeps the bank's full timestamp format, on a real calendar day, for every timestamp
    the server stores, and the check that `PaymentType`, `PaymentDate` and `ExDate` are set
    together. The other invariants (trade and transaction types agreeing, one currency per
    execution, and so on) are reported by the strict schema only. The strict schema now also
    rejects a timestamp on no calendar day.
  - Its errors are plain issue lines, no longer one text block naming the security and trade date.
  - A mytrade error page returns `data: null` with the error as its one line, instead of the page
    as `data`.
- `getDeposits` and `getForeignDeposits` keep their strict-only check (no data when it fails), with
  `errors` as readable lines.

Type changes:

- These are now the core types, with the fields the upload uses typed and the rest `unknown`:
  `HapoalimAccountData`, `HapoalimILSTransactions`, `SwiftTransactions`, `SwiftTransaction`,
  `HapoalimForeignTransferOrders`, `HapoalimForeignTransferOrderSummary`,
  `HapoalimForeignTransferOrder`, `HapoalimForeignTransferBeneficiaries`,
  `HapoalimForeignTransferBeneficiary`, `HapoalimDepositsTaxCollection`, `PoalimDepositTaxEvent`,
  `HapoalimSecuritiesTransactions` and `PoalimSecurityTransaction`. Each has a `…Strict` type for
  the full shape.
- `getForeignTransactions` returns the new `HapoalimForeignTransactions` core type for both views.
  `HapoalimForeignTransactionsBusiness` and `HapoalimForeignTransactionsPersonal` stay the strict
  types.
- `HapoalimResult<T>` names the getters' `{ data, isValid, errors }` envelope.

The frozen legacy CLI (`scraper-local-app`) is affected only on a rollback build:

- It imports these types (the account list, ILS, foreign and SWIFT ones), so reads of fields
  outside the core no longer typecheck.
- It compares a foreign result's `errors` to the "unreachable" string, which no longer matches an
  array.
- It treats `isValid: false` as a failure even when `data` is present.
