---
'@accounter/server': patch
---

The payroll audit also re-checks months that were paid outside Accounter: a month with no finalized
payroll run is audited from its salary records (imported or entered by hand), so the whole salary
history can be checked against the rules, not only the months Accounter calculated.
