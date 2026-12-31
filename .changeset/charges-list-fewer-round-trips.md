---
'@accounter/server': patch
---

The charges list (All Charges, and the Charges tab of the business and tax category pages) makes
fewer database round trips. Each row's type, tags, misc-expense count and depreciation count now
come from the list statement itself, the admin context loads in one statement instead of two, and
the list statement no longer reads as a write to the request's database client, which used to
commit and reopen the transaction after it.
