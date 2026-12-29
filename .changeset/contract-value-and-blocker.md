---
'@accounter/server': patch
---

`Contract` has `annualValue` and `issueBlocker`, which names why no document can be drafted from it.
`updateContract` takes `clearFields`, to empty the remarks or the MS Cloud link: a null still keeps
the value.
