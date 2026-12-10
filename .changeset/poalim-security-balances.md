---
'@accounter/server': minor
---

Store the bank's own per-holding figures of Poalim securities accounts and compare them with the
holdings the server derives from executions.

The new `uploadPoalimSecurityBalances` mutation (scraper role) takes each securities account's full
holdings list at a scrape: units, start-of-day units, rates, value in the holding's currency and in
shekels, the bank's average cost, currency, source and sub-account. The server keeps one row per
holding per day in `poalim_security_balances`, the day's latest scrape: an older scrape never
overwrites a newer one, and a holding a newer scrape of the same day no longer lists is removed.
Earlier days are never touched. It returns inserted, updated, unchanged and deleted counts.

`SecurityPosition.bankBalances` gives the bank's latest figures for a holding in each account,
with the units the account's executions add up to by that day and whether they agree within 0.0001
units (start-of-day units against the executions before the day when the bank reports them).
`SecurityPosition.bankUnitsMatch` is false when any account disagrees, which points to a missing or
misread execution such as a split booked in an unusual way. A holding the account's latest scrape no
longer lists is reported as held at zero.
