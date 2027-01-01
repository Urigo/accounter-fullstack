---
'@accounter/server': patch
---

Absorb the bank feed's two-decimal quantity rounding residue in FIFO cost basis (`QUANTITY_ROUNDING_PER_LOT`): a whole-position fund sale no longer fails with phantom missing units, and a rounding residue after an earlier sale or transfer out no longer marks the account's opening position as unknown. Shortfalls above the tolerance are still reported as missing.
