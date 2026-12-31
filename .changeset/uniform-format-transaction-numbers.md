---
'@accounter/server': patch
---

In the uniform format export (מבנה אחיד), all the journal lines of a charge now share one
transaction number (field 1353), and no two charges share one. The numbers were taken from the
digits of each ledger record's id, so two records could get the same number and it could be 0. They
now run from 1 by the first invoice date of the charge in the period and then by charge id, the
lines are numbered 1, 2, 3 across the whole charge (field 1354), and the file lists them in that
order. The matching field (field 1371) holds the last 10 characters of the charge id instead of the
first 10, which charges created within a few seconds of each other share.
