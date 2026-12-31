---
'@accounter/server': patch
---

The tax expenses charge settles the year's foreign tax credit in the ledger. Next to the tax
expense, it books a record that debits the tax authority and credits the foreign withholding tax
category (dividends, bond interest) by the amount the tax report shows as covered by the foreign tax
credit, so the authority is owed the tax less the credit and the withheld tax no longer stays as a
balance. The credit booked is never more than the current tax of the year. The computation reads the
withheld tax without that record, so the credit stays the same after the charge is generated.
