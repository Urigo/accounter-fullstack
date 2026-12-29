---
'@accounter/client': patch
'@accounter/server': patch
---

- The Accounts tab of a business lists accounts whose private or business mark is stored in lower
  case, which is the database's own default. One such account failed the whole list with "Unknown
  privateOrBusiness type".
- When the accounts cannot be loaded, the tab says so. It said "No financial accounts added yet."
