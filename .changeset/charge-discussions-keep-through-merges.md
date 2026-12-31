---
'@accounter/server': patch
---

Keep charge discussions through merges and charge deletion: merging charges moves the merged
charges' own discussions to the remaining charge; a charge with discussions of its own is no longer
deleted when a move leaves it empty (nor is such a move refused to an assistant); and
`deleteCharge` takes `discussionsToDelete`, refusing with `DISCUSSIONS_TO_DELETE_MISMATCH` and the
actual number unless it matches, then deleting the discussions with the charge in one transaction.
