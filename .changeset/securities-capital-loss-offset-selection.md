---
'@accounter/server': minor
'@accounter/client': minor
---

The semi-annual securities report lets the accountant choose which dividends and interest the
year's capital loss offsets (s.92(a)(4)), so foreign tax credit is not lost on income that had
foreign tax withheld. `securitiesSemiAnnualReport` takes a `capitalLossOffset` argument with a rule
(`ALL_TAXABLE_INCOME`, the default and the earlier behaviour; `NO_FOREIGN_TAX_WITHHELD`; or
`SELECTED_ITEMS` with ledger record, charge or execution ids). The selection applies to the whole
year, so in the second half it also decides what the first half's loss offset and carried. The
report gives the rule it used and, for each income record, whether the loss could offset it and how
much it did. An income record's `id` is now unique to the report, since its offset depends on the
selection; the ledger record's id moves to the new `ledgerRecordId` field. In the second half, the report also lists the first half's records with what the selection let
the first half's loss offset there (`firstHalfIncomeItems`,
`firstHalfCapitalLossOffsetAgainstOwnIncome`), and an issue asks to check that against the first
half's report as filed. In the client, a "Capital loss offsets" picker sets the rule, and with "Only
the items selected" each record in Appendix B gets a checkbox; in the second half the first half's
records are listed there too. A record is selected by its execution's id, else its charge's, which
outlast a ledger regeneration. The selection is kept in the URL for the year.
