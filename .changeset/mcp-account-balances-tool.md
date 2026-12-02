---
'@accounter/server': minor
'@accounter/mcp-server': minor
---

Expose bank-reported account balances. The server gains
`financialAccountBalances(accountIds, ownerIds, asOfDate)`, which returns, per bank account and
currency, the newest balance the bank reported, with the date it is from and the bank feed it was read
from (`source`). Only rows a bank positively reported a balance on count, each feed by its own rule:
Poalim (`serial_number` / `event_number` order the day) and Discount (`operation_order`) on every
movement, Otsar Hahayal ILS on the row the bank marks as the last of its day, Otsar Hahayal foreign
currency on the rows where the bank states one. Rows that store `0` for want of a balance (SWIFT fees,
deposits, cards) are never read as one. `ownerIds` restricts the result to the given owning
businesses. The MCP connector exposes it as `accounter_get_account_balances`, forwarding the caller's
resolved scope as `ownerIds`, measuring freshness against today in Israel, with per-currency totals
and caveats.

Also fixes `Transaction.balance`, which labelled every balance as ILS: it now carries the transaction's
own currency.
