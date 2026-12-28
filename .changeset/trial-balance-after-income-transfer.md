---
'@accounter/server': patch
'@accounter/client': patch
---

Trial balance: one new choice, "after income transfer" (אחרי העברת הכנסות,
`BusinessTransactionsFilter.afterIncomeTransfer`). Unchecked, as until now, income and expense
accounts show the period's balances. Checked, they close at zero and the period's profit is added to
retained earnings. Nothing is posted in the ledger: the transfer is computed, and total debits still
equal total credits.

The result of the earlier years now sits on the retained earnings account chosen in the business
settings, instead of on a line of its own: in its opening balance on the trial balance, on its card
in the yearly ledger report (screen, CSV and Excel), and in the new opening balance of a single
account card. The totals of every report are the same as before; only the row the amount is on
changes. A business with no retained earnings account keeps the separate "Retained earnings (prior
years)" line, and gets a second one for the income transfer; nothing fails. The separate lines also stay when
the report covers several businesses or is filtered to some accounts, where the amount does not
belong on one account's row.

A single account card (the ledger records of one account) now opens with the account's balance
before the from date (`BusinessTransactionsFromLedgerRecordsSuccessfulResult.openingBalance`), and
its running balance starts there: a balance sheet account at its balance, an income or expense
account at what it accumulated since 1 January, the retained earnings account at its balance plus
the earlier years' result. The screen that shows the card decides whether it has one: a card
on its own does, a row of the trial balance does when the report has opening balances, a row of the
dynamic report does not. A card covering several businesses has none.

The trial balance link of annual audit step 05 opens from 1 January of the audited year instead of
from 1900, so income and expense accounts show the audited year alone.
