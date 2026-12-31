---
'@accounter/server': patch
---

Bank deposits: on a day several deposits of one account have an event, a capitalized-interest row
of the bank's deposits tax report now goes to the same deposit as the paid-out row of its product
that day, instead of being split between the deposits by principal. The split remains for a
capitalized row with no such paid-out row.
