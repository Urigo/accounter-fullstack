---
'@accounter/server': minor
'@accounter/client': minor
---

The semi-annual securities report lets the accountant choose which dividends and interest the
year's capital loss offsets (s.92(a)(4)), so foreign tax credit is not lost on income that had
foreign tax withheld. `securitiesSemiAnnualReport` takes a `capitalLossOffset` argument with a rule
(`NOT_COVERED_BY_FOREIGN_TAX_CREDIT`, the default; `ALL_TAXABLE_INCOME`, the earlier behaviour;
or `SELECTED_ITEMS` with ledger record, charge or execution ids). The default now follows the annual
tax computation: the loss does not offset the income whose tax the foreign tax credit covers (the
creditable foreign tax divided by the rate, per kind and locality), and carries forward instead.
Reports with foreign tax withheld on their dividends or interest can show a smaller offset and a
larger loss carried than before; choose "All taxable income" to reproduce a report filed under the earlier rule: it keeps the earlier
calculation exactly, the order the loss and the expenses are spread in included. One correction
applies to every rule: a foreign tax withholding line edited down to the foreign tax alone is now
read as all foreign tax, as the annual computation reads it, where it was split again into foreign
and Israeli tax. The selection applies to the whole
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
