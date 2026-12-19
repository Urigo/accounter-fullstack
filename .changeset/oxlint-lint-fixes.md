---
'@accounter/server': patch
'@accounter/client': patch
'@accounter/modern-poalim-scraper': patch
---

Fixes found when linting moved to Oxlint:

- Server: the Deel and Green Invoice clients no longer inject the environment, which neither read.
- Client: the trial balance report no longer writes a default sort code into the query result it
  groups.
- Poalim scraper: the bank app's `window.bnhpApp` is declared on `Window`, and the Leumi login
  options are passed without a needless spread.
