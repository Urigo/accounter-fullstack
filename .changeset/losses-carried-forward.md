---
'@accounter/server': minor
'@accounter/client': minor
---

The tax report uses the tax losses of earlier years. Under the annual tax it shows, for each kind of
loss, what the year opens with, what it offsets and what it carries to the next year, and then the
tax after the losses of earlier years. The kinds are kept apart: a loss at one tax rate is not
offset against income at the other, and a capital loss only against capital gains.

The balances are computed year by year from the start of the books, so a loss is carried also before
its year is locked or its tax charge generated. An opening typed on form 1344 (losses from before
the books) replaces the computed one of its column from that year on, and is marked as typed. The
report warns when the losses can still change because an earlier year is not locked, when typed losses
are not counted or may be counted twice, and when the ledger's deferred tax asset, which the year-end tax
charge uses, would save another amount.

After a year that has no corporate tax rate, or whose tax could not be computed, it is not known
what is left of the losses: the report uses no computed losses from then on, and says so, until the
losses of earlier years are typed on form 1344.

The year-end tax charge uses only the losses booked in the ledger, as before. It now warns when
losses of earlier years save another amount of tax on the tax report than in the charge, and names
the years whose tax charge is missing.

The annual tax line itself and the booked tax charges do not change. New on `TaxReportYear`:
`carriedLosses` and `taxAfterCarriedLosses`.
