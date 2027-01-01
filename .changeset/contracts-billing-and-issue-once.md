---
'@accounter/server': patch
---

Issuing a document through Green Invoice, which emails it to the client, now happens at most once,
however often it is asked for: a double click, two people or two tabs at the same moment, a retry, a
server that restarts in the middle. The right to issue a document is claimed in the database before
it is sent (new table `document_issue_attempts`). When Green Invoice does not answer, the document is
looked for there before anything is sent again, and the result says that it may have been issued
(`GenerateDocumentsResult.unconfirmedCount`) instead of that it failed.

Before a document is issued the server checks it again: its amount, date, lines and recipients, that
neither the same document nor its contract was billed before, here or on Green Invoice's own site,
and how it differs from its contract. New query `documentIssueChecks` shows the same findings
beforehand. New mutation `checkUnconfirmedDocuments` finds out what became of documents that were
sent and not confirmed. `issueGreenInvoiceDocument` no longer leaves the email out when `sendEmail`
is true.

New query `contractsBilling(issueMonth)`: what the clients with an active contract are billed for a
month, with the documents already issued for it and a draft of each one that was not. A document that
was credited, or closed without being paid, does not count as billed. `periodicalDocumentDrafts` and
`clientMonthlyChargeDraft` are deprecated.
