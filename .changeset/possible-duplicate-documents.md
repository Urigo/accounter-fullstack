---
'@accounter/server': patch
'@accounter/client': patch
'@accounter-helper/migrations': patch
---

Warn about possible duplicate documents. A document now lists the other documents of the same
business that look like the same paper (`Document.possibleDuplicates`): stored from the same file,
or with the same issuer and kind and either the same serial number or, when one has no serial
number, the same total, currency and date. A receipt is never matched with its invoice, nor a credit
invoice or a proforma with a tax invoice. The documents table and the upload result show the
warning with a link to the other document's charge. Nothing is blocked, skipped or deleted.
