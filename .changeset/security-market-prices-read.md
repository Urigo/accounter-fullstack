---
'@accounter/server': minor
---

Reads the securities' market prices scraped from Bank Hapoalim. `SecurityBusiness.marketPrice(date)`
is the last price stored on or before a date, and `SecurityBusiness.marketPriceHistory(from, to)`
lists the stored prices in a range. Each `SecurityMarketPrice` carries its own date and source, the
bank's raw close, currency divider and currency code, and the real price of one unit. For a foreign
security that price undoes the bank's split adjustment, using the splits the owner's execution
records show and the bank's recorded rewrites of its price history.
`SecurityPosition.marketValue(date)` values a position on a date, in the price's currency and in
the local currency, valuing each account's units with a split counted from that account's own
booking of it.
