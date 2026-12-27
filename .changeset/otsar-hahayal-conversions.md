---
'@accounter/server': patch
---

Otsar Hahayal currency conversions now come in as one conversion charge. The bank reports the two
sides (the shekel account and the foreign currency account) as separate rows with nothing to tie
them, so each got a common charge of its own. A row the bank describes as a conversion now gets a
charge of type CONVERSION, and joins the charge of the other side when exactly one fits: same
account number, same day, another currency, opposite direction. Two conversions of one day stay
apart, each typed as a conversion, for a person to pair. Rows already imported are not changed.
