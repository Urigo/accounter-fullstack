---
'@accounter/server': minor
---

Fetch every Bank of Israel currency and its full rate history. The BOI sync now requests the
dataflow without a series key and keeps every daily `RER_<CCY>_ILS` series it finds — CHF, DKK,
NOK, ZAR, JOD, EGP and LBP next to the seven it had, and retired currencies such as DEM for the
dates they were quoted — with `UNIT_MULT` applied exactly (JPY per 100, LBP per 10). With no BOI
rate stored, the sync fetches the whole history, from 1948, so the first run after deploy backfills
it; the request timeout is raised to 180 seconds for that download.
