---
'@accounter/server': minor
---

Reads the securities' market prices scraped from Bank Hapoalim. `SecurityBusiness.marketPrice(date)`
is the last price stored on or before a date, and `SecurityBusiness.marketPriceHistory(from, to)`
lists the stored prices in a range. Each `SecurityMarketPrice` carries its own date and source, the
bank's raw close, currency divider and currency code, and the price of one unit in the units the
owner's executions count on that date. For a foreign security that price undoes the bank's split
adjustment, using the splits the owner's execution records show and the bank's recorded rewrites of
its price history. For any real price (every Tel Aviv price, and a last known one) it multiplies
back a price from between a split taking effect and the bank booking it.
`SecurityPosition.marketValue(date)` values a position on a date, in the price's currency and in
the local currency, valuing each account's units with a split counted from that account's own
booking of it. Its `splitAdjustmentConfirmed` says whether that value is settled. A split whose
ratio cannot be read for certain (not a whole multiple, accounts disagreeing, or read off a holding
traded in the booking lag with nothing to confirm it), and a split booked under another of the
security's keys, convert nothing and leave unconfirmed every value that may lie across them. A
split another key books as the same event as a resolved split of the key (a dual listing) joins
it instead, each account counting it from its own booking.
A rewrite of the bank's history that fits a later split and, read as a late rewrite, an earlier split
of the same ratio too is given to neither until a later rewrite settles it: both splits stay
unconfirmed meanwhile.
