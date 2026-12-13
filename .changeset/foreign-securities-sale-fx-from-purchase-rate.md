---
'@accounter/server': patch
---

Foreign securities: the rate PnL of a foreign-currency sale or redemption is now measured from each
lot's purchase rate, so the charge shows the whole exchange-rate result from purchase to sale. It
used to be measured from the last year-end revaluation the lot was held over. What that revaluation
booked is left on the securities account in shekels, and the next year-end revaluation reverses it.
Ledgers already generated change only when regenerated.
