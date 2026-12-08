---
'@accounter/server': minor
---

Store every Bank of Israel currency and its full rate history. Fiat rates move from one column per
currency (`exchange_rates`) to one row per date and currency (`fiat_exchange_rates`, rates as exact
decimals, with their source and BOI series). The BOI sync now requests the dataflow without a series
key and keeps every daily `RER_<CCY>_ILS` series it finds — CHF, DKK, NOK, ZAR, JOD, EGP and LBP
next to the seven it had, and retired currencies such as DEM for the dates they were quoted — with
`UNIT_MULT` applied exactly (JPY per 100, LBP per 10). Its first run fetches the whole history, from
1948. A stored rate that differs from BOI's is now replaced and reported, and a trigger keeps every
replaced or deleted rate in `fiat_exchange_rate_revisions`; rates copied from the old table that BOI
matches are relabelled as BOI's. The old table is kept as `exchange_rates_legacy`, and
`exchange_rates` is now a writable view of the seven original currencies. Readers look rates up by
currency code, so a new currency needs no migration. New `missingExchangeRates(fromDate, toDate)`
query lists currencies with no rate on a day others have one. `syncExchangeRates` returns
`confirmed` and `revisions` instead of `updated` and `conflicts`.
