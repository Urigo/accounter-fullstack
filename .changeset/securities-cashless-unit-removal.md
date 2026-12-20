---
'@accounter/server': patch
---

Book units the bank removes from a securities holding without cash (a transfer out under corporate
actions with payment type expiration and no net value). Ingestion gives each removal whose units
left the owner a foreign-securities charge of its own, with a misc expense dated on the execution
that moves the FIFO cost of the removed units from the securities account they were held under to
foreign securities fees. When the cost is unknown the charge is created without one, and its ledger
says why; the ledger also reports a misc expense that differs from the FIFO cost, and, until the
accountant approves the charge, the removal itself for review.
