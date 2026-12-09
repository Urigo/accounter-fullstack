---
'@accounter/server': patch
'@accounter/client': patch
---

Flag a charge with the "Invoice-Payment currency difference" switch on whose main transactions paid
its main documents at a rate more than 2% away from the official exchange rate of the payment's
date. `Ledger.exchangeRateGaps` returns that rate against the official one and the gap in percent,
from the same documents and transactions metadata the currency-difference check uses, and the
charge's errors card lists it when it is over the threshold. Charges with the switch off have none.
The conversion charge drawer also shows how far the bank's rate is from the official one, in
percent, and opens by default.
