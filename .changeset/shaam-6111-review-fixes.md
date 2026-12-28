---
'@accounter/client': patch
'@accounter/server': patch
---

The 6111 report no longer shows the file's "no" values as answers: a business without a software
registration number or without IFRS is ticked "no" instead of "yes, 99999999" and "yes, from 9999".
Choosing amounts in thousands is now a blocking issue, because the report writes whole amounts.
"Hide empty fields" keeps a line with a manual amount, the report stays in place while it reloads
after a save, and business type 99 is no longer offered in the business admin settings.
