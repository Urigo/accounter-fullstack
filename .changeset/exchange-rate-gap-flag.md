---
'@accounter/server': patch
'@accounter/client': patch
---

Flag a charge whose ledger settles a business across currencies at a rate more than 2% away from
the official exchange rate of that date. `Ledger.exchangeRateGaps` returns each such cross-currency
settlement with its applied and official rates and the gap in percent, and the charge's errors card
lists the ones over the threshold. The conversion charge drawer also shows how far the bank's rate
is from the official one, in percent, and opens by default.
