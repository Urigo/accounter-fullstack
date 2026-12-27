---
'@accounter/server': patch
---

Uniform format export: a journal line (B100) now carries the amount of its own side of the ledger
record. Until now every line of a record carried the record's main amount, so a record that splits
a side between two accounts (an invoice with VAT) did not balance in the file and its lines did not
add up to the account totals (B110). The second credit account is now written by its own amount: it
was skipped when the first credit account had none, and written with no amount of its own
otherwise. A negative amount keeps its sign, as the account totals count it. The export now fails, listing the charges and the accounts, when the journal lines of the period do not balance or when the lines of an account do not add up to its totals. Files exported before this change should be
exported again.
