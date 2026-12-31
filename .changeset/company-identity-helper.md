---
'@accounter/server': patch
---

Internal refactor, no behaviour change: the company identity (name, file number, address, assessing
office, the year's 1214 profile overrides) that forms 1214, 1342 and 901א each mapped on their own
now comes from one place, `company-identity.helper` (`loadCompanyIdentity` and the pure
`resolveCompanyIdentity`, which also exposes the incorporation date). `composeAddress` moved there
from the form 1214 helper.
