---
'@accounter/server': patch
'@accounter/client': patch
---

- The opening balances of the uniform format export (מבנה אחיד) add up to exactly zero as written.
  Each is in whole agorot, and what the rounding leaves, an agora or a few, is on the retained
  earnings account. Where no retained earnings account can carry it, a warning names the difference.
- Opening balances that are apart because the ledger from before the period does not balance (a
  charge dated across the start of the period, for example) are left so, and a warning names the
  amounts and the charges.
