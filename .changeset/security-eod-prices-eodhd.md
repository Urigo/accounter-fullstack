---
'@accounter/server': patch
'@accounter-helper/migrations': patch
---

Day-end prices of foreign securities from EODHD. A daily job (and the super-admin
`syncSecurityEodPrices` mutation) fetches the closes of every security a tenant holds, only for
the days some tenant held it, into new global tables (`security_eod_listings`,
`security_eod_prices`, `security_eod_fetched_ranges`). `SecurityBusiness.eodPrice(date)` reads the
store first and, for a held date not stored yet, asks EODHD and keeps the answer. Set
`EODHD_API_TOKEN` to turn it on; `EODHD_SYNC_ENABLED` and `EODHD_SYNC_MAX_REQUESTS` tune the job.
