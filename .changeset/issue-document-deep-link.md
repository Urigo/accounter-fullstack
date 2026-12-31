---
'@accounter/client': patch
---

The issue-document page takes a charge in its URL: `/documents/issue-document?chargeId=<id>` opens
the issue dialog with that charge's draft filled in, the same draft as the charge's Issue Document
action. Nothing is issued until it is confirmed in the dialog.
