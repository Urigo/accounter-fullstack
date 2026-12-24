---
'@accounter/client': patch
---

Read the user context, the header's counts and the lists the pickers offer through Relay. All
Charges, the business and tax category pages, the VAT report and the balance report now load without
a request through urql. A list is kept once for the whole app and read again after a save.
