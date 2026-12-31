---
'@accounter/server': patch
---

A business's suggested tags load only when a query asks for `suggestions { tags }`, and a suggested
tag that no longer exists is left out. Before, reading `suggestions` started every tag lookup, and a
deleted tag rejected with nothing waiting for it: an unhandled rejection that shut the server down.
