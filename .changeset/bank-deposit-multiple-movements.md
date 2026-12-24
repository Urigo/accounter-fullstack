---
"@accounter/server": patch
"@accounter/client": patch
---

A bank deposit charge can hold several deposits and withdrawals. Each one is now principal, booked and
replayed on its own date; before, only the largest line of the charge was, and every other line was
booked as interest. The bank's description tells interest from principal; where it does not say, the
largest line of the charge is still the principal.
