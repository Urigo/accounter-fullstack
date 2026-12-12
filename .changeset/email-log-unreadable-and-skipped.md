---
'@accounter/server': patch
'@accounter/client': patch
'@accounter/email-ingestion-gateway': patch
---

The business's email log now says when an email could not be read (malformed, or too large) instead
of reporting it as an email with no attachments, names the attachments skipped for not being a PDF
or an image (a spreadsheet, a Word file), and shows which supplier the email was recognised as.
