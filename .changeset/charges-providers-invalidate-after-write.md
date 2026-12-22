---
'@accounter/server': patch
---

Continue #4868 on the charges surface: `MiscExpensesProvider` and `TransactionsProvider` now
invalidate their DataLoader caches **after** their writes resolve (and for the expense moves/deletes,
clear both the pre-write and post-write charge/entity keys, so an in-flight read cannot leave the
old row cached).

- `MiscExpensesProvider`: `insertExpense`, `insertExpenses`, `replaceMiscExpensesChargeId`,
  `updateExpense` and `deleteMiscExpense` clear the affected charge, financial-entity and by-id
  loader keys after the write. `updateExpense`/`deleteMiscExpense` remember the pre-write keys
  (or use the `RETURNING *` row) so moves between charges or entities clear both sides.
- `TransactionsProvider`: `replaceTransactionsChargeId` and `updateTransactions` call
  `clearCache()` after the write, clearing both the by-charge and by-id loaders.
