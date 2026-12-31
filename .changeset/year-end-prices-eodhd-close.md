---
'@accounter/server': patch
'@accounter/client': patch
---

The securities fair value charge and the Securities Year-End Prices screen fall back on the EODHD
closes. A holding with no price entered is measured at the bank's market price, as before, and when
the bank has none to use (none stored, too old, unknown currency, or in another currency than the
holding) at the EODHD close of the last trading day on or before 31/12: the close as traded, never
the adjusted one, in the holding's currency, at most 7 days old (14 for a fund's NAV). A close is
not used for a bond, when a split was booked soon after it, while the bank's price may be missing a
split, before EODHD was asked for the closes up to 31/12, or for a year that is not over. The ledger entry names the listing and the trading day it was measured at.

The screen shows where each price comes from and its date (entered, bank, EODHD listing), and points
out an EODHD close that is more than 1% away from the bank's price of the same day (2% for another
day; above 5% it asks for the price to be checked and entered). `SecurityYearEndHolding` gains
`priceSource`, `eodPrice`, `eodPriceDate`, `eodPriceSymbol`, `eodPriceIssue` and
`priceSourcesDeviation`.
