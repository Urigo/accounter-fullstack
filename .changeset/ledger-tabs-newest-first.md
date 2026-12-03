---
'@accounter/server': minor
'@accounter/client': patch
---

`ledgerRecordsByFilters` takes an optional `newestFirst` filter. It orders by invoice date, value
date and id descending, so when more records match than `limit`, the oldest are the ones left out.
The default order is unchanged. The business and tax category Ledger tabs now ask for newest first,
so a capped view drops the oldest records instead of the newest. The tab still shows them oldest
first, and its truncation notice now says that older records may be missing.
