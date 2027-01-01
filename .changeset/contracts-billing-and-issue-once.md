---
'@accounter/server': patch
---

New query `contractsBilling(issueMonth)`: what the clients with an active contract are billed for a
month, with the documents already issued for it and a draft of each one that was not. A document that
was credited, or closed without being paid, does not count as billed. Issuing a batch of documents now
refuses one that is identical to a document the client already has (same type, date, currency,
description and amount), or that is being issued at that moment. `periodicalDocumentDrafts` and
`clientMonthlyChargeDraft` are deprecated.
