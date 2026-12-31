---
'@accounter/modern-poalim-scraper': minor
---

Hapoalim: `getSecuritiesInfo` now types `View.Account` and the account's holdings
(`View.Account.AccountPosition.Balance[]`), and validates in two tiers. `isValid` and `errors`
report every difference from a strict schema that models every field the bank sends, including
every field of a holding and of a `View.Meta` security, as readable `path: message` lines. `data` is
returned whenever the fields callers use are intact, even when `isValid` is false, so a response
that only gained a field, or changed one that is not used, keeps its data.

**Breaking for `getSecuritiesInfo` callers:**

- `data` can now be non-null while `isValid` is false; check `isValid` and `errors` before trusting
  it. Any schema failure used to give `data: null`.
- `errors` is now a list of readable lines (`string[]`), not zod issues.
- An error body gives `data: null`, with the error described in `errors`; it used to come back as
  `data`.
- `View.Account` may be `null`, which means its holdings could not be read: a holding whose used
  fields broke, or a missing `AccountPosition` or `Balance` key (a renamed one, say), which no
  longer reads as an empty list. No holding is returned on its own and no partial list either; the
  `View.Meta` securities are kept, and `errors` says why. An empty portfolio is an empty `Balance`
  list: the bank's own `Account: null` or `''`, and an `AccountPosition` or `Balance` that is
  `null`, `''` or `[]`, all become that. An absent `View.Account` stays absent (no snapshot), and is
  reported as `View.Account: missing: …` with `isValid: false`. If the first live runs show the bank
  omits it for accounts with no securities, that report will be dropped.
- `View.Meta` is checked loosely in the core, so a field the bank adds to a security is only
  reported. `data` is still `null` when a field that is used is missing or of another type, or when
  `Security` is not a list of objects.
