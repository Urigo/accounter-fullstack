---
'@accounter/server': patch
---

Mark every INSERT parameter that goes into a NOT NULL column with no default as required (`!`), so
passing `null` or leaving it out fails the typecheck instead of the insert. The callers that could
send a null now refuse it with a clear error before writing: the business-trip expense mutations
check the employee payment's date, amount, currency and employee before creating the expense, the
scraper validators name the missing Poalim or Max field, and Leumi and Payoneer uploads without a
business are refused. When two email ingests share an idempotency key, the second now reads the
stored record instead of re-running the insert, which failed on its missing NOT NULL values.
