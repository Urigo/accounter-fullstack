---
'@accounter/server': minor
'@accounter/client': patch
---

The annual tax computation treats the realized result of securities sales (the gain, the loss and
the exchange rate part of each) as a capital result, whatever sort code its tax categories are on:

- It always counts with the income taxed at the regular rate, never with the business income.
- A capital loss is offset only against the securities dividends and interest of the same year
  (foreign dividends and bond interest), not against interest on bank deposits or any other income.
- What is left of it is carried forward against capital gains only. The year-end tax charge books
  its deferred tax asset apart, and a later year uses it only against its tax on a capital gain.

The tax report shows the capital loss offset in the year (`capitalLossOffset`) and the capital loss
carried forward (`capitalLoss`). Regenerate the tax charge of a year with securities sales to apply
it.
