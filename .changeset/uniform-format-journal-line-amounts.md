---
'@accounter/server': patch
'@accounter/client': patch
---

Uniform format export: a journal line (B100) now carries the amount of its own side of the ledger
record. Until now every line of a record carried the record's main amount, so a record that splits
a side between two accounts (an invoice with VAT) did not balance in the file and its lines did not
add up to the account totals (B110). The second credit account is now written by its own amount: it
was skipped when the first credit account had none, and written with no amount of its own
otherwise. A negative amount keeps its sign, as the account totals count it.

Amounts are written in whole agorot and the totals of an account are its lines added up, so the
file ties as written; a total can differ from the trial balance by the rounding of its lines. The
export is refused, with a message that lists the charges and the accounts, when the ledger of a
charge does not balance or the lines of an account are not what the ledger has for it. A charge
whose ledger is partly dated outside the period (a transfer over the year end) does not stop the
export: the files come with a warning that names it. The dialog now shows the server's message and
the warnings. Files exported before this change should be exported again.
