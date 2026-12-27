---
'@accounter/server': patch
---

Uniform format export (קבצים במבנה אחיד): an account's opening balance (B110 field 1414, and field
1422 for its foreign currency balance) is now written with the sign the Tax Authority's
specification defines: a debit balance is positive and a credit balance is negative. Until now the
sign was the other way round, so a bank account with money in it opened with a minus. The totals of
the period and the journal entries are unchanged.
