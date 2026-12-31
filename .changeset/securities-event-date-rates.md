---
'@accounter/server': patch
---

Securities are priced at the representative rate of the date each action happened on, in the
ledger and in the capital gain alike, so the books and the semi-annual report agree:

- A buy, sale or series exchange is priced at its trade date, a redemption at its redemption date,
  a dividend or interest payment at its payment date, and a dividend in kind at its distribution
  date. The ledger used the date the cash was debited. The whole entry is priced at that date, the
  bank's leg included, and each lot's exchange-rate PnL is measured from its acquisition's date,
  so a disposal's exchange-rate entry equals the capital gain's `exchangeRateGain`. A cancelled buy
  is priced at the date of the buy it cancels, so the two net out.
- A new `SecurityExecution.eventDate` field shows the date and where it came from.
- An entry priced at its event date is booked on it: its invoice date is the event date, and its
  value date stays the day the cash moved, so bank reconciliation still matches. A sale or
  redemption revaluation is booked on the sale's event date and its details name each sold lot's
  rate day (`cost rate of DD/MM/YYYY`). A cancelled dividend or interest payment, priced at the
  payment it cancels, keeps its own dates and notes that payment's rate day in its details. An entry
  its event date would book into the locked period is flagged on the charge.
- `setSecurityExecutionEventDate` and `clearSecurityExecutionEventDate` correct an execution's
  event date by hand, with a note. The correction is stored apart from the scraped row, so a
  re-scrape keeps it. Both refuse an execution whose trade date or event date is in the locked
  period, and a new date on or before the ledger lock; `SecurityEventDate.isLocked` tells which.
- The ledger flags an execution for review when its dates are out of order, when a trade settled
  more than five business days after it traded, or when its price is more than 25% away from the
  security's EODHD day-end price on the trade date. Setting the event date by hand, even to the same
  date, confirms it and clears the flag.

Existing ledgers are not changed until they are regenerated; the regenerated ones will differ on
every foreign-currency trade whose cash settled on another day.
