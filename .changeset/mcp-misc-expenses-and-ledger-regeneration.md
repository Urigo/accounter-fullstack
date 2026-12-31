---
'@accounter/mcp-server': minor
---

Add `accounter_get_misc_expenses`, `accounter_delete_misc_expense` and `accounter_regenerate_ledger`,
so a review can remove a hand-entered misc expense a real transaction has replaced and regenerate the
ledger of the charges it edited. `accounter_update_document` now echoes the serial number, date and
amount of every kind of document, not only financial ones.
