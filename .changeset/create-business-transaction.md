---
'@accounter/server': patch
---

`insertNewBusiness` creates the financial entity, the business row and its tax category match in
one database transaction. A failure in any of them rolls all of them back, instead of deleting the
entity afterwards.
