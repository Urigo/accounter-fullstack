---
'@accounter/server': patch
---

The tax report no longer counts non-taxable salary expenses (the salary excess expenses tax
category) twice. When that category sits on a reserves sort code, its amount was added back to
taxable income both as reserves and as salary excess expenses; it is now added back only as salary
excess expenses, and no longer appears in the reserves line (6111 line 150).
