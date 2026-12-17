---
'@accounter/server': patch
---

Store a charge's first ledger once. A charge without a stored ledger gets its generated records
stored the first time anything generates its ledger, such as validating it. Two generations of
the same new charge that ran at once, in one request or in two, could each find no records and
each store a full set, doubling the charge in the books. The check and the insert now run in one
transaction that locks the charge's row first, so the second generation finds the records the
first one stored and stores nothing. Charges already stored twice show as not matching their
generated ledger, and regenerating them removes the extra copies.
