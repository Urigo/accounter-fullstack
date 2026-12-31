---
'@accounter/server': minor
'@accounter/client': patch
---

`saveFinancialStatementsSettings` now refuses a save over existing settings that does not send `expectedUpdatedAt`, the `updatedAt` they were read with. Before, such a save replaced whatever someone else had saved. The first save of a year still needs none.
