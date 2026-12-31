---
'@accounter/server': patch
'@accounter/client': patch
---

The trial balance and the uniform format export classify their accounts by the sort codes of the
report year, as the yearly ledger does. An account that has since moved to another sort code is
grouped under the one it had in that year, and that one decides whether it is a profit and loss
account, which opens at zero. The account card opens by the same rule. On the API, each row of
`businessTransactionsSumFromLedgerRecords` has a new `sortCode` field with the sort code of the
report year; `business.sortCode` is still today's.

Reports of earlier years change only for accounts whose move was recorded from a certain year. When
such a move is between a profit and loss sort code and a balance sheet one, the closing retained
earnings of the last year before it and the opening ones of the next year can differ by the balance
of the account: it was part of the result in the one, and is carried on the account in the other.
