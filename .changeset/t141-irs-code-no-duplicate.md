---
'@accounter/client': patch
'@accounter/server': patch
---

- A tax category or business no longer gets an IRS code of its own that only repeats its sort code's
  default, from any form, batch update, import or agent: it follows its sort code. A code that
  differs from the default of an earlier year is kept, so that year's reports do not change
- Changing the sort code no longer drops an IRS code the user chose
- The classification screen says when an entity already followed its sort code to the code it was
  moved to
