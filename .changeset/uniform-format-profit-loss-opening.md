---
'@accounter/server': patch
'@accounter/client': patch
---

Uniform format export (קבצים במבנה אחיד): income and expense accounts (sort codes 800 to 999) now
open the period at zero, as on the year-end trial balance and the yearly ledger. Until now they
opened with their balance from all the earlier years. The profit or loss of the earlier years opens
on the retained earnings account, so the opening balances of the file add up to zero. In a period
that starts after 1 January, an income or expense account opens at what it accumulated since 1
January of that year.

The retained earnings account is a new setting of the business, "Retained earnings", in a new
"Equity" card on the admin tab of the business page (`retainedEarningsTaxCategoryId` in the admin
context). It has to be a balance sheet tax category. When the earlier years have a profit or loss
and the setting is empty, the export stops with a message saying what to set. Once a ledger lock is
set, a chosen account cannot be replaced by another.
