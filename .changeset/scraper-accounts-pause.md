---
'@accounter/scraper-app': minor
---

A task whose scrape found accounts that need approving no longer fails as blocked. It pauses
instead, keeping what it read: approve or ignore the new accounts in the Accounts tab, then click
"Check again" and the task carries on to upload, without scraping again. "Cancel" ends the task as
before (blocked, or failed with the accounts to create in Accounter). A paused task gives up by
itself after 15 minutes, and when the app's window is closed.
