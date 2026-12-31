---
'@accounter/server': patch
---

The "Merge charges by reference" automation has its own rule for Otsar Hahayal, in place of the
Bank Hapoalim one. An Otsar Hahayal reference does not name one event: every row of a card carries
the card's id, and the bank account reuses one reference for every payment to the same payee, every
monthly fee of a kind and every trade in a security. Run on such rows, the Hapoalim rule chained
months of unrelated card purchases into one charge. Otsar Hahayal rows now merge only when they are
one event on the same day: a bank movement and the fees charged with it, such as a transfer and its
commissions, or a card fee and the waiver that cancels it. Charges already merged by the old rule
stay as they are.
