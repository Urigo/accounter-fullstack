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
  - The core checks the fields the upload uses: required where the server requires them. A field
    the server overwrites on a row it already has (securities executions, deposits tax events,
    saved beneficiaries, transfer-order summaries, a SWIFT transfer's beneficiary address) may be
    `null`, but its key must be there: a renamed field gives no data rather than null the stored
    value. The other uploaded fields (insert-only statements) may be missing or `null`. Closed sets
    of values are checked as their base type.
  - Everything else passes through as sent.
  - A response is one unit: a row the core cannot read makes `data` `null`, never a list with that
    row dropped. The account list is the exception: each account addresses its own calls, so an
    account the core cannot read is left out, its index in the new `unreadableRows`, and `data` is
    `null` only when no account is usable.
  - A missing executions list (`Account.Execution`) or tax events list is an empty one only when its
    parent carries nothing else (`PageState`, `messages`); next to other keys it was most likely
    renamed, and `data` is `null`.
- A closed-set field's line says what was received when the field is named as a code (`…Code`,
  `…Switch`, `…Indication`, `…Type`, Hebrew `kod…`) and the value is a small integer or a short
  token: `eventActivityTypeCode: Invalid input (got 3)`, or a new SWIFT tag. Never free text, an
  amount, a date, or a value that identifies an account, a person or a security, even where a strict
  schema pins an amount to a literal.
- A foreign statement with no body (a 204) gives `data: null` and
  `errors: ['the bank returned no content']`.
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
    They describe a value by its shape (type, sign, length; a timestamp of digits and separators by
    its form, digits as `d`) and never show it: no amount, date, name, account, ISIN or security
    number. Only a new label of one of the bank's closed vocabularies (trade type, currency, …) is
    shown, when it reads as one: at most 40 characters, with no run of 5 or more digits.
  - The first page's execution list is checked before the pages are merged, so a list that is not a
    list, or renamed, gives no data instead of an empty window. On a later page, it ends the paging
    with the `truncated` note, so the window is never read as complete.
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
- The core schemas of the uploaded responses are exported (`HapoalimILSTransactionsCoreSchema`,
  `HapoalimForeignTransactionsCoreSchema`, `SwiftTransactionsCoreSchema`,
  `HapoalimForeignTransferOrdersCoreSchema`, `HapoalimForeignTransferBeneficiariesCoreSchema`,
  `HapoalimDepositsTaxCollectionCoreSchema`, `HapoalimSecuritiesTransactionsCoreSchema`), so a
  consumer that keeps a copy of one can check that the two agree.

The frozen legacy CLI (`scraper-local-app`) is affected only on a rollback build:

- It imports these types (the account list, ILS, foreign and SWIFT ones), so reads of fields
  outside the core no longer typecheck.
- It compares a foreign result's `errors` to the "unreachable" string, which no longer matches an
  array.
- It treats `isValid: false` as a failure even when `data` is present.
