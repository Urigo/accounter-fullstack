---
'@accounter/server': patch
'@accounter/client': patch
---

The year's donations are added back in the tax report, as form 6111 does on line 183: a row of their
own, the taxable income and the annual tax include them, and so do the printed tax adjustment
document, form 973 and the year-end tax charge when it is next generated. The tax credit for
donations (section 46) is computed at the regular corporate tax rate, up to the year's ceiling and
the tax due: it has a row of its own on the tax report and in its Excel file, and the annual tax and
the year-end tax charge are after it. Donations that earn no credit in the year are shown with a
warning, also in the checks of the printed document, and are not carried forward. The year-end tax
charge warns when a carried loss makes it book a smaller credit than the tax report shows. A year without donations does not change.
