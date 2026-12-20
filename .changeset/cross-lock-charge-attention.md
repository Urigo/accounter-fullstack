---
'@accounter/server': patch
---

Flag charges that span the ledger lock (#5742, bug 3): a charge with dates on/before the lock and
also open-period dates after it now reports `invalidLedger: DIFF` (needs attention) instead of
being treated as fully locked and `VALID`. `isChargeLocked` and the new `chargeSpansLedgerLock`
share one date-bounds helper so both min and max dates are read in a single set of meta loads.
