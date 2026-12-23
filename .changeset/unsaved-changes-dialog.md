---
'@accounter/client': patch
---

The question before leaving unsaved edits is now the app's own dialog ("Keep editing" / "Discard
changes") instead of the browser's plain `confirm` box, for navigation within the app, tab switches
and the year selects of the 1214 report and securities year-end prices. Reloading or closing the tab
still gets the browser's own prompt: browsers do not let a page restyle it.
