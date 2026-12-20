---
'@accounter/server': patch
---

Continue #4868: clear provider caches after the write instead of before in the remaining providers, as in #5819–#5832. Fixed `IssuedDocumentsProvider` (update/delete/insert), `DepreciationProvider`, `DepreciationDisposalsProvider`, `DepreciationCategoriesProvider`, `BankDepositsProvider` insert, `SortCodesProvider` adds, `SalariesProvider` insert/update, `LeaveBalancesProvider` upsert/delete, `UnbalancedBusinessesProvider` writes (including clearing after delete-by-business), `DeelInvoicesProvider` insert/update, `DeelContractsProvider` insert and `CryptoExchangeProvider` rate inserts. A read running in the same request during the write can no longer cache pre-write rows that the mutation payload then returns.
