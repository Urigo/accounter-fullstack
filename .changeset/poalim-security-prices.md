---
'@accounter/server': minor
---

Stores the market prices of securities scraped from Bank Hapoalim, by owner, security and date, in
the new `poalim_security_prices` table. `uploadPoalimSecurityPrices` (scraper role) upserts them in
one transaction: a history close overwrites a last known price for the same date, never the other
way round, a history close that differs from the stored one is applied and its key reported in
`rewrittenSecurityKeys`, and `replaceSecurityKeys` deletes a key's stored history first so a
rewritten history can be uploaded in full. `poalimSecurityPriceTargets` (scraper role) lists the
securities to fetch prices for, each with the day to fetch from.
