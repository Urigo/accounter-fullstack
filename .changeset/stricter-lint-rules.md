---
'@accounter/server': patch
'@accounter/client': patch
'@accounter/modern-poalim-scraper': patch
---

Lint with all of Oxlint's correctness rules, in test files too. On the way, the server's leftover
`console.log` calls became structured log lines without names or descriptions, and the client stopped
printing the financial account form's values to the browser console.
