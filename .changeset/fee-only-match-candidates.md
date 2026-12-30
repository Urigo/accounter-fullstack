---
'@accounter/server': patch
---

Looking for matches no longer logs "Failed to score candidate" for charges that hold only bank fees.
They are left out before scoring, as fees are never matched to a document. A candidate that really
fails to be scored is still logged.
