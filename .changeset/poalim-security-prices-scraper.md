---
'@accounter/modern-poalim-scraper': minor
---

Hapoalim securities: security prices, and two-tier validation of the mytrade responses. This entry
covers all four parts the change was split into: #5559 (two-tier validation), #5560 (two-tier
`getSecuritiesInfo`), #5561 (one mytrade session for several calls) and #5541 (security prices).
The `@accounter/scraper-app` side of #5560 has its own entry.

`getSecurityPrices(targets, { toDate })` fetches the market prices of securities from the mytrade
market data API: each target's daily history from its `fromDate` (`market/history`), and the
latest known price of all of them in batches (`market/table/page`). Every call runs on one mytrade
tab and session, one at a time, and each response comes back in its own `{ data, isValid, errors }`,
so a failure on one security does not hide the others. The other mytrade getters work as before,
one session per call, on the same session code.

`getSecuritiesInfo` now types `View.Account` and the account's holdings
(`View.Account.AccountPosition.Balance[]`).

The package now exports `MytradeSessionEndedError`, which `getSecurityPrices` throws when the mytrade
session dies mid-run, and `MytradeSessionTimeoutError`, which the mytrade getters throw when the SPA
never boots, so callers can tell them apart.

`getSecurityPrices` and `getSecuritiesInfo` validate in two tiers. `isValid` and `errors` report
every difference from a strict schema that models every field the bank sends, including every field
of a holding and of a `View.Meta` security, as readable `path: message` lines. The same issue on
several list items is one line naming their indices and a count (`Entry[0,7].NewField: … (×2)`),
and the list is cut at 50 lines, the last saying how many more there were. `data` is returned
whenever the fields callers use are intact, even when `isValid` is false, so a response that only
gained a field, or changed one that is not used, keeps its data.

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

`getSecurityPrices` drops a response's data (`data: null`) when a used field broke anywhere in it,
for an error body, for a history answered for another key, and for a history whose entry dates are
not the exchange's midnight (`T00:00:00` or `T00:00:01` with its offset, or a date alone), since
the day of such a price is ambiguous. Every date must be a real calendar day. A table row's
`LastKnownRateDate` is read by its date part at any time of day; an intraday time at UTC offset 0
is reported in the strict tier (the bank may have switched to UTC), a rule to tighten after the
first live run. It also checks each answer against
its request, keeping the data but setting `isValid: false`: a history with entries outside its range
or two entries on one date, and a table batch that does not answer for exactly the keys it asked
for, once each, or whose `-Total` is missing, not a number, or differs from the rows returned. The
problem comes first in `errors`, naming up to ten dates or keys. Consumers use only the entries and
rows asked for, skip any key with more than one row, skip an entry whose close is null, and dedupe
history entries on (key, date).
