---
'@accounter/modern-poalim-scraper': patch
'@accounter/scraper-app': patch
'@accounter/server': patch
---

Leumi sign-in gives the sign-in page a moment (at most 3 seconds) to finish loading before it types
the credentials, reads each field back and retypes it when keystrokes were lost, and does not
submit a form whose fields differ from the credentials. The bank's "שהוקלדו שגויים" wording of a
rejected sign-in is now reported as invalid credentials instead of timing out.

Leumi responses the bank changed are accepted again: shekel transactions may carry an
`OutputType_XlFile` key, and an account with no cards gets `null` card lists and no `PilotFlag`
(the card lists are now typed nullable).

Leumi uploads check that every account and card is set up for the business before storing
anything, and refuse with `ACCOUNT_NOT_SET_UP` naming the missing ones, instead of the insert
trigger's "a database trigger or function rejected the data". scraper-app no longer keeps the
failed GraphQL request on an upload error, so logging the error does not write the uploaded
transactions to its log.
