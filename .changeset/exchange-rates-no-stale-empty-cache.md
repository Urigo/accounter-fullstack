---
'@accounter/server': patch
---

Exchange rates on a business with no rates loaded yet:

- The server no longer crashes when no exchange rates are stored on or before a date. A conversion
  that needs one now fails with an error that says so.
- A date found without rates is no longer cached for 24 hours, and uploading rates clears the cached
  lookups, so newly loaded rates are used at once.
- A lookup whose earliest date is older than every stored rate no longer reports the other dates of
  the same batch as having no rates.
