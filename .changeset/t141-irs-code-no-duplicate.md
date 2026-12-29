---
'@accounter/client': patch
'@accounter/server': patch
---

- A tax category or business no longer gets an IRS code of its own that only repeats its sort code's
  default, from any form, batch update, import or agent: it follows its sort code
- Changing the sort code no longer drops an IRS code the user chose
