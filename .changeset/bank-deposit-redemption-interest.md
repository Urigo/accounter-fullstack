---
'@accounter/server': patch
---

Bank deposits: a deposit redeemed at the end of its term no longer closes unbalanced. The bank's
tax-collection row for a redemption ("פרעון") is now read as interest paid out, like a withdrawal
("משיכה"); a row with an unknown description is warned about (and read as paid out on the event that
empties the deposit). Inferred capitalized interest never replaces a bank figure any more, and a
closed deposit that still carries unexplained principal is reported instead of silently booked.
