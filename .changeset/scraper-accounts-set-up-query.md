---
'@accounter/server': minor
---

New `scraperAccountsSetUp(source, accounts)` query for scraper API keys: which of the given
accounts and cards an upload from that source would be refused for (`ACCOUNT_NOT_SET_UP`), and
why (not set up, no bank details, or another bank or branch), without uploading anything. It
checks them with the same rule the source's uploads use, so the pre-check and the upload cannot
disagree. `LEUMI` is the first source it supports.
