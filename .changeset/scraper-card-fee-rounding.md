---
'@accounter/server': patch
---

The Isracard and Amex upload check treats a card fee as zero the way the insert trigger does: after
rounding it to the two places `payment_sum` stores, so a `0.004` fee needs no card set up. Also
note, from the account check added for every upload: a Leumi bank account now needs its bank
details (bank 10) too, and is refused with `NO_BANK_DETAILS` without them.
