---
'@accounter/modern-poalim-scraper': minor
---

Hapoalim: the older getters validate in two tiers, like `getSecuritiesInfo` and
`getSecurityPrices`: `getAccountsData`, `getILSTransactions` and `getForeignTransactions`.

- `isValid` is the strict verdict. It is false for any difference from a strict schema that models
  every field the bank sends.
- `errors` lists every difference as readable `path: message` lines (`string[]`), instead of zod
  issues, a `ZodError` or a string.
- `data` is returned whenever a core schema passes, even when `isValid` is false.
  - The core checks the fields the upload uses: required where the server requires them, missing or
    `null` allowed for the other uploaded fields.
  - Everything else passes through as sent.
  - A response is one unit: a row the core cannot read makes `data` `null`, never a list with that
    row dropped.
- The bank's "Data seems unreachable" error body now gives `data: null` and
  `errors: ['Data seems unreachable. Is the account active?']`, where the body itself used to be
  returned as `data` with the message as a string.

Type changes:

- `HapoalimAccountData` and `HapoalimILSTransactions` are now the core types, with the fields the
  upload uses typed and the rest `unknown`.
- `HapoalimAccountDataStrict` and `HapoalimILSTransactionsStrict` are the strict ones.
- `getForeignTransactions` returns the new `HapoalimForeignTransactions` core type for both views.
  `HapoalimForeignTransactionsBusiness` and `HapoalimForeignTransactionsPersonal` stay the strict
  types.
- `HapoalimResult<T>` names the getters' `{ data, isValid, errors }` envelope.

The frozen legacy CLI (`scraper-local-app`) is affected only on a rollback build:

- It imports these types, so reads of fields outside the core no longer typecheck.
- It compares a foreign result's `errors` to the "unreachable" string, which no longer matches an
  array.
- It treats `isValid: false` as a failure even when `data` is present.
