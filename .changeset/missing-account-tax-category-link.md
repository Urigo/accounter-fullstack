---
'@accounter/server': minor
'@accounter/client': minor
---

A ledger error for a financial account with no tax category in a currency it books now names the
account and its number (`Financial account "Broker" (U1234567) is missing a tax category for USD`)
instead of its ID. `LedgerValidation` gains `missingFinancialAccountTaxCategories` (the account,
the currency and the business that owns the account), and the charge errors show a "Set USD tax
category for Broker" link for each. It opens the owning business's accounts tab with that account's
edit dialog and a row for the missing currency already added, so only the tax category is left to
choose. The link is `?tab=accounts&editAccount=<id>&currencies=USD`, read alongside the
`?newAccount=1` prefill link and dropped from the address once the dialog opens.
