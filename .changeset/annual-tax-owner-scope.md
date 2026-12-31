---
'@accounter/server': patch
---

The annual tax computation is now that of the business it is asked for, whichever business is the
active one (#5207). For a business other than the active one, the 6111 report and everything built
on the same computation used the active business's corporate tax rates and the business trips of
every business the user can read; the tax report and the tax expenses charge of the active business
also counted the other businesses' trips. Tax categories, sort codes, corporate tax rates and
business trips are now all read for the reported business, and a foreign-currency asset's cost is
converted to its owner's local currency. Form 1214 computes its amounts from the books of any
business the user can read (it skipped a business that was not the active one), and the 6111 tax
rate check runs for it too. A business without an admin context is refused instead of being
computed with the active business's settings.
