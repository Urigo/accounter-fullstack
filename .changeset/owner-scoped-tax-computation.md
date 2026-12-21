---
'@accounter/server': patch
---

Make the annual tax computation owner-scoped (#5207): every caller passes the owner it computes for, and `calculateTaxAmounts` reads that owner's admin context (fine/gift/salary-excess and foreign-securities tax categories), filters excluded tax categories and business trips by owner (`getBusinessTripsByDates` gained an `ownerId` filter), and `loadOwnerLedger` reads only the owner's financial entities and sort codes (`getSortCodesByOwnerIdLoader`). The tax report and tax-expense charge pass their owner; 6111 and 1214 can now compute for any business in the read scope. The 1214 active-owner guard and `isActiveReport1214Owner` are removed, and 1214 computes the books of the requested business directly.
