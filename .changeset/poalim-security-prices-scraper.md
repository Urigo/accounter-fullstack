---
'@accounter/modern-poalim-scraper': minor
---

Hapoalim securities: security prices, and two-tier validation of the mytrade responses. This entry
covers #5559 (two-tier validation), #5561 (one mytrade session for several calls) and #5541
(security prices). #5560's `getSecuritiesInfo` change has its own entry.

`getSecurityPrices(targets, { toDate })` fetches the market prices of securities from the mytrade
market data API: each target's daily history from its `fromDate` (`market/history`), and the latest
known price of all of them in batches (`market/table/page`). Every call runs on one mytrade tab and
session, one at a time, and each response comes back in its own `{ data, isValid, errors }`, so a
failure on one security does not hide the others. The other mytrade getters work as before, one
session per call, on the same session code.

The package now exports `MytradeSessionEndedError`, which `getSecurityPrices` throws when the
mytrade session dies mid-run, and `MytradeSessionTimeoutError`, which the mytrade getters throw when
the SPA never boots, so callers can tell them apart.

`getSecurityPrices` validates in two tiers, as `getSecuritiesInfo` does. `isValid` and `errors`
report every difference from a strict schema that models every field the bank sends, as readable
`path: message` lines. The same issue on several list items is one line naming their indices and a
count (`Entry[0,7].NewField: … (×2)`), and the list is cut at 50 lines, the last saying how many
more there were; `getSecuritiesInfo`'s `errors` read the same way. `data` is returned whenever the
fields callers use are intact, even when `isValid` is false, so a response that only gained a field,
or changed one that is not used, keeps its data.

`getSecurityPrices` drops a response's data (`data: null`) when a used field broke anywhere in it,
for an error body, for a history answered for another key, and for a history whose entry dates are
not the exchange's midnight (`T00:00:00` or `T00:00:01` with its offset, or a date alone), since the
day of such a price is ambiguous. Every date must be a real calendar day. A table row's
`LastKnownRateDate` is read by its date part at any time of day; an intraday time at UTC offset 0 is
reported in the strict tier (the bank may have switched to UTC), a rule to tighten after the first
live run. It also checks each answer against its request, keeping the data but setting
`isValid: false`: a history with entries outside its range or two entries on one date, and a table
batch that does not answer for exactly the keys it asked for, once each, or whose `-Total` is
missing, not a number, or differs from the rows returned. The problem comes first in `errors`,
naming up to ten dates or keys. Consumers use only the entries and rows asked for, skip any key with
more than one row, skip an entry whose close is null, and dedupe history entries on (key, date).
