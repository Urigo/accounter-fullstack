---
'@accounter/server': patch
---

Continue #4868 for the remaining named providers (`admin-context`, `financial-entities`,
`financial-accounts`, `reports/dynamic-report`): clear caches **after** the writes resolve.

- `AdminContextProvider`: `updateAdminContext` and `updateSecuritiesContext` clear the request
  context, its initializing promise and the owner DataLoader only after the write/transaction
  resolves (then cache the normalized result).
- `FinancialEntitiesProvider`: `updateFinancialEntity`, `insertFinancialEntity`,
  `batchInsertFinancialEntities`, `deleteFinancialEntityById` and `replaceFinancialEntity` clear
  the by-id loader, all-entities cache, sort-code map cache and sub-entity provider caches after
  the write completes; `entityBySortCodeMapCache` is now cleared with them.
- `FinancialAccountsProvider` (`insertFinancialAccounts`, `deleteFinancialAccount`),
  `FinancialBankAccountsProvider` (`insertBankAccounts`, `deleteBankAccount`) and
  `FinancialAccountsTaxCategoriesProvider` (update/delete/insert) invalidate their loaders/caches
  after the write resolves.
- `DynamicReportProvider`: every template/snapshot write (`insertSnapshot`,
  `updateTemplateWithSnapshot`, `captureSnapshot`, `updateTemplateName`,
  `insertTemplateWithSnapshot`, `deleteTemplate`, `lockTemplate`, `unlockTemplate`) now calls
  `invalidateByOwnerId` after the write/transaction resolves.

Tests: added fake-DB ordering tests for financial entities (4), financial accounts providers (7)
and two dynamic-report lock tests asserting `invalidateByOwnerId`/`invalidateFinancialEntityById`
run only after the write resolves; existing admin-context and dynamic-report tests still pass
(4 files / 40 tests in the targeted run).
