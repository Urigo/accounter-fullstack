---
'@accounter/server': patch
---

Book units the bank removes from a securities holding without cash (a transfer out under corporate
actions with payment type expiration and no net value). Ingestion gives each removal whose units
left the owner a foreign-securities charge of its own; its ledger moves the FIFO cost of the
removed units from the securities account they were held under to foreign securities fees, at the
rate of the value date. An unknown cost is reported instead of booked, and until the accountant
approves the charge its ledger reports the removal for review.
