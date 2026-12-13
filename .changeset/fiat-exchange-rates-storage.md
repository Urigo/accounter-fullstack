---
'@accounter/server': minor
---

Store fiat exchange rates one row per date and currency. Rates move from one column per currency
(`exchange_rates`) to `fiat_exchange_rates`, keyed by date and currency code, with the rate as an
exact decimal, its source (BOI, LEGACY or UPLOAD) and its BOI series. The BOI client keeps the
published rate exactly, applying `UNIT_MULT` as a decimal shift (JPY per 100). A stored rate that
differs from BOI's is now replaced and reported, and a trigger keeps every replaced or deleted rate
in `fiat_exchange_rate_revisions`; rates copied from the old table that BOI matches are relabelled
as BOI's. The old table is kept as `exchange_rates_legacy`, and `exchange_rates` is now a writable
view of the seven original currencies. Readers look rates up by currency code, so a new currency
needs no migration. New `missingExchangeRates(fromDate, toDate)` query lists currencies with no rate
on a day others have one. `syncExchangeRates` returns `confirmed` and `revisions`; `updated` and
`conflicts` are deprecated.
