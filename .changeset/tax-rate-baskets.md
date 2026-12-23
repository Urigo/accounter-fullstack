---
'@accounter/server': minor
'@accounter/client': patch
---

When a business has two tax rates (a preferred rate and the regular rate), the tax report and the
year-end tax charge now settle each rate's income apart, following the accountant's ruling: the tax
is each rate on its own profit, and a loss in one is never offset against the other, neither its
income nor its tax. A year can therefore have both a tax to pay and a loss to carry forward. With
one rate nothing changes.

- The tax report shows the loss of each rate (`taxableIncomeLoss`, `specialTaxableIncomeLoss`).
- The unrealized securities fair value and currency revaluation no longer count in the sort code
  991 income. They were taken out of the profit on the other income's side, which moved them from
  one rate to the other.
- The tax charge books a deferred tax asset per rate (the loss at its own rate) and marks each
  record with its rate, so a carried loss lowers only the tax of the income it came from. Deferred
  tax records booked before this stay usable against either. Regenerate the tax charge of a year
  with two rates to apply it.
