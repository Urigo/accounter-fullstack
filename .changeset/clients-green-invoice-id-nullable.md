---
'@accounter/server': patch
---

Database migration: `clients.green_invoice_id` is now nullable, so a client can exist without a Green
Invoice counterpart.
