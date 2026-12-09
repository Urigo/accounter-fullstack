---
'@accounter/scraper-app': minor
---

A failed task now says what went wrong in one plain sentence, shown in its row as soon as it fails
(no Details toggle). Timeouts, network failures, a closed browser, a failed login, data in an
unexpected format and an SMS code that wasn't entered in time each get their own wording; a short
message of our own is kept as written. The original error, with its stack and any Playwright call
log, is logged to the browser's developer console instead of being shown. The `task-error` message
carries it as `technical`, in place of `stack`.
