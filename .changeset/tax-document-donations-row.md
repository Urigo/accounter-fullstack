---
'@accounter/server': patch
'@accounter/client': patch
---

The year's donations are added back in the tax report, as form 6111 does on line 183: a row of their
own, the taxable income and the annual tax include them, and so do the printed tax adjustment
document, form 973 and the year-end tax charge when it is next generated. The tax credit for
donations is not computed. A year without donations does not change.
