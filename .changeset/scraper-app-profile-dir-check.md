---
'@accounter/scraper-app': patch
---

The Payoneer source's browser profile folder must now be a full path (`~/` is expanded) outside
the app's own code checkout. A path without its leading `/` used to be created inside the folder
the app runs from, putting the unencrypted Payoneer session inside the git working tree. The run
refuses such a folder saved earlier, emptying the field now clears it, and the Config screen shows
the server's reason when it refuses a source.
