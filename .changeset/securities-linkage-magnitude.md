---
'@accounter/server': patch
---

A foreign-currency securities sale or redemption where the exchange rate fell no longer gets a false
ledger error about the bank's linkage. The bank reports the linkage without a sign, positive whether
the rate rose or fell, so the check now compares its size with the size of the exchange-rate
profit/loss.
