---
'@accounter/server': patch
---

The missing-info filter of the charges list, and the header's count of charges that need work,
read each charge's missing info from a stored table instead of computing it for every charge on
each request. Triggers on the tables the rule reads mark what a write puts out of date, and the next
filtered request recomputes only those charges.
