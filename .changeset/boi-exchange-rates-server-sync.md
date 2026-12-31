---
'@accounter/server': minor
---

Sync Bank of Israel exchange rates on the server. `ExchangeRatesSyncProvider` fetches BOI's
representative rates (USD, EUR, GBP, CAD, JPY, AUD, SEK; edge.boi.gov.il, CSV) into the global
`exchange_rates` table: a run at startup (a backfill from 2010 on an empty table, otherwise from a
week before the latest stored date) and a daily run at 22:30 UTC, right after midnight in Israel.
Disable it with `EXCHANGE_RATES_SYNC_ENABLED=0`. Today's rate is never stored. Existing rows only
get missing currencies filled; a stored rate that differs from BOI's is kept and logged. An advisory
lock keeps concurrent instances from writing at once. The super-admin `syncExchangeRates(full)`
mutation runs it on demand; `full: true` re-fetches from 2010 to fill gaps left by manual scrapes.

Synced rates are visible at once: `FiatExchangeProvider` is now Operation-scoped instead of keeping
a 24-hour cache. `uploadCurrencyRates` is deprecated.
