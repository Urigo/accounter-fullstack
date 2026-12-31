---
'@accounter/mcp-server': minor
---

Add `accounter_create_misc_expense` and `accounter_update_misc_expense`, so an agent can add a
hand-entered ledger movement to a charge, or correct one (its parties, amount, currency, dates or
description) or move it to another charge, without the UI. Both read the charge first and refuse an
id that is not in scope (and the update an expense that is not on the charge) before writing; the
update reports the expense as it was alongside the new state, and a former charge upstream deleted
as empty after a move.
