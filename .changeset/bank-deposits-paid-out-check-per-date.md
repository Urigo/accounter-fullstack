---
'@accounter/server': patch
---

Bank deposits: when a deposit has several charges on one day, the check of the bank's paid-out
interest now compares it with the interest lines of all those charges. It no longer warns when the
interest line sits in a different charge of that day than the one the bank figures were matched to.
