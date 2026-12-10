---
'@accounter/server': minor
---

Store the bank's own per-holding figures of Poalim securities accounts and compare them with the
holdings the server derives from executions.

The new `uploadPoalimSecurityBalances` mutation (scraper role) takes each securities account's full
holdings list at a scrape: units, start-of-day units, rates, value in the holding's currency and in
shekels, the bank's average cost, currency, source and sub-account. The server keeps one row per
holding (security key and sub-account) per day in `poalim_security_balances`, the day's latest
scrape, and records each account's latest scrape of the day in `poalim_security_balance_scrapes`,
also when it listed nothing. The day is the scrape's calendar day in the tenant timezone constant.
An account item no newer than the recorded scrape is skipped whole; a newer one replaces the day's
holdings and marks those it no longer lists as unlisted, at zero units with their morning units.
Concurrent uploads of one account and day run one after the other. Earlier days are never touched. It returns inserted, updated, unchanged and
zeroed counts.

`SecurityPosition.bankBalances` gives the bank's latest figures for a holding in each account it
was listed or traded in, with the units the account's executions add up to by that day and whether
they agree within 0.0001 units. Start-of-day units are compared with the executions before the day,
or with those plus the day's transfers and stock distributions, so a split booked on the day is no
mismatch. `SecurityPosition.bankUnitsMatch` is false when any account disagrees, which points to a
missing or misread execution such as a split booked in an unusual way. A holding an account's latest
scrape does not list is reported as held at zero and compared with every execution through that
day, since its start-of-day units are not known; an account never scraped is left out.
