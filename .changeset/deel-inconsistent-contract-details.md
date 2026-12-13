---
'@accounter/server': patch
'@accounter/client': patch
---

Deel sync no longer fails with "Inconsistent contract info" when a Deel fee row shares a worker's
contract ID and comes before the worker's own row. Fee rows, and rows without a contractor
identifier, are now skipped wherever they appear, and only the contract details that get stored
(contractor ID, name and start date) are compared. Deel's new `ic_contract_fees` rows are treated as
fees, so they are no longer linked to the worker's contract. When the details do disagree, the error
shows both versions field by field, marks the fields that differ, and names the invoice each came
from. Manual automation step errors now keep their line breaks.
